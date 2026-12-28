"""Makes small faults in the lines a change wrote, one at a time, to see whether the scenario check notices.

Input: a JSON list of {"path", "lines"} on stdin, read from the current folder. Output: a JSON list of {"path", "line", "what", "text"},
where `text` is the whole file with one fault in it. The files themselves stay as they are.
"""

import ast
import json
import re
import sys
from pathlib import Path

SWAP = {ast.Lt: "<=", ast.LtE: "<", ast.Gt: ">=", ast.GtE: ">", ast.Eq: "!=", ast.NotEq: "==", ast.In: "not in", ast.NotIn: "in", ast.Is: "is not", ast.IsNot: "is"}
SIGNS = [(r"<=", "<"), (r">=", ">"), (r"(?<![<>=!-])<(?![<>=/a-zA-Z])", "<="), (r"(?<![<>=-])>(?![<>=])", ">="), (r"!==", "==="), (r"===", "!=="), (r"&&", "||"), (r"\|\|", "&&"), (r"\btrue\b", "false"), (r"\bfalse\b", "true")]
SQL = [(r"<=", "<"), (r">=", ">"), (r"<>|!=", "="), (r"(?<![<>=])<(?![<>=])", "<="), (r"(?<![<>=])>(?![<>=])", ">="), (r"(?<![<>=!:])=(?![=>])", "<>"), (r"\band\b", "or"), (r"\bor\b", "and"), (r"\bis not null\b", "is null"), (r"\bis null\b", "is not null"), (r"\bmax\(", "min("), (r"\bmin\(", "max("), (r"\bsum\(", "max("), (r"\bdesc\b", "asc"), (r"\bunion all\b", "union"), (r"\bleft join\b", "join"), (r"\bdistinct\b", "")]
SIGNS_OF = {".ts": SIGNS, ".tsx": SIGNS, ".js": SIGNS, ".mjs": SIGNS, ".sql": SQL}


def in_python(text: str, lines: set[int]) -> list[tuple[int, str, str]]:
    raw = text.encode()
    starts = [0]
    for line in raw.splitlines(keepends=True):
        starts.append(starts[-1] + len(line))
    found: list[tuple[int, str, str]] = []

    def place(line: int, column: int) -> int:
        return starts[line - 1] + column

    def change(node: ast.AST, new: str, what: str) -> None:
        made = (raw[: place(node.lineno, node.col_offset)] + new.encode() + raw[place(node.end_lineno, node.end_col_offset) :]).decode()
        try:
            compile(made, "x", "exec")
        except SyntaxError:
            return
        found.append((node.lineno, what, made))

    def source(node: ast.AST) -> str:
        return ast.get_source_segment(text, node) or ""

    inside_text: set[int] = set()
    tree = ast.parse(text)
    for node in ast.walk(tree):
        if isinstance(node, ast.JoinedStr):
            inside_text.update(id(x) for x in ast.walk(node))
        if isinstance(node, (ast.AnnAssign, ast.arg)) and node.annotation:
            inside_text.update(id(x) for x in ast.walk(node.annotation))
    for node in ast.walk(tree):
        if getattr(node, "lineno", 0) not in lines or id(node) in inside_text:
            continue
        if isinstance(node, ast.Compare) and len(node.ops) == 1:
            sign = SWAP[type(node.ops[0])]
            change(node, f"({source(node.left)} {sign} {source(node.comparators[0])})", f"the comparison became `{sign}`")
        elif isinstance(node, ast.BoolOp):
            sign = "or" if isinstance(node.op, ast.And) else "and"
            change(node, "(" + f" {sign} ".join(f"({source(v)})" for v in node.values) + ")", f"the condition became `{sign}`")
        elif isinstance(node, (ast.If, ast.IfExp, ast.While)) and not isinstance(node.test, (ast.Compare, ast.BoolOp)):
            if "__name__" not in source(node.test):
                change(node.test, f"(not ({source(node.test)}))", "the condition was turned round")
        elif isinstance(node, ast.Constant) and type(node.value) is int:
            change(node, str(node.value + 1), f"{node.value} became {node.value + 1}")
        elif isinstance(node, ast.Constant) and type(node.value) is bool:
            change(node, str(not node.value), f"{node.value} became {not node.value}")
        elif isinstance(node, ast.Return) and node.value and source(node.value) != "None":
            change(node.value, "None", "the result became None")
        elif isinstance(node, ast.Expr) and isinstance(node.value, ast.Call) and not re.match(r"print\(|log", source(node.value)):
            change(node, "None", "a call was left out")
        elif isinstance(node, ast.Raise):
            change(node, "pass", "an error was no longer raised")
    return found


def in_signs(text: str, lines: set[int], signs: list[tuple[str, str]]) -> list[tuple[int, str, str]]:
    rows = text.split("\n")
    # a comment may run over many lines, such as {# ... #} in a macro of dbt; a fault in it changes nothing
    comments = [m.span() for m in re.finditer(r"\{#.*?#\}|/\*.*?\*/", text, re.DOTALL)]
    starts = [0]
    for row in rows:
        starts.append(starts[-1] + len(row) + 1)
    found = []
    for number in sorted(lines):
        row = rows[number - 1] if number <= len(rows) else ""
        if re.match(r"\s*(--|//|\*|/\*|import |export type|type |interface )", row):
            continue
        for sign, new in signs:
            at = starts[number - 1] if number <= len(rows) else 0
            places = re.finditer(sign, row, re.IGNORECASE)
            place = next((p for p in places if not any(a <= at + p.start() < b for a, b in comments)), None)
            if place and row[: place.start()].count("'") % 2 == 0 and row[: place.start()].count('"') % 2 == 0:
                made = [*rows[: number - 1], row[: place.start()] + new + row[place.end() :], *rows[number:]]
                found.append((number, f"`{place.group()}` became `{new}`", "\n".join(made)))
    return found


def main() -> int:
    faults = []
    for entry in json.load(sys.stdin):
        path = Path(entry["path"])
        lines = set(entry["lines"])
        text = path.read_text()
        if path.suffix == ".py":
            made = in_python(text, lines)
        else:
            made = in_signs(text, lines, SIGNS_OF.get(path.suffix, []))
        faults += [{"path": entry["path"], "line": n, "what": what, "text": new} for n, what, new in sorted(made, key=lambda m: m[:2])]
    print(json.dumps(faults))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

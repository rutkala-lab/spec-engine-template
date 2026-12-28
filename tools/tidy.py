"""Level 1 of the coder: form that needs no judgement is made by script, so that no try is spent on it.

tidy.py [--moved] FILE...   --moved: the files were divided by divide.py, so only the order of imports and the form change.
"""

from __future__ import annotations

import ast
from collections.abc import Iterable
import json
from pathlib import Path
import re
import subprocess
import sys
import textwrap


def before(name: str) -> str:
    """The file as it was committed; empty for a new one."""
    done = subprocess.run(["git", "show", f"HEAD:./{name}"], capture_output=True, text=True, check=False)
    return done.stdout if done.returncode == 0 else ""


def imports(tree: ast.AST) -> list[ast.stmt]:
    return [n for n in ast.walk(tree) if isinstance(n, ast.Import | ast.ImportFrom)]


def imports_to_top(text: str, old: str = "") -> str:
    """Moves every import that stands below other code to the imports at the top of the module.

    One that the file held already stays where it is, and so does one inside `try`: both have a reason."""
    try:
        tree = ast.parse(text)
    except SyntaxError:
        return text
    lines = text.split("\n")
    body = tree.body[1:] if ast.get_docstring(tree) is not None else tree.body
    top = []
    for node in body:
        if not isinstance(node, ast.Import | ast.ImportFrom):
            break
        top.append(node)
    tried = [n for t in ast.walk(tree) if isinstance(t, ast.Try) for n in imports(t)]
    known = {ast.unparse(n) for n in imports(ast.parse(old))}
    late = [n for n in imports(tree) if n not in top and n not in tried and ast.unparse(n) not in known]
    alone = [n for n in late if lines[n.lineno - 1][: n.col_offset].strip() == ""]
    if not alone:
        return text
    moved = [ast.unparse(n) for n in sorted(alone, key=lambda n: n.lineno)]
    for node in sorted(alone, key=lambda n: n.lineno, reverse=True):
        del lines[node.lineno - 1 : node.end_lineno]
    if top:
        place = top[-1].end_lineno or 0
    else:
        place = tree.body[0].end_lineno or 0 if body is not tree.body else 0
    lines[place:place] = moved
    return "\n".join(lines)


KNOWN = {
    **dict.fromkeys(["Callable", "Iterable", "Iterator", "Mapping", "Sequence"], "collections.abc"),
    **dict.fromkeys(["Any", "NamedTuple"], "typing"),
    **dict.fromkeys(["date", "datetime", "timedelta"], "datetime"),
    "Path": "pathlib",
    "dataclass": "dataclasses",
}


def own_modules(text: str, name: str) -> set[str]:
    """The modules of the product that the file uses as `name.part.function` without an import."""
    found = set()
    for used in re.findall(rf"(?<![\w.]){re.escape(name)}(?:\.\w+)+", text):
        parts = used.split(".")
        for i in range(len(parts), 1, -1):
            path = "/".join(parts[:i]) + ".py"
            if Path(path).exists() or Path(".assembly/agreed", path).exists():
                found.add(".".join(parts[:i]))
                break
    return found


def passed_on(text: str) -> str:
    """In an `__init__.py` an import that is only passed on says so: `from a import b as b`."""
    tree = ast.parse(text)
    used = {n.id for n in ast.walk(tree) if isinstance(n, ast.Name)}
    if "__all__" in used:
        return text
    lines = text.split("\n")
    for node in reversed(tree.body):
        if isinstance(node, ast.ImportFrom) and node.module != "__future__":
            for a in node.names:
                if a.asname is None and a.name not in used and a.name != "*":
                    a.asname = a.name
            lines[node.lineno - 1 : node.end_lineno] = [ast.unparse(node)]
    return "\n".join(lines)


def with_imports(text: str, names: Iterable[str]) -> str:
    """Adds the import of a name that everyone knows, or of a module of the product, that the coder forgot."""
    lines = [
        f"from {KNOWN[n]} import {n}" if n in KNOWN else f"import {n}"
        for n in sorted(set(names))
        if n in KNOWN or n in ("json", "re", "os", "sys", "time", "math", "io", "ast", "shutil", "subprocess", "tempfile")
    ] + [f"import {m}" for n in sorted(set(names)) if n not in KNOWN for m in sorted(own_modules(text, n))]
    if not lines:
        return text
    tree = ast.parse(text)
    place = 0
    for node in tree.body:
        text_first = node is tree.body[0] and ast.get_docstring(tree) is not None
        if not text_first and not (isinstance(node, ast.ImportFrom) and node.module == "__future__"):
            break
        place = node.end_lineno or 0
    rows = text.split("\n")
    rows[place:place] = lines
    return "\n".join(rows)


def short_lines(text: str, limit: int = 120) -> str:
    """Folds the long lines of comments and docstrings. Code is left to ruff, and a text the program uses stays as it is."""
    try:
        tree = ast.parse(text)
    except SyntaxError:
        return text  # the tests report it
    rows = text.split("\n")
    prose = {i for i, row in enumerate(rows, 1) if row.lstrip().startswith("#")}
    for node in ast.walk(tree):
        if isinstance(node, ast.Module | ast.ClassDef | ast.FunctionDef | ast.AsyncFunctionDef) and ast.get_docstring(node):
            prose |= set(range(node.body[0].lineno, (node.body[0].end_lineno or 0) + 1))
    inside = {
        i
        for node in ast.walk(tree)
        if isinstance(node, ast.Constant) and isinstance(node.value, str)
        for i in range(node.lineno, (node.end_lineno or 0) + 1)
        if rows[i - 1].lstrip().startswith("#")
    }  # looks like a comment and is part of a text
    out: list[str] = []
    for i, row in enumerate(rows, 1):
        if len(row) <= limit or i not in prose or i in inside:
            out.append(row)
            continue
        indent = row[: len(row) - len(row.lstrip())]
        more = indent + ("# " if row.lstrip().startswith("#") else "")
        out += textwrap.wrap(
            row.strip(), limit, initial_indent=indent, subsequent_indent=more, break_long_words=False, break_on_hyphens=False
        )
    return "\n".join(out)


def missing(name: str) -> list[str]:
    """Names that the file uses and nobody defines."""
    done = subprocess.run(
        ["ruff", "check", "--isolated", "--select", "F821", "--output-format", "json", name],
        capture_output=True,
        text=True,
        check=False,
    )
    found = json.loads(done.stdout) if done.returncode in (0, 1) and done.stdout else []
    return [f["message"].split("`")[1] for f in found if f["code"] == "F821"]


def main() -> int:
    files = [a for a in sys.argv[1:] if a != "--moved"]
    if len(files) < len(sys.argv) - 1:
        subprocess.run(["ruff", "check", "-q", "--fix", "--select", "I", *files], check=False)
        subprocess.run(["ruff", "format", "-q", *files], check=False)
        return 0
    for name in files:
        path = Path(name)
        path.write_text(imports_to_top(path.read_text(encoding="utf-8"), before(name)), encoding="utf-8")
        path.write_text(short_lines(path.read_text(encoding="utf-8")), encoding="utf-8")
        if names := missing(name):
            path.write_text(with_imports(path.read_text(encoding="utf-8"), names), encoding="utf-8")
        if path.name == "__init__.py" and missing(name) == []:
            try:
                path.write_text(passed_on(path.read_text(encoding="utf-8")), encoding="utf-8")
            except SyntaxError:
                pass  # the tests report it
    subprocess.run(["ruff", "check", "-q", "--fix", *files], check=False)
    subprocess.run(["ruff", "check", "-q", "--fix", "--unsafe-fixes", "--select", "SIM,B007,F841,RUF", *files], check=False)
    subprocess.run(["ruff", "check", "-q", "--fix", *files], check=False)  # the line above may add an import
    subprocess.run(["ruff", "format", "-q", *files], check=False)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""Divides a Python file without a model: divide.py OLD NEW... in the folder of the product, prints {path: text} as JSON.

The architect says in `.assembly/agreed/<new file>` which names move there, with a line in its docstring such as
    Holds, unchanged: read_page, Page, LIMIT.
Every named definition moves as it is written, with the comments above it and the imports it needs. Code below the
docstring stays as the architect wrote it, for a name that depends on the place of its file, such as ROOT. The old file imports
back what it still uses and what other programs take from it. Nothing of the product runs here. A division that would
change what the program does is refused, and the reason is printed: a moved name that needs one that stays, two new files
that need each other, a changed variable that is read in another file, or a text that depends on the place of its file.
"""

from __future__ import annotations

import ast
from collections.abc import Iterator
import json
from pathlib import Path
import re
import sys

HOLDS = re.compile(r"Holds, unchanged:\s*(.*?)\.(?:\s|$)", re.DOTALL)
PLACE = {"__file__", "__name__", "__package__", "__spec__"}


class Refused(Exception):
    """The division cannot be made as it was planned."""


def dotted(path: str) -> str:
    return path.removesuffix(".py").removesuffix("/__init__").replace("/", ".")


def bound(node: ast.stmt) -> list[str]:
    """The names a statement at the top of a module gives a value."""
    if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef):
        return [node.name]
    if isinstance(node, ast.AnnAssign | ast.AugAssign):
        return [node.target.id] if isinstance(node.target, ast.Name) else []
    if isinstance(node, ast.Assign):
        return [n.id for t in node.targets for n in ast.walk(t) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store)]
    return []


def base(node: ast.AST) -> str:
    """The variable in front of `x[1]`, `x.y` or `x.update(...)`."""
    while isinstance(node, ast.Subscript | ast.Attribute | ast.Call):
        node = node.func if isinstance(node, ast.Call) else node.value
    return node.id if isinstance(node, ast.Name) else ""


def filled(node: ast.stmt) -> set[str]:
    """The variables that a statement without a name of its own adds to, such as `TABLES["x"] = ...` or `X.update(...)`."""
    if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef):
        return set()
    out = set()
    for n in ast.walk(node):
        if isinstance(n, ast.Assign | ast.AugAssign):
            targets = n.targets if isinstance(n, ast.Assign) else [n.target]
            out |= {base(t) for t in targets if not isinstance(t, ast.Name)}
        if isinstance(n, ast.Expr) and isinstance(n.value, ast.Call) and isinstance(n.value.func, ast.Attribute):
            out.add(base(n.value.func))
    return out - {""}


def rebound(node: ast.AST) -> set[str]:
    return {name for n in ast.walk(node) if isinstance(n, ast.Global) for name in n.names}


def reads(node: ast.AST) -> set[str]:
    """Every name a piece of code reads, also inside annotations that are written as text."""
    names = {n.id for n in ast.walk(node) if isinstance(n, ast.Name)}
    for note in ast.walk(node):
        for text in (getattr(note, "annotation", None), getattr(note, "returns", None)):
            if isinstance(text, ast.Constant) and isinstance(text.value, str):
                names |= {n.id for n in ast.walk(ast.parse(text.value, mode="eval")) if isinstance(n, ast.Name)}
    return names


def used(node: ast.stmt) -> set[str]:
    """What a piece reads from outside: its own variables and inputs do not count."""
    if not isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
        return reads(node)
    given = {a.arg for a in ast.walk(node.args) if isinstance(a, ast.arg)}
    stored = {n.id for n in ast.walk(node) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store)}
    for n in ast.walk(node):
        if isinstance(n, ast.Import | ast.ImportFrom):
            stored |= {a.asname or a.name.split(".")[0] for a in n.names}
        elif isinstance(n, ast.ExceptHandler) and n.name:
            stored.add(n.name)
    outside = set().union(*[reads(x) for x in [*node.decorator_list, node.args, *([node.returns] if node.returns else [])]])
    inside = set().union(*[reads(x) for x in node.body])
    return outside | (inside - ((given | stored) - rebound(node)))


class Piece:
    """One statement at the top of the old file with the comments that stand above it."""

    def __init__(self, node: ast.stmt, text: str) -> None:
        self.node, self.text = node, text
        self.names, self.used, self.rebound = bound(node), used(node), rebound(node)
        self.fills = set() if self.names else filled(node)


def pieces(source: str) -> tuple[str, list[Piece], list[ast.stmt], str]:
    """The head of the file (docstring), its pieces, its imports, and what stands below the last statement."""
    lines = source.split("\n")
    body = ast.parse(source).body
    at = 0
    head = ""
    if body and isinstance(body[0], ast.Expr) and isinstance(body[0].value, ast.Constant):
        at = body[0].end_lineno or 0
        head = "\n".join(lines[:at])
        body = body[1:]
    found: list[Piece] = []
    imports: list[ast.stmt] = []
    for node in body:
        first = min([node.lineno, *[d.lineno for d in getattr(node, "decorator_list", [])]])
        text = "\n".join(lines[at:first - 1] + lines[first - 1:node.end_lineno]).strip("\n")
        at = node.end_lineno or at
        if isinstance(node, ast.Import | ast.ImportFrom):
            imports.append(node)
            above = text.split("\n")[: -((node.end_lineno or 0) - first + 1)]
            if [line for line in above if line.strip()] and found:
                raise Refused(f"a comment above the import in line {node.lineno} would be lost")
        else:
            found.append(Piece(node, text))
    return head, found, imports, "\n".join(lines[at:]).strip("\n")


def import_lines(imports: list[ast.stmt], needed: set[str], package: str, others: set[str] = frozenset()) -> list[str]:  # type: ignore[assignment]
    """The imports of the old file that give one of the needed names, relative ones written in full.

    A name that only `others` take from the file is written as `x as x`, so that no tool removes it as unused."""
    out = []
    for node in imports:
        if isinstance(node, ast.ImportFrom) and node.module == "__future__":
            continue
        kept = [a for a in node.names if (a.asname or a.name.split(".")[0]) in needed | others]  # type: ignore[attr-defined]
        if not kept:
            continue
        alone = {a.name for a in kept if not a.asname and a.name not in needed and "." not in a.name}
        names = ", ".join(f"{a.name} as {a.asname or a.name}" if a.asname or a.name in alone else a.name for a in kept)
        if isinstance(node, ast.Import):
            out.append(f"import {names}")
            continue
        module = node.module or ""  # type: ignore[attr-defined]
        level = node.level  # type: ignore[attr-defined]
        if level:
            base = package.split(".")[: len(package.split(".")) - (level - 1)]
            module = ".".join([*base, *([module] if module else [])])
        out.append(f"from {module} import {names}")
    return out


def taken(root: Path, old: str, names: set[str]) -> tuple[set[str], set[str]]:
    """The names that other files of the product take from the old one, and those they give another value there."""
    module = dotted(old)
    package, _, last = module.rpartition(".")
    asked: set[str] = set()
    changed: set[str] = set()
    for path in sorted(root.rglob("*")):
        near = path.relative_to(root).as_posix()
        # Checks and answers that wait for their issue take names from the old file too, as soon as they stand in their place.
        near = re.sub(r"^\.assembly/(proof|solved/[^/]+)/", "", near)
        kind = re.sub(r"\.[A-Z]+-\d+$", "", path.name).rpartition(".")[2]
        if near == old or kind not in {"py", "yaml", "yml", "toml"} or near.startswith((".assembly/", ".git/")):
            continue
        if "node_modules" in near or not path.is_file():
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        if last not in text:
            continue
        asked |= {n for n in re.findall(rf"{re.escape(module)}[:.]([A-Za-z_]\w*)", text) if n in names}
        if kind != "py":
            continue
        try:
            tree = ast.parse(text)
        except SyntaxError:
            continue
        # Also one that a program finds while it runs, such as sys.modules.get("a.b.old").
        aliases = {last} if module in text else set()
        for n in ast.walk(tree):
            if isinstance(n, ast.ImportFrom):
                whole = n.module or ""
                if n.level:
                    here = near.split("/")[:-1]
                    whole = ".".join([*here[: len(here) - (n.level - 1)], *([n.module] if n.module else [])])
                if whole == module:
                    asked |= {a.name for a in n.names if a.name in names}
                elif whole == package:
                    aliases |= {a.asname or a.name for a in n.names if a.name == last}
            elif isinstance(n, ast.Import):
                aliases |= {a.asname or a.name for a in n.names if a.name == module}
        for n in ast.walk(tree):
            if isinstance(n, ast.Attribute) and ast.unparse(n.value) in aliases and n.attr in names:
                asked.add(n.attr)
                # A check that puts a stand-in there runs after the division and shows itself whether it still works.
                if isinstance(n.ctx, ast.Store) and "/proof/" not in f"/{near}":
                    changed.add(n.attr)
            elif isinstance(n, ast.Call) and any(ast.unparse(a) in aliases for a in n.args[:1]):
                # getattr, setattr, mock.patch.object: the names stand as texts, perhaps in a list elsewhere in the file.
                texts = {c.value for c in ast.walk(tree) if isinstance(c, ast.Constant) and isinstance(c.value, str)} & names
                asked |= texts
                if ast.unparse(n.func).endswith(("setattr", "object")) and "/proof/" not in f"/{near}":
                    changed |= texts
    return asked, changed


def order(needs: dict[str, set[str]]) -> Iterator[str]:
    """The new files, each after those it needs."""
    left = {k: set(v) for k, v in needs.items()}
    while left:
        ready = [k for k, v in left.items() if not v & left.keys()]
        if not ready:
            raise Refused(f"these files need each other: {', '.join(sorted(left))}")
        yield from ready
        for k in ready:
            del left[k]


class Plan:
    """What is agreed for one new file: its docstring, the names that move there, and lines of its own."""

    def __init__(self, path: str, text: str) -> None:
        self.path, self.text = path, text.strip("\n")
        self.head, own, imports, _ = pieces(self.text)
        self.code = [p.text for p in own]
        self.imports = [ast.unparse(n) for n in imports]
        self.own = {name for p in own for name in p.names}
        listed = HOLDS.search(ast.get_docstring(ast.parse(self.text)) or "")
        self.moves = re.split(r"[,\s]+", listed.group(1)) if listed else []


def divide(root: Path, old: str, new: list[str]) -> dict[str, str]:
    source = (root / old).read_text(encoding="utf-8")
    head, found, imports, tail = pieces(source)
    names = {name for p in found for name in p.names}
    where: dict[str, str] = {}
    agreed: dict[str, Plan] = {}
    for path in new:
        plan = root / ".assembly/agreed" / path
        if not plan.exists():
            raise Refused(f"nothing is agreed for {path}")
        agreed[path] = Plan(path, plan.read_text(encoding="utf-8"))
        for name in agreed[path].moves:
            if name not in names:
                raise Refused(f"{old} has no {name}, which should move to {path}")
            if where.setdefault(name, path) != path:
                raise Refused(f"{name} should move to two files")
    if not where:
        raise Refused("no name is said to move: a line 'Holds, unchanged: ...' is missing")
    home: dict[int, str] = {}
    for i, p in enumerate(found):
        homes = {where.get(name, old) for name in p.names or sorted(p.fills)} or {old}
        if len(homes) > 1:
            raise Refused(f"one statement gives {', '.join(p.names or sorted(p.fills))}, which should stand in different files")
        home[i] = homes.pop()
    of = {name: home[i] for i, p in enumerate(found) for name in p.names}
    faults: list[str] = []
    for i, p in enumerate(found):
        if home[i] == old:
            continue
        label = ", ".join(p.names) or f"line {p.node.lineno}"
        faults += [f"{label} needs {n}, which stays in {old}" for n in sorted((p.used | p.rebound) - agreed[home[i]].own) if of.get(n) == old]
        faults += [f"{label} uses {n}, which depends on the place of the file" for n in sorted(p.used & PLACE)]
    moving = {n for p in found for n in p.rebound if n in of}
    given = {a.asname or a.name.split(".")[0] for n in imports for a in n.names}  # type: ignore[attr-defined]
    asked, changed = taken(root, old, names | given)
    for n in sorted(moving):
        readers = {home[i] for i, p in enumerate(found) if n in p.used | p.rebound} | ({old} if n in asked and of[n] != old else set())
        if readers != {of[n]}:
            faults.append(f"{n} gets new values while the program runs, so all that use it must stand in one file")
    faults += [f"another program gives {n} a new value in {old}, so it must stay" for n in sorted(changed & where.keys())]
    if faults:
        raise Refused("; ".join(faults))
    # A path that a new file states for itself, and that nothing in the old file reads any more, is not kept twice.
    own = {name for plan in agreed.values() for name in plan.own}
    still = {n for i, p in enumerate(found) if home[i] == old for n in p.used - set(p.names)}
    gone = [i for i, p in enumerate(found) if home[i] == old and p.names and set(p.names) <= own - still - asked]
    package = dotted(old).rpartition(".")[0]
    future = any(isinstance(n, ast.ImportFrom) and n.module == "__future__" for n in imports)
    out: dict[str, str] = {}
    needs: dict[str, set[str]] = {path: set() for path in new}

    def make(path: str, top: str, back: set[str]) -> str:
        mine = [p for i, p in enumerate(found) if home[i] == path and i not in gone]
        reads = set().union(*[p.used for p in mine]) if mine else set()
        mine_too = agreed[path].own if path != old else set()
        lines = import_lines(imports, reads, package, back if path == old else set()) + (agreed[path].imports if path != old else [])
        for other in new:
            if other == path:
                continue
            here = sorted(n for n in reads - mine_too if of.get(n) == other)
            if here:
                lines.append(f"from {dotted(other)} import {', '.join(here)}")
                if path != old:
                    needs[path].add(other)
            only = sorted(n for n in back - reads if where.get(n) == other)
            if only:
                lines.append(f"from {dotted(other)} import {', '.join(f'{n} as {n}' for n in only)}")
        parts = [top] if top else []
        if future and mine:
            parts.append("from __future__ import annotations")
        if lines:
            parts.append("\n".join(lines))
        parts += (agreed[path].code if path != old else []) + [p.text for p in mine]
        if path == old and tail:
            parts.append(tail)
        return "\n\n".join(parts) + "\n"

    for path in new:
        moved = any(h == path for h in home.values())
        out[path] = make(path, agreed[path].head, set()) if moved else agreed[path].text + "\n"
    out[old] = make(old, head, asked)
    list(order(needs))
    return out


def main() -> int:
    old, *new = sys.argv[1:]
    try:
        print(json.dumps(divide(Path.cwd(), old, new)))
    except Refused as why:
        print(why, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

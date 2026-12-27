"""Level 1 of the coder: form that needs no judgement is made by script, so that no try is spent on it: tidy.py FILE..."""

from __future__ import annotations

import ast
from pathlib import Path
import subprocess
import sys


def imports_to_top(text: str) -> str:
    """Moves every import that stands below other code to the imports at the top of the module."""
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
    late = [n for n in ast.walk(tree) if isinstance(n, ast.Import | ast.ImportFrom) and n not in top]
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


def main() -> int:
    files = sys.argv[1:]
    for name in files:
        path = Path(name)
        path.write_text(imports_to_top(path.read_text(encoding="utf-8")), encoding="utf-8")
    subprocess.run(["ruff", "check", "-q", "--fix", *files], check=False)
    subprocess.run(["ruff", "check", "-q", "--fix", "--unsafe-fixes", "--select", "SIM", *files], check=False)
    subprocess.run(["ruff", "format", "-q", *files], check=False)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

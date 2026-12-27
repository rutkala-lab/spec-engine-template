"""Level 1 of the coder: form that needs no judgement is made by script, so that no try is spent on it.

tidy.py [--moved] FILE...   --moved: the files were divided by divide.py, so only the order of imports and the form change.
"""

from __future__ import annotations

import ast
from pathlib import Path
import subprocess
import sys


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


def main() -> int:
    files = [a for a in sys.argv[1:] if a != "--moved"]
    if len(files) < len(sys.argv) - 1:
        subprocess.run(["ruff", "check", "-q", "--fix", "--select", "I", *files], check=False)
        subprocess.run(["ruff", "format", "-q", *files], check=False)
        return 0
    for name in files:
        path = Path(name)
        path.write_text(imports_to_top(path.read_text(encoding="utf-8"), before(name)), encoding="utf-8")
    subprocess.run(["ruff", "check", "-q", "--fix", *files], check=False)
    subprocess.run(["ruff", "check", "-q", "--fix", "--unsafe-fixes", "--select", "SIM", *files], check=False)
    subprocess.run(["ruff", "format", "-q", *files], check=False)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

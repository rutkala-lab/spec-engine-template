"""Shows what a Python file offers: outline.py, with [{path, text, only}] as JSON on standard input.

A coder who sees only the name of a function makes up its parameters (FETCH-010, 28 Dec 2026). For every file the head of
each function and class, the first line of its description and the names on the top level are given; with "only", these
names alone. Nothing of the product runs.
"""

from __future__ import annotations

import ast
import json
import sys

FUNCTION = (ast.FunctionDef, ast.AsyncFunctionDef)


def head(node: ast.AST, by: str = "") -> list[str]:
    word = "async def" if isinstance(node, ast.AsyncFunctionDef) else "def"
    gives = f" -> {ast.unparse(node.returns)}" if node.returns else ""
    said = (ast.get_docstring(node) or "").split("\n")[0]
    return [f"{by}{word} {node.name}({ast.unparse(node.args)}){gives}: ..." + (f"  # {said}" if said else "")]


def group(node: ast.ClassDef) -> list[str]:
    bases = ", ".join(ast.unparse(b) for b in node.bases)
    lines = [f"class {node.name}({bases}):" if bases else f"class {node.name}:"]
    for part in node.body:
        if isinstance(part, FUNCTION) and (part.name == "__init__" or not part.name.startswith("_")):
            lines += head(part, "    ")
        elif isinstance(part, ast.AnnAssign):
            lines.append(f"    {ast.unparse(part)[:160]}")
    return lines


def outline(text: str, only: list[str] | None) -> str:
    lines = []
    for node in ast.parse(text).body:
        names = [node.name] if isinstance(node, (*FUNCTION, ast.ClassDef)) else []
        if isinstance(node, (ast.Assign, ast.AnnAssign)):
            targets = node.targets if isinstance(node, ast.Assign) else [node.target]
            names = [t.id for t in targets if isinstance(t, ast.Name)]
        if not names or (only and not set(only) & set(names)) or (not only and names[0].startswith("_")):
            continue
        if isinstance(node, FUNCTION):
            lines += head(node)
        elif isinstance(node, ast.ClassDef):
            lines += group(node)
        else:
            lines.append(ast.unparse(node)[:160])
    return "\n".join(lines)


def main() -> None:
    shown = {}
    for file in json.load(sys.stdin):
        try:
            shown[file["path"]] = outline(file["text"], file.get("only"))
        except (SyntaxError, ValueError):
            continue
    print(json.dumps(shown))


if __name__ == "__main__":
    main()

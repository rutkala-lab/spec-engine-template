"""Names the functions that are full or nearly so: limits.py, with {path: text} as JSON on standard input.

Half of the issues of the first full run lost tries to a function that grew past the limits of templates/data/ruff.toml
(LESSONS.md, 27 Dec 2026). The coder cannot count them, so a script does, before it writes. Nothing of the product runs.
"""

from __future__ import annotations

import ast
import json
import sys

BRANCHES, STATEMENTS = 10, 50
NEAR = 0.75
FUNCTION = (ast.FunctionDef, ast.AsyncFunctionDef)


def inside(node: ast.AST):
    """Everything in a function; a function in it counts for it as well, as in ruff."""
    for child in ast.iter_child_nodes(node):
        yield child
        yield from inside(child)


def size(function: ast.AST) -> tuple[int, int]:
    """Branches (as rule C901 counts them) and statements."""
    nodes = list(inside(function))
    branches = sum(isinstance(n, (ast.If, ast.For, ast.AsyncFor, ast.While, ast.ExceptHandler, ast.match_case, *FUNCTION)) for n in nodes)
    return branches + 1, sum(isinstance(n, ast.stmt) for n in nodes)


def full(files: dict[str, str]) -> list[str]:
    lines = []
    for path, text in files.items():
        try:
            tree = ast.parse(text)
        except (SyntaxError, ValueError):
            continue
        for node in ast.walk(tree):
            if isinstance(node, FUNCTION):
                branches, statements = size(node)
                if branches >= BRANCHES * NEAR or statements >= STATEMENTS * NEAR:
                    lines.append(f"{path}: `{node.name}` has {branches} of {BRANCHES} branches and {statements} of {STATEMENTS} statements")
    return lines


if __name__ == "__main__":
    json.dump(full(json.load(sys.stdin)), sys.stdout)

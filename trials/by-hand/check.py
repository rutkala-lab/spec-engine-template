"""TRY-003: puts each answer into a copy of the product and runs the tests of a pull request on it. Holds no key.

    python trials/by-hand/check.py RESULT_FOLDER PRODUCT_FOLDER
"""

from __future__ import annotations

from collections import Counter
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys

PLAN = json.loads((Path(__file__).parent / "plan.json").read_text(encoding="utf-8"))
RULES = "PLC0415,ANN,BLE,C90,PLR09,S,T10,ERA"


def run(folder: Path, *command: str) -> tuple[bool, str]:
    done = subprocess.run(command, cwd=folder, capture_output=True, text=True, timeout=300, check=False)
    return done.returncode == 0, (done.stdout + done.stderr).strip()


def put(folder: Path, answer: dict) -> str:
    """Writes the answer into the product; the reason when it cannot."""
    if answer.get("cannotDo"):
        return f"cannot be done: {answer['cannotDo']}"
    texts: dict[str, str] = {}
    by_line = sorted((e for e in answer.get("edits", []) if "first" in e), key=lambda e: e["first"], reverse=True)
    below: dict[str, int] = {}
    for edit in by_line:  # from the end of the file, so that the numbers stay true
        path = edit["path"]
        if path not in PLAN["change"] + PLAN["create"]:
            return f"file outside the issue: {path}"
        lines = (texts.get(path) or (folder / path).read_text(encoding="utf-8")).split("\n")
        if not 1 <= edit["first"] <= len(lines) + 1 or not edit["first"] - 1 <= edit["last"] < below.get(path, 10**9):
            return f"{path}: wrong or overlapping lines {edit['first']} to {edit['last']}"
        below[path] = edit["first"]
        lines[edit["first"] - 1 : edit["last"]] = edit["replace"].removesuffix("\n").split("\n")
        texts[path] = "\n".join(lines)
    for edit in (e for e in answer.get("edits", []) if "find" in e):
        path = edit["path"]
        if path not in PLAN["change"]:
            return f"file outside the issue: {path}"
        old = texts.get(path) or (folder / path).read_text(encoding="utf-8")
        if old.count(edit["find"]) != 1:
            return f"{path}: the text to replace occurs {old.count(edit['find'])} times: {edit['find'][:80]!r}"
        texts[path] = old.replace(edit["find"], edit["replace"])
    for file in answer.get("files", []):
        if file["path"] not in PLAN["change"] + PLAN["create"]:
            return f"file outside the issue: {file['path']}"
        texts[file["path"]] = file["content"]
    for path, text in texts.items():
        (folder / path).write_text(text, encoding="utf-8")
    return "" if texts else "no files came back"


def faults(folder: Path, *command: str) -> list[str]:
    """The faults a tool prints, without line numbers, so that old faults can be told from new ones."""
    lines = run(folder, *command)[1].splitlines()
    return [re.sub(r":\d+(:\d+)?:", ":", line) for line in lines if re.match(r"\S+\.py:\d+", line)]


def tools(python: list[str]) -> dict[str, tuple[str, ...]]:
    return {
        "rules of the product": ("ruff", "check", "--output-format", "concise", *python),
        "rules of the line": ("ruff", "check", "--output-format", "concise", "--select", RULES, *python),
        "types": ("mypy", "--strict", "--ignore-missing-imports", "--follow-imports=silent", *python),
    }


def new_faults(folder: Path) -> list[tuple[str, bool, str]]:
    """Faults that were not there before the change; an old file may keep its old ones (design L-9)."""
    named = [p for p in PLAN["change"] + PLAN["create"] if p.endswith(".py")]
    after = {name: faults(folder, *command) for name, command in tools([p for p in named if (folder / p).exists()]).items()}
    run(folder, "git", "stash", "-qu")
    before = {name: faults(folder, *command) for name, command in tools([p for p in named if (folder / p).exists()]).items()}
    run(folder, "git", "stash", "pop", "-q")
    found = {name: list((Counter(after[name]) - Counter(before[name])).elements()) for name in after}
    return [(name, not lines, "\n".join(lines)) for name, lines in found.items()]


def tests(folder: Path) -> list[tuple[str, bool, str]]:
    python = [p for p in PLAN["change"] + PLAN["create"] if p.endswith(".py") and (folder / p).exists()]
    run(folder, "ruff", "format", *python)  # layout is a script's work, no try is spent on it
    run(folder, "ruff", "check", "--fix", *python)
    missing = [p for p in PLAN["change"] + PLAN["create"] if not run(folder, "git", "status", "--porcelain", p)[1]]
    return [
        ("every named file changed", not missing, ", ".join(missing)),
        *new_faults(folder),
        ("scenarios", *run(folder, sys.executable, "-m", PLAN["proof"])),
    ]


def main() -> int:
    results, product = Path(sys.argv[1]), Path(sys.argv[2]).resolve()
    rows, details = [], []
    for file in sorted(results.glob("*.json")):
        result = json.loads(file.read_text(encoding="utf-8"))
        run(product, "git", "reset", "-q", "--hard")
        run(product, "git", "clean", "-qfd")
        if result.get("start"):
            shutil.copytree(Path(__file__).parent / "tries" / result["start"] / "files", product, dirs_exist_ok=True)
        fault = result.get("error") or put(product, result["answer"])
        found = [("answer", False, fault)] if fault else tests(product)
        failed = [name for name, ok, _ in found if not ok]
        rows.append(f"| {file.stem} | {result['name']} | {'no: ' + ', '.join(failed) if failed else 'yes'} "
                    f"| {result.get('input', '')} | {result.get('tokens', '')} | {result['seconds']} |")
        run(product, "git", "add", "-A")
        details.append(f"##### {file.stem}")
        details += [f"[{name}]\n{text}" for name, ok, text in found if not ok]
        details.append(run(product, "git", "diff", "--cached")[1])
    print("| No | Case | Passed | Input tokens | All tokens | Seconds |\n| :--- | :--- | :--- | ---: | ---: | ---: |")
    print("\n".join(rows))
    print("\n".join(details))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

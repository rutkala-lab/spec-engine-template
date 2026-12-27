"""The source register: one file per entry, ``ingestion/register/<id lower>.yaml`` (docs/sources.md, D42).

Each file is one entry (a mapping with ``id``, ``status``, ``family``, ``licence`` and the other research fields);
its name is the entry's id in lower case (``PLS-001`` -> ``pls-001.yaml``). Two pull requests that review or
build different sources therefore never edit the same register file. Readers take the entries from ``entries()``,
in file-name order. Reads files only.
"""

from __future__ import annotations

import argparse
from pathlib import Path

import yaml

from ingestion.common import rhythm

ROOT = Path(__file__).resolve().parents[2]
FOLDER = Path("ingestion") / "register"  # relative to the repository root


def path(ident: str, root: Path = ROOT) -> Path:
    """The file of register entry `ident` (it need not exist yet)."""
    return root / FOLDER / f"{ident.lower()}.yaml"


def files(root: Path = ROOT) -> list[Path]:
    """The register files, in file-name order."""
    return sorted((root / FOLDER).glob("*.yaml"))


def entries(root: Path = ROOT) -> list[dict]:
    """Every register entry, in file-name order."""
    return [yaml.safe_load(file.read_text(encoding="utf-8")) for file in files(root)]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="check approved entries")
    parser.add_argument("--state", action="store_true", help="print state of approved entries")
    parser.add_argument("--root", type=Path, default=ROOT, help="repository root")
    args = parser.parse_args(argv)
    all_entries = entries(args.root)
    if args.check:
        errors: list[str] = []
        count = 0
        for entry in all_entries:
            if entry.get("status") != "approved":
                continue
            count += 1
            ident = str(entry.get("id", ""))
            errs = rhythm.check(entry)
            for err in errs:
                errors.append(f"refused: {ident}: {err}")
        if errors:
            print("\n".join(errors))
            return 1
        print(f"{count} approved entries, 0 refused")
        return 0
    if args.state:
        for entry in all_entries:
            if entry.get("status") != "approved":
                continue
            ident = str(entry.get("id", ""))
            st = rhythm.state(entry)
            print(f"{ident} {st}")
        return 0
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

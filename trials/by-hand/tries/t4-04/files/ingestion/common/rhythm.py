from __future__ import annotations

import json
from pathlib import Path
import sys

from ingestion.common import register

RHYTHMS: dict[str, int] = {
    "daily": 1,
    "weekly": 7,
    "monthly": 31,
    "quarterly": 92,
    "half-yearly": 184,
    "yearly": 366,
    "five-yearly": 1827,
    "irregular": 1,
}

RHYTHM_NAMES: dict[str, str] = {
    "daily": "a day",
    "weekly": "a week",
    "monthly": "a month",
    "quarterly": "a quarter",
    "half-yearly": "half a year",
    "yearly": "a year",
    "five-yearly": "five years",
}


def validate_entry(entry: dict) -> list[str]:
    """Validate rhythm and silence fields for an approved entry."""
    errors: list[str] = []
    ident = str(entry.get("id", ""))
    releases = entry.get("releases")
    silence = entry.get("longest_silence_days")

    if releases not in RHYTHMS:
        errors.append(f"refused: {ident}: releases")
    if not isinstance(silence, int) or silence < 1:
        errors.append(f"refused: {ident}: longest_silence_days")

    if releases in RHYTHMS and isinstance(silence, int) and silence >= 1:
        min_days = RHYTHMS[releases]
        if releases != "irregular" and silence < min_days:
            name = RHYTHM_NAMES[releases]
            errors.append(f"refused: {ident}: {silence} days is shorter than {name}")

    return errors


def main(argv: list[str] | None = None) -> int:
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--state", action="store_true")
    parser.add_argument("--root", type=Path, default=register.ROOT)
    args = parser.parse_args(argv)

    root = args.root
    entries = [e for e in register.entries(root) if e.get("status") == "approved"]

    if args.check:
        refused_count = 0
        for entry in entries:
            errs = validate_entry(entry)
            for err in errs:
                print(err)
                refused_count += 1
        if refused_count > 0:
            return 1
        print(f"{len(entries)} approved entries, 0 refused")
        return 0

    if args.state:
        for entry in entries:
            errs = validate_entry(entry)
            if errs:
                continue
            ident = entry.get("id")
            releases = entry.get("releases")
            silence = entry.get("longest_silence_days")
            state_data = json.dumps({"releases": releases, "silence": silence}, separators=(",", ":"))
            print(f"{ident} {state_data}")
        return 0

    return 0


if __name__ == "__main__":
    sys.exit(main())

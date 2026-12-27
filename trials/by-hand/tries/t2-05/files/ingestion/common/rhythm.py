"""Check and extract release rhythm and silence of register entries."""

from __future__ import annotations

from typing import Any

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

NAMES: dict[str, str] = {
    "daily": "a day",
    "weekly": "a week",
    "monthly": "a month",
    "quarterly": "a quarter",
    "half-yearly": "half a year",
    "yearly": "a year",
    "five-yearly": "five years",
}


def check(entry: dict[str, Any]) -> list[str]:
    """Check an approved entry for valid releases and longest_silence_days."""
    errors: list[str] = []
    releases = entry.get("releases")
    silence = entry.get("longest_silence_days")
    if not releases or releases not in RHYTHMS:
        errors.append("releases")
    if not isinstance(silence, int) or silence < 1:
        errors.append("longest_silence_days")
        return errors
    if releases in RHYTHMS and releases != "irregular":
        minimum = RHYTHMS[releases]
        if silence < minimum:
            name = NAMES.get(releases, "")
            errors.append(f"{silence} days is shorter than {name}")
    return errors


def state(entry: dict[str, Any]) -> dict[str, Any]:
    """Extract state dictionary from an approved entry."""
    return {
        "releases": str(entry.get("releases")),
        "silence": int(entry.get("longest_silence_days", 0)),
    }

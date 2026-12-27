"""Rhythm and silence checks for approved register entries."""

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

RHYTHM_NAMES: dict[str, str] = {
    "daily": "a day",
    "weekly": "a week",
    "monthly": "a month",
    "quarterly": "a quarter",
    "half-yearly": "half a year",
    "yearly": "a year",
    "five-yearly": "five years",
}


def check(entry: dict[str, Any]) -> list[str]:
    """Return a list of error messages for the entry."""
    errors: list[str] = []
    releases = entry.get("releases")
    silence = entry.get("longest_silence_days")

    if not releases or releases not in RHYTHMS:
        errors.append("releases")
    if not isinstance(silence, int) or silence < 1:
        errors.append("longest_silence_days")
        return errors

    if releases in RHYTHMS and isinstance(silence, int):
        min_days = RHYTHMS[str(releases)]
        if releases != "irregular" and silence < min_days:
            r_name = RHYTHM_NAMES[str(releases)]
            errors.append(f"{silence} days is shorter than {r_name}")

    return errors


def state(entry: dict[str, Any]) -> dict[str, Any]:
    """Extract rhythm and silence state from an entry."""
    return {
        "releases": str(entry.get("releases")),
        "silence": int(entry.get("longest_silence_days") or 0),
    }

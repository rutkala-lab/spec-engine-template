"""Source rhythm and release checks."""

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
    "half-yearly": "half a year",
    "yearly": "a year",
    "five-yearly": "five years",
    "monthly": "a month",
    "quarterly": "a quarter",
    "weekly": "a week",
    "daily": "a day",
}


def check(entry: dict[str, Any]) -> list[str]:
    """Check an approved entry for rhythm validity."""
    errors: list[str] = []
    releases = entry.get("releases")
    silence = entry.get("longest_silence_days")

    if not releases or releases not in RHYTHMS:
        errors.append("releases")
    if silence is None or not isinstance(silence, int) or silence < 1:
        errors.append("longest_silence_days")

    if errors:
        return errors

    min_days = RHYTHMS[str(releases)]
    if str(releases) != "irregular" and silence < min_days:
        rname = RHYTHM_NAMES.get(str(releases), str(releases))
        errors.append(f"{silence} days is shorter than {rname}")

    return errors


def state(entry: dict[str, Any]) -> dict[str, Any]:
    """Return state mapping for an entry."""
    return {
        "releases": str(entry.get("releases")),
        "silence": int(entry.get("longest_silence_days") or 0),
    }

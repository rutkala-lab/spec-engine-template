"""Rhythm and silence checks for approved source register entries."""

from __future__ import annotations

import json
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
    """Check an approved entry for valid releases and longest_silence_days."""
    errors: list[str] = []
    releases = entry.get("releases")
    silence = entry.get("longest_silence_days")

    if releases not in RHYTHMS:
        errors.append("releases")
    if not isinstance(silence, int) or silence < 1:
        errors.append("longest_silence_days")

    if releases in RHYTHMS and isinstance(silence, int) and silence >= 1:
        min_days = RHYTHMS[releases]
        if releases != "irregular" and silence < min_days:
            r_name = RHYTHM_NAMES[releases]
            errors.append(f"{silence} days is shorter than {r_name}")

    return errors


def state(entry: dict[str, Any]) -> str:
    """Return the state JSON string for an approved entry."""
    releases = str(entry.get("releases"))
    silence = int(entry.get("longest_silence_days"))
    payload: dict[str, Any] = {"releases": releases, "silence": silence}
    return json.dumps(payload, separators=(",", ":"))

"""Rhythm and silence validation for register entries."""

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

LABELS: dict[str, str] = {
    "daily": "a day",
    "weekly": "a week",
    "monthly": "a month",
    "quarterly": "a quarter",
    "half-yearly": "half a year",
    "yearly": "a year",
    "five-yearly": "five years",
}


def check(entries: list[dict[str, Any]]) -> list[str]:
    """Check all approved entries for valid rhythm and silence fields."""
    errors: list[str] = []
    for entry in entries:
        if entry.get("status") != "approved":
            continue
        ident = str(entry.get("id", ""))
        releases = entry.get("releases")
        if releases not in RHYTHMS:
            errors.append(f"{ident}: releases")
            continue
        silence = entry.get("longest_silence_days")
        if not isinstance(silence, int) or silence < 1:
            errors.append(f"{ident}: longest_silence_days")
            continue
        min_days = RHYTHMS[releases]
        if releases != "irregular" and silence < min_days:
            label = LABELS[releases]
            errors.append(f"{ident}: {silence} days is shorter than {label}")
    return errors


def state(entry: dict[str, Any]) -> str:
    """Return the state representation of an approved entry's rhythm."""
    releases = str(entry.get("releases"))
    silence = int(entry.get("longest_silence_days", 0))
    return json.dumps({"releases": releases, "silence": silence}, separators=(",", ":"))

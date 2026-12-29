"""What a run says about itself: annotations and the summary of a GitHub Actions run, plain lines elsewhere.

    report.annotate("notice", "prices loaded", {"files": 3, "rows": 390})
    report.step_summary("| file | rows |\n| --- | --- |\n| a.csv | 390 |")

With the variable ``RUN_FACTS`` every annotation is also added, uncut, to the file it names: one JSON list
``[level, title, data]`` a line, for a later step that keeps a record of the run.
"""

from __future__ import annotations

import json
import os
import sys
from typing import Any

LEVELS = ("notice", "warning", "error")
ANNOTATION_LIMIT = 3900  # characters; GitHub cuts at about 4 KB (measured by zohelo-data, not in GitHub's documents)
SUMMARY_LIMIT = 1024 * 1024  # bytes of one step; GitHub drops a larger summary as a whole
CUT = "\n\n… cut: the summary of a step holds at most 1 MiB\n"


def annotate(level: str, title: str, data: Any) -> None:
    """Says data, as JSON, under a title; level is notice, warning or error."""
    if level not in LEVELS:
        raise ValueError(f"level is one of {', '.join(LEVELS)}, not {level!r}")
    _keep([level, title, data])
    message = _json(data)
    if os.environ.get("GITHUB_ACTIONS") != "true":
        print(f"[{level}] {title}: {message}", flush=True)
        return
    if len(message) > ANNOTATION_LIMIT:
        message = message[: ANNOTATION_LIMIT - 12] + "…[truncated]"
    name = _escape(title).replace(":", "%3A").replace(",", "%2C")
    print(f"::{level} title={name}::{_escape(message)}", flush=True)


def step_summary(markdown: str) -> None:
    """Adds to the summary page of the run; elsewhere it does nothing."""
    path = os.environ.get("GITHUB_STEP_SUMMARY")
    if not path:
        return
    text = f"{markdown}\n".encode()
    with open(path, "ab") as file:
        room = SUMMARY_LIMIT - file.tell()
        if len(text) > room:
            kept = max(room - len(CUT.encode()), 0)
            text = (text[:kept].decode("utf-8", "ignore") + CUT).encode() if room >= len(CUT.encode()) else b""
        file.write(text)


def _keep(fact: list[Any]) -> None:
    """A record that cannot be written must not stop the run it describes."""
    path = os.environ.get("RUN_FACTS")
    if not path:
        return
    try:
        with open(path, "a", encoding="utf-8") as file:
            file.write(_json(fact) + "\n")
    except OSError as fault:
        print(f"RUN_FACTS not written: {fault}", file=sys.stderr, flush=True)


def _json(data: Any) -> str:
    return json.dumps(data, default=str, separators=(",", ":"))


def _escape(text: str) -> str:
    return text.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")

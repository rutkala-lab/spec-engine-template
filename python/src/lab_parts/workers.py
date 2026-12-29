"""Parallel workers of which one may stop, for example killed for its memory or by a fault in a C library.

    found = workers.run(load, ["a.csv", "b.csv"], workers=4)     # load(item) stands at the top level of its module

Every worker is a process of its own with its own connection, so the program knows which item a stopped worker had.
That item is tried once more alone, when the others are through. Workers are started new, not copied (``spawn``), so a
script that calls run() needs ``if __name__ == "__main__":``.
"""

from __future__ import annotations

from collections.abc import Callable
import contextlib
from multiprocessing import get_context
from multiprocessing.connection import Connection, wait
from multiprocessing.context import SpawnProcess
import time
from typing import Any, Final, cast

START_METHOD: Final = "spawn"  # new processes, never copies of this one

Work = Callable[[Any], Any]


def run(work: Work, items: list[Any], workers: int, deadline: float | None = None) -> dict[str, Any]:
    """Runs work(item) for every item in new processes. An item is a key of the answer: a text, a number, a tuple.

    {"done": {item: answer}, "refused": {item: reason}, "left": [items]}. An item whose worker stops is tried once
    more alone; stopped twice, it is refused with "worker stopped twice (signal 11)". An error of work itself refuses
    the item with the text of the error. deadline is a time of time.monotonic(); what was not begun by then is left.
    An item that was begun is waited for, however long it takes."""
    if workers < 1:
        raise ValueError(f"at least one worker is needed, not {workers}")
    found: dict[str, Any] = {"done": {}, "refused": {}, "left": []}
    for item in _all(work, items, workers, deadline, found):
        for again, kind in _all(work, [item], 1, deadline, found).items():
            found["refused"][again] = f"worker stopped twice ({kind})"
    return found


def _all(work: Work, items: list[Any], workers: int, deadline: float | None, found: dict[str, Any]) -> dict[Any, str]:
    """Adds the results to `found` and gives the items whose worker stopped, with how it stopped."""
    waiting, stopped = list(reversed(items)), dict[Any, str]()
    busy: dict[Any, tuple[SpawnProcess, Any]] = {}  # by its connection
    free: list[tuple[Any, SpawnProcess]] = []
    try:
        while True:
            while waiting and len(busy) < workers and (deadline is None or time.monotonic() < deadline):
                connection, process = free.pop() if free else _start(work)
                item = waiting.pop()
                busy[connection] = (process, item)
                with contextlib.suppress(BrokenPipeError, ConnectionResetError):  # it stopped already; seen below
                    connection.send((item,))
            if not busy:
                break
            for ready in cast(list[Any], wait(list(busy))):
                process, item = busy.pop(ready)
                try:
                    place, answer = ready.recv()
                except (EOFError, OSError):  # OSError: stopped in the middle of its answer
                    ready.close()
                    stopped[item] = _how(item, process)
                    continue
                found[place][item] = answer
                free.append((ready, process))
    finally:
        for connection, (process, _) in busy.items():  # only when this program itself is stopped
            process.terminate()
            connection.close()
        for connection, process in free:
            with contextlib.suppress(OSError):
                connection.send(None)
            process.join()
            connection.close()
    found["left"] += reversed(waiting)
    return stopped


def _start(work: Work) -> tuple[Any, SpawnProcess]:
    """A new worker and the connection to it."""
    context = get_context(START_METHOD)
    here, there = context.Pipe()
    process = context.Process(target=_serve, args=(work, there), daemon=True)
    process.start()
    there.close()  # the worker holds the only other end, so its end shows here
    return here, process


def _serve(work: Work, connection: Connection) -> None:
    """The worker: one item after the other, until none comes. An error belongs to its item, and the worker goes on."""
    while (sent := connection.recv()) is not None:
        try:
            result = ("done", work(sent[0]))
        except Exception as fault:
            result = ("refused", str(fault) or type(fault).__name__)
        try:
            connection.send(result)
        except (BrokenPipeError, ConnectionResetError):
            return  # the program is gone
        except Exception as fault:  # raised before anything is sent
            connection.send(("refused", f"the answer cannot be sent back: {fault}"))


def _how(item: Any, process: SpawnProcess) -> str:
    """How the worker ended, also printed: "signal 11" or "code 3"."""
    process.join()
    code = process.exitcode or 0
    kind = f"signal {-code}" if code < 0 else f"code {code}"
    print(f"{item}: worker stopped {'by' if code < 0 else 'with'} {kind}", flush=True)
    return kind

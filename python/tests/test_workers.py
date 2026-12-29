"""Workers that really stop."""

from __future__ import annotations

import contextlib
import io
import multiprocessing
from multiprocessing.connection import Connection
import os
from pathlib import Path
import signal
import tempfile
import time
from typing import Any
import unittest

from lab_parts import workers


def dies(item: str) -> str:
    if item == "b":
        os.kill(os.getpid(), signal.SIGSEGV)
    return f"{item} done"


def leaves(item: str) -> str:
    if item == "b":
        os._exit(3)
    return item


def once(item: str) -> str:
    name, _, mark = item.partition("|")
    if name == "b" and not Path(mark).exists():
        Path(mark).write_text("stopped once", encoding="utf-8")
        os.kill(os.getpid(), signal.SIGKILL)
    return name


def fails(item: str) -> str:
    if item == "b":
        raise ValueError("no such column: x")
    if item == "c":
        raise AssertionError
    return item


def answers(item: Any) -> Any:
    return (lambda: item) if item == "b" else item


def in_the_middle(item: str) -> Any:
    """Stopped when half of its answer is on its way."""
    if item == "b":

        def half(connection: Connection, answer: bytes, *_: Any) -> None:
            os.write(connection.fileno(), bytes(answer)[: len(answer) // 2])
            os._exit(9)

        Connection._send = half  # type: ignore[attr-defined]
    return item


def number(item: int) -> int:
    time.sleep(0.05)
    return os.getpid()


def slow(item: str) -> str:
    time.sleep(0.3)
    return item


def run(work: Any, items: list[Any], count: int = 2, deadline: float | None = None) -> tuple[dict[str, Any], str]:
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        return workers.run(work, items, count, deadline), out.getvalue()


@unittest.skipIf(os.name == "nt", "signals of Linux and macOS")
class Workers(unittest.TestCase):
    def tearDown(self) -> None:
        self.assertEqual(multiprocessing.active_children(), [])

    def test_a_worker_that_is_stopped(self) -> None:
        found, printed = run(dies, ["a", "b", "c"])
        done = {"a": "a done", "c": "c done"}
        self.assertEqual(found, {"done": done, "refused": {"b": "worker stopped twice (signal 11)"}, "left": []})
        self.assertEqual(printed, "b: worker stopped by signal 11\n" * 2)

    def test_a_worker_that_ends_by_itself(self) -> None:
        self.assertEqual(run(leaves, ["a", "b"])[0]["refused"], {"b": "worker stopped twice (code 3)"})

    def test_stopped_only_once(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            found, _ = run(once, [f"{name}|{folder}/mark" for name in "abc"])
        self.assertEqual((sorted(found["done"].values()), found["refused"]), (["a", "b", "c"], {}))

    def test_stopped_in_the_middle_of_its_answer(self) -> None:
        found, _ = run(in_the_middle, ["a", "b", "c"])
        self.assertEqual((set(found["done"]), found["refused"]), ({"a", "c"}, {"b": "worker stopped twice (code 9)"}))

    def test_an_error_of_the_work(self) -> None:
        found, _ = run(fails, ["a", "b", "c", "d"], 1)
        self.assertEqual(found["refused"], {"b": "no such column: x", "c": "AssertionError"})
        self.assertEqual(set(found["done"]), {"a", "d"})

    def test_an_answer_that_cannot_be_sent(self) -> None:
        found, printed = run(answers, ["a", "b", "c"], 1)
        self.assertRegex(found["refused"]["b"], "^the answer cannot be sent back: ")
        self.assertEqual((set(found["done"]), printed), ({"a", "c"}, ""))

    def test_any_item(self) -> None:
        self.assertEqual(run(answers, [None, 0, ("x", 1)])[0]["done"], {None: None, 0: 0, ("x", 1): ("x", 1)})
        self.assertEqual(run(answers, [])[0], {"done": {}, "refused": {}, "left": []})
        with self.assertRaises(ValueError):
            run(answers, ["a"], 0)

    def test_no_more_processes_than_workers(self) -> None:
        found, _ = run(number, list(range(12)), 3)
        self.assertEqual(len(found["done"]), 12)
        self.assertLessEqual(len(set(found["done"].values())), 3)

    def test_the_time_ends(self) -> None:
        items = [str(n) for n in range(40)]
        found, _ = run(slow, items, 2, time.monotonic() + 2)
        self.assertTrue(found["done"] and found["left"])
        self.assertEqual(sorted([*found["done"], *found["left"]]), sorted(items))
        self.assertEqual(found["left"], items[-len(found["left"]) :])
        self.assertEqual(run(slow, ["a"], 2, time.monotonic() - 1)[0]["left"], ["a"])


if __name__ == "__main__":
    unittest.main()

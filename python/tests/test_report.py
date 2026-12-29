"""Annotations and summaries as GitHub reads them."""

from __future__ import annotations

import contextlib
import io
import json
import os
from pathlib import Path
import tempfile
from typing import Any
import unittest
from unittest import mock

from lab_parts import report


def said(*what: Any, **env: str) -> str:
    out = io.StringIO()
    with mock.patch.dict(os.environ, env, clear=True), contextlib.redirect_stdout(out):
        report.annotate(*what)
    return out.getvalue()


class Annotations(unittest.TestCase):
    def test_elsewhere_a_plain_line(self) -> None:
        self.assertEqual(said("notice", "a, b: c", {"n": 1}), '[notice] a, b: c: {"n":1}\n')

    def test_on_github(self) -> None:
        found = said("error", "50%, a::b\nc", {"a": "100%"}, GITHUB_ACTIONS="true")
        self.assertEqual(found, '::error title=50%25%2C a%3A%3Ab%0Ac::{"a":"100%25"}\n')

    def test_a_long_one_is_cut_before_it_is_written_for_github(self) -> None:
        found = said("notice", "t", "%" * 5000, GITHUB_ACTIONS="true").removeprefix("::notice title=t::").strip()
        plain = found.replace("%25", "%")
        self.assertTrue(plain.endswith("%…[truncated]"))
        self.assertLessEqual(len(plain), report.ANNOTATION_LIMIT + 1)

    def test_unknown_level(self) -> None:
        with self.assertRaises(ValueError):
            said("info", "t", 1)

    def test_facts(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "facts.jsonl"
            said("notice", "a", {"path": Path("x")}, RUN_FACTS=str(path))
            said("error", "b", "x" * 9000, RUN_FACTS=str(path), GITHUB_ACTIONS="true")
            facts = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]
            self.assertEqual(facts, [["notice", "a", {"path": "x"}], ["error", "b", "x" * 9000]])
            err = io.StringIO()
            with contextlib.redirect_stderr(err):
                self.assertEqual(said("notice", "a", 1, RUN_FACTS=folder), "[notice] a: 1\n")
            self.assertIn("RUN_FACTS not written", err.getvalue())


class Summary(unittest.TestCase):
    def test_adds(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "summary.md"
            with mock.patch.dict(os.environ, {"GITHUB_STEP_SUMMARY": str(path)}):
                report.step_summary("# ż")
                report.step_summary("b")
                self.assertEqual(path.read_text(encoding="utf-8"), "# ż\nb\n")
                report.step_summary("ż" * report.SUMMARY_LIMIT)
                report.step_summary("more")
                report.step_summary("more")
            body = path.read_bytes()
            self.assertLessEqual(len(body), report.SUMMARY_LIMIT)
            self.assertTrue(body.decode().startswith("# ż\nb\nżż"))
            self.assertEqual(body.decode().count("… cut"), 1)

    def test_elsewhere_nothing(self) -> None:
        with mock.patch.dict(os.environ, {}, clear=True):
            report.step_summary("a")


if __name__ == "__main__":
    unittest.main()

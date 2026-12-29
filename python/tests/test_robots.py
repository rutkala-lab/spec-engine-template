"""robots.txt: the rules of RFC 9309, and what a program asks the sites for."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import threading
import time
from typing import Any
import unittest
from unittest import mock

import requests

from lab_parts import robots

Pages = dict[str, tuple[int, dict[str, str], bytes]]


@contextmanager
def site(pages: Pages) -> Iterator[tuple[str, list[str], list[str]]]:
    """A server on this machine: its address, the paths it was asked for, the User-Agents."""
    asked: list[str] = []
    agents: list[str] = []

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            asked.append(self.path)
            agents.append(self.headers["User-Agent"])
            status, headers, body = pages.get(self.path, (404, {}, b"no"))
            self.send_response(status)
            for name, value in {**headers, "Content-Length": str(len(body))}.items():
                self.send_header(name, value)
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *_: Any) -> None:
            """Prints nothing."""

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, args=(0.01,), daemon=True).start()
    try:
        yield f"http://127.0.0.1:{server.server_port}", asked, agents
    finally:
        server.shutdown()
        server.server_close()


def text(body: str, status: int = 200) -> tuple[int, dict[str, str], bytes]:
    return status, {"Content-Type": "text/plain"}, body.encode()


def opens(rules: str, path: str, agent: str = "my-program") -> bool:
    return robots.allowed(robots.parse(rules, agent), f"https://x.example{path}")


class Rules(unittest.TestCase):
    def check(self, rules: str, **paths: Any) -> None:
        for path, expected in paths["paths"].items():
            with self.subTest(rules=rules, path=path):
                self.assertIs(opens(rules, path), expected)

    def test_groups(self) -> None:
        rules = "User-agent: *\nDisallow: /\n\nUser-agent: other\nUser-agent: My-Program/2.0\nDisallow: /a\n\n"
        self.check(rules, paths={"/a": False, "/b": True})
        self.check(rules + "User-agent: my-program\nDisallow: /b", paths={"/a": False, "/b": False, "/c": True})
        self.check("User-agent: *\nDisallow: /\nUser-agent: my-program\nDisallow:", paths={"/a": True})
        self.check("User-agent: my-program-two\nDisallow: /", paths={"/a": True})
        self.check("Disallow: /", paths={"/a": True})  # a rule before any group
        self.check("User-agent: *\nSitemap: /s.xml\nUser-agent: x\nCrawl-delay: 5\nDisallow: /a", paths={"/a": False})

    def test_longest_rule_wins(self) -> None:
        self.check(
            "User-agent: *\nDisallow: /a\nAllow: /a/open\nDisallow: /same\nAllow: /same",
            paths={"/a": False, "/a/open/1": True, "/same": True, "/A": True},
        )
        # RFC 9309, 5.2
        rules = "User-Agent: *\nAllow: /example/page/\nDisallow: /example/page/disallowed.gif"
        self.check(rules, paths={"/example/page/": True, "/example/page/disallowed.gif": False})

    def test_wildcards(self) -> None:
        self.check("User-agent: *\nDisallow: *.gif$", paths={"/a.gif": False, "/a.gif?x": True, "/a.gif.gif": False})
        self.check("User-agent: *\nDisallow: /a*b*c", paths={"/a1b2c3": False, "/abc": False, "/acb": True})
        self.check("User-agent: *\nDisallow: /a$", paths={"/a": False, "/ab": True})
        self.check("User-agent: *\nDisallow: /ab*b$", paths={"/ab": True, "/abb": False, "/ab-b": False})
        self.check("User-agent: *\nDisallow: /*?s=", paths={"/x?s=1": False, "/x?t=1": True})
        self.check("User-agent: *\nDisallow: *", paths={"/": False, "/a": False})
        self.check("User-agent: *\nDisallow: /a$b", paths={"/a$b": False, "/a": True})

    def test_a_star_or_dollar_written_as_percent_is_the_character(self) -> None:
        rules = "User-agent: *\nDisallow: /file-with-a-%2A.html\nDisallow: /foo-%24"  # RFC 9309, 2.2.3
        self.check(rules, paths={"/file-with-a-*.html": False, "/file-with-a-b.html": True, "/foo-$1": False})

    def test_one_character_in_two_spellings(self) -> None:
        # the table of RFC 9309, 2.2.2
        for rule, path in {
            "/foo/bar?baz=quz": "/foo/bar?baz=quz",
            "/foo/bar?baz=https://foo.bar": "/foo/bar?baz=https%3A%2F%2Ffoo.bar",
            "/foo/bar/ツ": "/foo/bar/%E3%83%84",
            "/foo/bar/%E3%83%84": "/foo/bar/%e3%83%84",
            "/foo/bar/%62%61%7A": "/foo/bar/baz",
        }.items():
            self.check(f"User-agent: *\nDisallow: {rule}", paths={path: False})
        # both spellings are equally long, so Allow wins
        self.check("User-agent: *\nAllow: /żółw\nDisallow: /%C5%BC%C3%B3%C5%82w", paths={"/%C5%BC%C3%B3%C5%82w": True})

    def test_lines(self) -> None:
        self.check("\ufeffUSER-AGENT : *\r\ndisallow:/a # why\r# Disallow: /b\r\n", paths={"/a": False, "/b": True})
        self.check("<html><body>Not found</body></html>", paths={"/a": True})

    def test_many_stars_take_no_time(self) -> None:
        begin = time.monotonic()
        self.assertTrue(opens("User-agent: *\nDisallow: /" + "*a" * 200 + "$", "/" + "a" * 5000 + "b"))
        self.assertLess(time.monotonic() - begin, 1)


class Sites(unittest.TestCase):
    def rules(self, **more: Any) -> robots.Robots:
        return robots.Robots("my-program", "my-program/1.0", **more)

    def test_check(self) -> None:
        for name, get in {"urllib": None, "requests": robots.by_requests()}.items():
            with self.subTest(name), site({"/robots.txt": text("User-agent: *\nDisallow: /a")}) as (at, asked, agents):
                rules = self.rules(get=get)
                rules.check(f"{at}/b")
                rules.check(f"{at}/robots.txt")
                with self.assertRaises(robots.Disallowed) as raised:
                    rules.check(f"{at.replace('//', '//me:word@')}/a?key=hidden")
                self.assertEqual(str(raised.exception), f"robots.txt closes {at}/a?… (Disallow: /a)")
                self.assertFalse(rules.allowed(f"{at}/a"))
                self.assertEqual((asked, agents), (["/robots.txt"], ["my-program/1.0"]))

    def test_answers(self) -> None:
        for status, opened in {404: True, 403: True, 429: False, 500: False, 503: False}.items():
            for get in (None, robots.by_requests()):
                pages = {"/robots.txt": text("User-agent: *\nDisallow: /", status)}
                with self.subTest(status, get=get), site(pages) as (at, _, _agents):
                    self.assertIs(self.rules(get=get).allowed(f"{at}/a"), opened)

    def test_a_site_that_fails_is_asked_again_after_a_while(self) -> None:
        pages = {"/robots.txt": text("", 503)}
        with site(pages) as (at, asked, _):
            rules = self.rules()
            with self.assertRaisesRegex(robots.Disallowed, "answered 503"):
                rules.check(f"{at}/a")
            self.assertFalse(rules.allowed(f"{at}/b"))
            self.assertEqual(len(asked), 1)
            pages["/robots.txt"] = text("")
            now = time.time()
            with mock.patch.object(time, "time", lambda: now + robots.CLOSED_FOR + 1):
                self.assertTrue(rules.allowed(f"{at}/a"))

    def test_no_connection_is_the_error_of_the_caller(self) -> None:
        with self.assertRaises(OSError):
            self.rules().check("http://127.0.0.1:1/a")
        with self.assertRaises(requests.ConnectionError):
            self.rules(get=robots.by_requests()).check("http://127.0.0.1:1/a")

    def test_redirects(self) -> None:
        for get in (None, robots.by_requests()):
            for hops, opened in {5: False, 6: True}.items():
                pages: Pages = {f"/{n}": (302, {"Location": f"/{n + 1}"}, b"") for n in range(1, hops)}
                pages["/robots.txt"] = (301, {"Location": "/1"}, b"")
                pages[f"/{hops}"] = text("User-agent: *\nDisallow: /")
                with self.subTest(hops, get=get), site(pages) as (at, _, _agents):
                    self.assertIs(self.rules(get=get).allowed(f"{at}/a"), opened)

    def test_a_large_file_is_read_in_part(self) -> None:
        body = "User-agent: *\nDisallow: /a\n" + "#" * robots.MAX_BYTES + "\nDisallow: /b"
        for get in (None, robots.by_requests()):
            with self.subTest(get=get), site({"/robots.txt": text(body)}) as (at, _, _agents):
                rules = self.rules(get=get)
                self.assertEqual((rules.allowed(f"{at}/a"), rules.allowed(f"{at}/b")), (False, True))

    def test_threads_ask_once(self) -> None:
        with site({"/robots.txt": text("")}) as (at, asked, _):
            rules = self.rules()
            threads = [threading.Thread(target=rules.check, args=(f"{at}/{n}",)) for n in range(20)]
            for thread in threads:
                thread.start()
            for thread in threads:
                thread.join()
            self.assertEqual(asked, ["/robots.txt"])
            rules.forget()
            rules.check(f"{at}/a")
            self.assertEqual(asked, ["/robots.txt"] * 2)

    def test_names(self) -> None:
        for wrong in (("my program", ""), ("bot/1.0", ""), ("", ""), ("my-program", "Mozilla/5.0")):
            with self.subTest(wrong), self.assertRaises(ValueError):
                robots.Robots(*wrong)


class Store:
    def __init__(self, records: dict[str, Any] | None = None) -> None:
        self.records = records or {}

    def read(self, host: str) -> dict[str, Any] | None:
        return self.records.get(host)

    def write(self, host: str, record: dict[str, Any]) -> None:
        self.records[host] = record


class KeptCopies(unittest.TestCase):
    def run_with(self, answers: int = 200, /, **record: Any) -> tuple[bool, int, Any]:
        """A site that closes /a and a copy that closes nothing: is /a open, how often was the site asked, the copy."""
        with site({"/robots.txt": text("User-agent: *\nDisallow: /a", answers)}) as (at, asked, _):
            host = at.removeprefix("http://")
            store = Store({host: record} if record else {})
            opened = robots.Robots("my-program", kept=store).allowed(f"{at}/a")
            return opened, len(asked), store.records.get(host)

    def at(self, hours: float) -> str:
        return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() - hours * 3600))

    def test_age(self) -> None:
        old = {"host": "h", "status": 200, "text": ""}
        self.assertEqual(self.run_with(read=self.at(23), **old)[:2], (True, 0))
        for wrong in ({"read": self.at(25)}, {"read": self.at(-48)}, {"read": "soon"}, {}):
            with self.subTest(wrong):
                opened, asked, kept = self.run_with(**old, **wrong)
                self.assertEqual((opened, asked, kept["status"]), (False, 1, 200))
                self.assertIn("Disallow: /a", kept["text"])

    def test_only_an_answer_that_counts_is_kept(self) -> None:
        self.assertEqual(self.run_with(503), (False, 1, None))
        self.assertEqual(self.run_with(404)[2]["status"], 404)
        self.assertEqual(self.run_with(read=self.at(1), host="h", status=404, text="")[:2], (True, 0))


class Enforced(unittest.TestCase):
    def test_every_call_of_requests(self) -> None:
        pages = {
            "/robots.txt": text("User-agent: *\nDisallow: /closed"),
            "/open": text("yes"),
            "/moved": (302, {"Location": "/closed/1"}, b""),
        }
        with site(pages) as (at, asked, agents):
            end = robots.Robots("my-program", "my-program/1.0").enforce()
            try:
                self.assertEqual(requests.get(f"{at}/open").text, "yes")
                for path in ("/closed/1", "/moved"):
                    with self.subTest(path), self.assertRaises(robots.Disallowed), requests.Session() as session:
                        session.get(at + path)
            finally:
                end()
            self.assertEqual(asked, ["/robots.txt", "/open", "/moved"])
            self.assertEqual(agents[0], "my-program/1.0")
            requests.get(f"{at}/closed/1")
            self.assertEqual(asked[-1], "/closed/1")

    def test_robots_txt_that_moved(self) -> None:
        pages = {"/robots.txt": (301, {"Location": "/r"}, b""), "/r": text(""), "/open": text("yes")}
        with site(pages) as (at, _, _agents):
            end = robots.Robots("my-program").enforce()
            try:
                self.assertEqual(requests.get(f"{at}/open").status_code, 200)
            finally:
                end()


if __name__ == "__main__":
    unittest.main()

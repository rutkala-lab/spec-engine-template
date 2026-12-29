"""robots.txt by RFC 9309: may this program read this address?

    rules = robots.Robots("my-program", "my-program/1.0 (+https://example.org)")
    rules.check("https://example.com/page")     # raises Disallowed when the site closes it
    rules.enforce()                             # or: checks every call of the package requests in this process

The rules: the groups that name our program count together, else those for ``*``; the longest matching rule wins,
``Allow`` on a tie; ``*`` and ``$`` are wildcards; ``%xx`` and the character it stands for are the same. No robots.txt
(an answer of 400 to 499) means no rules. An answer of 429, or of 500 and more, closes the site. A connection that
fails is the error of the caller. Rules are read again after 24 hours.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime
import re
import threading
import time
from typing import Any, NamedTuple, Protocol
import urllib.error
from urllib.parse import quote, unquote_to_bytes, urljoin, urlsplit
import urllib.request

KEPT_FOR = 24 * 3600  # seconds; RFC 9309, 2.4
CLOSED_FOR = 300  # seconds until a site that gave no usable answer is asked again
MAX_REDIRECTS = 5  # RFC 9309, 2.3.1.2; more count as no robots.txt
MAX_BYTES = 1024 * 1024  # the RFC asks for at least 500 KiB; the rest of a larger file is not read
TIMEOUT = 30
PRINTABLE = "".join(map(chr, range(0x21, 0x7F))).replace("%", "")


class Answer(NamedTuple):
    """What a server said: ``location`` is the address a redirect names."""

    status: int
    location: str | None
    body: bytes


Get = Callable[[str, dict[str, str]], Answer]


class Kept(Protocol):
    """A store that outlives the process. A record: ``{"host", "read", "status", "text"}``, ready for JSON.

    A store that does not answer should give None and lose the write: robots.txt is then read from the site."""

    def read(self, host: str) -> dict[str, Any] | None: ...

    def write(self, host: str, record: dict[str, Any]) -> None: ...


class Disallowed(RuntimeError):
    """The site closes this address to us; ``reason`` is the rule, or the answer that gave no rules."""

    def __init__(self, url: str, reason: str) -> None:
        self.url, self.reason = url, reason
        parts = urlsplit(url)
        # The part after "?" may hold a key, and this text ends up in logs.
        shown = f"{_origin(url)}{parts.path or '/'}{'?…' if parts.query else ''}"
        super().__init__(f"robots.txt closes {shown} ({reason})")


class Rule(NamedTuple):
    """One line ``Allow`` or ``Disallow``."""

    allow: bool
    pattern: str

    def __str__(self) -> str:
        return f"{'Allow' if self.allow else 'Disallow'}: {self.pattern}"

    def matches(self, target: bytes) -> bool:
        """target: path and query with every %xx decoded."""
        pieces = [unquote_to_bytes(piece) for piece in self.pattern.removesuffix("$").split("*")]
        if not target.startswith(pieces[0]):
            return False
        at = len(pieces[0])
        ends = self.pattern.endswith("$")
        if len(pieces) == 1:
            return not ends or at == len(target)
        for piece in pieces[1:-1] if ends else pieces[1:]:
            found = target.find(piece, at)
            if found < 0:
                return False
            at = found + len(piece)
        return not ends or (target.endswith(pieces[-1]) and len(target) - len(pieces[-1]) >= at)

    def length(self) -> int:
        """Octets of the pattern, in one spelling, so that %7E and ~ count the same."""
        return len(quote(unquote_to_bytes(self.pattern), safe=PRINTABLE))


def parse(text: str, agent: str) -> list[Rule]:
    """The rules of robots.txt that hold for ``agent``."""
    groups: dict[str, list[Rule]] = {}
    names: list[str] = []
    in_rules = True
    for line in re.split(r"[\r\n]+", text.lstrip("\ufeff")):
        field, colon, value = line.split("#", 1)[0].partition(":")
        field, value = field.strip().lower(), value.strip()
        if not colon:
            continue
        if field == "user-agent":
            if in_rules:
                names, in_rules = [], False
            names.append(_token(value))
            groups.setdefault(names[-1], [])
        elif field in ("allow", "disallow"):
            in_rules = True
            if value:
                for name in names:
                    groups[name].append(Rule(field == "allow", value))
    return groups.get(agent.lower(), groups.get("*", []))


def deciding(rules: list[Rule], url: str) -> Rule | None:
    """The rule that decides about this address; None when no rule matches, so it is open."""
    parts = urlsplit(url)
    target = unquote_to_bytes((parts.path or "/") + (f"?{parts.query}" if parts.query else ""))
    found = [rule for rule in rules if rule.matches(target)]
    return max(found, key=lambda rule: (rule.length(), rule.allow), default=None)


def allowed(rules: list[Rule], url: str) -> bool:
    """Whether these rules leave the address open."""
    rule = deciding(rules, url)
    return rule is None or rule.allow


class Robots:
    """The rules of every site this program reads.

    agent       the name sites use for us in robots.txt: letters, ``-`` and ``_`` only
    user_agent  the full text we send; the RFC wants the name in it
    get         sends one request without following a redirect: ``by_urllib``, ``by_requests()``, or one of your own,
                for example with a certificate
    kept        a store for the next runs, see Kept
    """

    def __init__(self, agent: str, user_agent: str = "", get: Get | None = None, kept: Kept | None = None) -> None:
        if not re.fullmatch(r"[A-Za-z_-]+", agent):
            raise ValueError(f"the name for robots.txt holds letters, - and _ only: {agent!r}")
        if user_agent and agent.lower() not in user_agent.lower():
            raise ValueError(f"the User-Agent {user_agent!r} does not hold the name {agent!r}")
        self.agent = agent
        self.headers = {"User-Agent": user_agent or agent}
        self._get, self._kept = get or by_urllib, kept
        self._known: dict[str, tuple[float, list[Rule], str]] = {}  # origin: until when, the rules, why it is closed
        self._locks: dict[str, threading.Lock] = {}
        self._lock = threading.Lock()

    def allowed(self, url: str) -> bool:
        """Whether we may read this address."""
        return self._closed_by(url) is None

    def check(self, url: str) -> None:
        """Raises Disallowed when we may not read this address."""
        reason = self._closed_by(url)
        if reason is not None:
            raise Disallowed(url, reason)

    def enforce(self) -> Callable[[], None]:
        """From now on every call of the package ``requests`` in this process is checked, redirects included.

        Gives the function that ends it. A process started later has to call it again."""
        import requests

        send = requests.Session.send
        if self._get is by_urllib:
            self._get = by_requests(send)

        def checked(session: Any, request: Any, **options: Any) -> Any:
            self.check(request.url or "")
            return send(session, request, **options)

        def end() -> None:
            requests.Session.send = send  # type: ignore[method-assign]

        requests.Session.send = checked  # type: ignore[assignment, method-assign]
        return end

    def forget(self) -> None:
        """Reads every robots.txt again at the next question, for example between two tests."""
        with self._lock:
            self._known = {}

    def _closed_by(self, url: str) -> str | None:
        if urlsplit(url).path == "/robots.txt":
            return None  # always open; RFC 9309, 2.2.2
        rules, closed = self._rules(_origin(url))
        if closed:
            return closed
        rule = deciding(rules, url)
        return None if rule is None or rule.allow else str(rule)

    def _rules(self, origin: str) -> tuple[list[Rule], str]:
        with self._lock:
            lock = self._locks.setdefault(origin, threading.Lock())
        with lock:  # threads that start together ask the site once
            until, rules, closed = self._known.get(origin, (0.0, [], ""))
            if time.time() >= until:
                until, rules, closed = self._read(origin)
                self._known[origin] = until, rules, closed
            return rules, closed

    def _read(self, origin: str) -> tuple[float, list[Rule], str]:
        host = urlsplit(origin).netloc
        record = self._kept.read(host) if self._kept else None
        until = _until(record)
        if record is None or not time.time() < until <= time.time() + KEPT_FOR:
            answer = self._ask(f"{origin}/robots.txt")
            if answer.status == 429 or answer.status >= 500:
                return time.time() + CLOSED_FOR, [], f"robots.txt answered {answer.status}"
            text = answer.body.decode("utf-8", "replace") if 200 <= answer.status < 300 else ""
            read = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
            record = {"host": host, "read": read, "status": answer.status, "text": text}
            until = time.time() + KEPT_FOR
            if self._kept:
                self._kept.write(host, record)
        return until, parse(record["text"], self.agent) if 200 <= record["status"] < 300 else [], ""

    def _ask(self, url: str) -> Answer:
        for _ in range(MAX_REDIRECTS + 1):
            answer = self._get(url, self.headers)
            if not (300 <= answer.status < 400 and answer.location):
                break
            url = urljoin(url, answer.location)
        return answer


def by_urllib(url: str, headers: dict[str, str]) -> Answer:
    """One request with the standard library."""

    class Stay(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *_: Any) -> None:
            return None

    if urlsplit(url).scheme not in ("http", "https"):
        raise ValueError(f"not a web address: {url}")
    try:
        answer = urllib.request.build_opener(Stay).open(urllib.request.Request(url, headers=headers), timeout=TIMEOUT)
    except urllib.error.HTTPError as other:  # every answer but 2xx
        answer = other
    with answer:
        return Answer(answer.status, answer.headers.get("Location"), answer.read(MAX_BYTES))


def by_requests(send: Callable[..., Any] | None = None, **options: Any) -> Get:
    """One request with the package requests; options go to ``send``, for example ``verify="roots.pem"``.

    send is ``requests.Session.send`` as it was before anyone replaced it."""
    import requests

    original = send or requests.Session.send

    def get(url: str, headers: dict[str, str]) -> Answer:
        with requests.Session() as session:
            # Redirects are followed by hand: left to requests, each hop would come back through a checked ``send``,
            # which asks for this same robots.txt again until the stack overflows.
            request = session.prepare_request(requests.Request("GET", url, headers=headers))
            around = session.merge_environment_settings(url, {}, True, options.get("verify"), options.get("cert"))
            settings = {**around, "timeout": TIMEOUT, **options, "allow_redirects": False, "stream": True}
            with original(session, request, **settings) as answer:
                body = b""
                for part in answer.iter_content(64 * 1024):
                    body += part
                    if len(body) >= MAX_BYTES:
                        break
                return Answer(answer.status_code, answer.headers.get("Location"), body[:MAX_BYTES])

    return get


def _token(value: str) -> str:
    """The name in a User-agent line: "Example-Bot/1.0" is written often, and means example-bot."""
    found = re.match(r"[A-Za-z_-]+", value)
    return found.group().lower() if found else value.lower()[:1]


def _origin(url: str) -> str:
    """Scheme and host, without a name or password in front."""
    parts = urlsplit(url)
    return f"{parts.scheme.lower()}://{parts.netloc.rpartition('@')[2].lower()}"


def _until(record: dict[str, Any] | None) -> float:
    """When a kept copy ends; 0 for a copy that is missing or damaged."""
    try:
        whole = record is not None and isinstance(record["text"], str) and isinstance(record["status"], int)
        return datetime.fromisoformat(record["read"]).timestamp() + KEPT_FOR if record and whole else 0.0
    except (KeyError, TypeError, ValueError):
        return 0.0

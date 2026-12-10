"""Client HTTP poli : respect du robots.txt, pause entre requêtes par hôte, reprises limitées."""
from __future__ import annotations

import logging
import time
import urllib.robotparser
from urllib.parse import urlsplit

import requests

from settings import settings

log = logging.getLogger(__name__)


class RobotsDisallowed(Exception):
    """L'URL est interdite aux robots par le site : on ne la demande pas."""


class PoliteClient:
    def __init__(self) -> None:
        cfg = settings()
        self.user_agent = cfg["user_agent"]
        self.delay = float(cfg["request_delay_s"])
        self.retries = int(cfg["max_retries"])
        self.timeout = int(cfg["timeout_s"])
        self.session = requests.Session()
        self.session.headers["User-Agent"] = self.user_agent
        self._last: dict[str, float] = {}
        self._robots: dict[str, urllib.robotparser.RobotFileParser | None] = {}

    def allowed(self, url: str) -> bool:
        parts = urlsplit(url)
        host = f"{parts.scheme}://{parts.netloc}"
        if host not in self._robots:
            rp = urllib.robotparser.RobotFileParser()
            try:
                resp = self.session.get(host + "/robots.txt", timeout=self.timeout)
                if resp.status_code >= 400:
                    rp = None  # pas de robots.txt : rien n'est interdit
                else:
                    rp.parse(resp.text.splitlines())
            except requests.RequestException:
                rp = None
            self._robots[host] = rp
        rp = self._robots[host]
        return True if rp is None else rp.can_fetch(self.user_agent, url)

    def _wait(self, url: str) -> None:
        host = urlsplit(url).netloc
        last = self._last.get(host)
        if last is not None:
            pause = self.delay - (time.monotonic() - last)
            if pause > 0:
                time.sleep(pause)
        self._last[host] = time.monotonic()

    def get(self, url: str, *, check_robots: bool = True, **kwargs) -> requests.Response:
        if check_robots and not self.allowed(url):
            raise RobotsDisallowed(url)
        kwargs.setdefault("timeout", self.timeout)
        for attempt in range(self.retries + 1):
            self._wait(url)
            try:
                resp = self.session.get(url, **kwargs)
            except requests.RequestException as exc:
                if attempt == self.retries:
                    raise
                log.warning("Erreur réseau %s (%s), nouvel essai", url, exc)
                time.sleep(2 ** attempt * self.delay)
                continue
            if resp.status_code in (429, 500, 502, 503, 504) and attempt < self.retries:
                wait = float(resp.headers.get("Retry-After", 2 ** attempt * self.delay * 2))
                log.warning("HTTP %s sur %s, pause %.0fs", resp.status_code, url, wait)
                time.sleep(min(wait, 120))
                continue
            return resp
        raise RuntimeError("inaccessible")  # pragma: no cover

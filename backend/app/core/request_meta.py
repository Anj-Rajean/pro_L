"""Informations sur le client HTTP : IP réelle (derrière proxy de confiance) et appareil."""

from __future__ import annotations

import hashlib
import ipaddress
from dataclasses import dataclass

from fastapi import Request
from user_agents import parse as parse_user_agent

from app.core.config import get_settings


@dataclass(frozen=True)
class ClientInfo:
    ip: str | None
    user_agent: str | None
    device: str
    browser: str

    @property
    def fingerprint(self) -> str:
        """Empreinte grossière de l'appareil (navigateur + système), sans l'IP."""
        return hashlib.sha256(f"{self.browser}|{self.device}".encode()).hexdigest()


def _valid_ip(value: str | None) -> str | None:
    if not value:
        return None
    try:
        return str(ipaddress.ip_address(value.strip()))
    except ValueError:
        return None


def _is_trusted(address: str, trusted: list[str]) -> bool:
    """Adresse appartenant à un proxy de confiance (IP exacte ou réseau CIDR)."""
    try:
        ip = ipaddress.ip_address(address.strip())
    except ValueError:
        return False
    for entry in trusted:
        try:
            if ip in ipaddress.ip_network(entry.strip(), strict=False):
                return True
        except ValueError:
            continue
    return False


def client_ip(request: Request) -> str | None:
    peer = request.client.host if request.client else None
    trusted = get_settings().trusted_proxies
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded and peer and _is_trusted(peer, trusted):
        # Le dernier saut non fiable est la vraie IP cliente (les précédents peuvent être forgés).
        hops = [h.strip() for h in forwarded.split(",") if h.strip()]
        for hop in reversed(hops):
            if not _is_trusted(hop, trusted):
                return _valid_ip(hop)
    return _valid_ip(peer)


def client_info(request: Request) -> ClientInfo:
    raw_ua = (request.headers.get("user-agent") or "")[:512] or None
    if raw_ua:
        ua = parse_user_agent(raw_ua)
        browser = f"{ua.browser.family} {ua.browser.version_string}".strip()[:120]
        kind = "Mobile" if ua.is_mobile else "Tablette" if ua.is_tablet else "Ordinateur"
        device = f"{kind} · {ua.os.family} {ua.os.version_string}".strip()[:120]
    else:
        browser, device = "Inconnu", "Appareil inconnu"
    return ClientInfo(ip=client_ip(request), user_agent=raw_ua, device=device, browser=browser)

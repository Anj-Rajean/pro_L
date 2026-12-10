"""Chargement de la configuration (fichiers YAML du dossier config/)."""
from __future__ import annotations

import logging
from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parent
CONFIG = ROOT / "config"
DATA = ROOT / "data"
REPORTS = ROOT / "reports"
LOGS = ROOT / "logs"
DB_PATH = DATA / "collector.sqlite"
BROWSER_PROFILES = DATA / "browser"


def _load(name: str) -> dict[str, Any]:
    with open(CONFIG / f"{name}.yaml", encoding="utf-8") as fh:
        return yaml.safe_load(fh) or {}


@lru_cache
def settings() -> dict[str, Any]:
    return _load("settings")


@lru_cache
def keywords() -> dict[str, Any]:
    return _load("keywords")


@lru_cache
def countries() -> dict[str, Any]:
    return _load("countries")


@lru_cache
def sources() -> dict[str, Any]:
    return _load("sources")


def queries(country: str) -> list[str]:
    """Requêtes de recherche : Madagascar d'abord, puis les pays africains demandés."""
    kw = keywords()
    if country.lower() == "madagascar":
        return list(kw["madagascar"])
    names = [c["name"] for c in countries()["africa"]]
    if country.lower() in ("afrique", "africa", "all", "tous"):
        targets = names
    else:
        targets = [n for n in names if n.lower() == country.lower()]
        if not targets:
            raise ValueError(f"Pays inconnu : {country}. Pays prévus : Madagascar, {', '.join(names)}")
    return [t.format(pays=p) for p in targets for t in kw["africa_templates"]]


def setup_logging() -> None:
    LOGS.mkdir(parents=True, exist_ok=True)
    logging.basicConfig(
        filename=LOGS / "collector.log",
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )

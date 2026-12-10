"""Projets synthétiques malgaches, calibrés sur les projets réels. Chaque ligne produite est marquée `synthetique`.

Méthode (chaque choix est une hypothèse, écrite dans HYPOTHESES et reprise dans le classeur) :
- un projet synthétique copie les ratios de quantités par m² d'un projet réel « donneur » (mémoires malgaches en priorité,
  puis métrés indiens corrigés), mis à l'échelle de sa surface (de son emprise pour la toiture), avec un bruit de ±15 % ;
- son coût = Σ quantités × prix unitaires des DQE malgaches indexés par l'inflation de la Banque mondiale,
  divisé par la part du coût total que ces postes représentent dans les mémoires ;
- sa durée = chemin critique de ses tâches, équipes calibrées pour retrouver le planning réel d'Ankerana (27 semaines).
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd

from features.catalog import map_items
from features.derive import derive_tasks
from features.mada import MADA_ITEMS, MADA_PROJECTS, cpi_factor, mada_items, mada_projects
from features.reference import INR_TO_MGA

SEED = 2026
PRICE_YEAR = 2025
ANKERANA = "MG-ANR"
WORKING_DAYS_PER_WEEK = 5
ANKERANA_WORKING_DAYS = 27 * WORKING_DAYS_PER_WEEK
WORKING_DAYS_PER_MONTH = 52 * WORKING_DAYS_PER_WEEK / 12
MADA_DONOR_WEIGHT = 0.5
FLOORS = (1, 2, 3, 4, 5)
FLOOR_WEIGHTS = (0.35, 0.30, 0.20, 0.10, 0.05)
FOOTPRINT_MEDIAN_M2 = 90.0
FOOTPRINT_SIGMA = 0.35
FOOTPRINT_BOUNDS = (40.0, 300.0)
QUANTITY_SIGMA = 0.15
PRICE_SIGMA = 0.10
DURATION_SIGMA = 0.10
CREW_SURFACE_EXPONENT = 0.5
YEARS = (2016, 2025)
CITIES = {
    "Antananarivo": ("Analamanga", 0.45),
    "Toamasina": ("Atsinanana", 0.10),
    "Antsirabe": ("Vakinankaratra", 0.10),
    "Mahajanga": ("Boeny", 0.10),
    "Fianarantsoa": ("Haute Matsiatra", 0.08),
    "Toliara": ("Atsimo-Andrefana", 0.07),
    "Antsiranana": ("Diana", 0.05),
    "Ambositra": ("Amoron'i Mania", 0.05),
}

HYPOTHESES = pd.DataFrame(
    [
        ("Donneurs", f"{MADA_DONOR_WEIGHT:.0%} des projets synthétiques copient un mémoire malgache, le reste un métré indien corrigé", "Priorité aux données malgaches (demande utilisateur) ; seuls 3 mémoires ont un DQE détaillé"),
        ("Niveaux", " / ".join(f"R+{f - 1} : {w:.0%}" for f, w in zip(FLOORS, FLOOR_WEIGHTS, strict=True)), "Hypothèse : maisons basses majoritaires ; aucune statistique publique trouvée"),
        ("Emprise", f"log-normale, médiane {FOOTPRINT_MEDIAN_M2:.0f} m², σ {FOOTPRINT_SIGMA}, bornée {FOOTPRINT_BOUNDS[0]:.0f}–{FOOTPRINT_BOUNDS[1]:.0f} m²", "Hypothèse ; ordre de grandeur des mémoires (emprises de 75 à 280 m²)"),
        ("Villes", ", ".join(f"{c} {w:.0%}" for c, (_, w) in CITIES.items()), "Hypothèse : pondération approximative par taille de ville"),
        ("Années", f"{YEARS[0]}–{YEARS[1]}, uniforme", "Période couverte par la série d'inflation et les mémoires récents"),
        ("Quantités", f"ratios par m² du donneur × bruit log-normal σ {QUANTITY_SIGMA}", "Variabilité entre projets : hypothèse"),
        ("Prix", f"médiane des PU des DQE malgaches datés, indexés par l'inflation (Banque mondiale) ; bruit σ {PRICE_SIGMA}", "PU absents des mémoires : médiane des PU indiens × taux INR→MGA"),
        ("Postes manquants", "catégorie absente du métré du donneur : coût médian au m² de cette catégorie dans les mémoires datés", "Évite un coût sous-estimé quand le donneur n'a pas de ligne de toiture, d'enduit…"),
        ("Postes non modélisés", "coût des postes rattachés ÷ part qu'ils représentent dans les DQE malgaches (médiane)", "Menuiseries, plomberie, électricité hors points… ne sont pas des tâches T01–T12"),
        ("Niveau des coûts", "coûts synthétiques multipliés par un facteur unique pour que leur coût au m² médian (prix 2025) égale celui des projets malgaches datés", "Les quantités des métrés indiens × prix malgaches surestimaient le coût (≈ ×1,6)"),
        ("Taille des équipes", f"facteur d'Ankerana × (surface ÷ 800 m²)^{CREW_SURFACE_EXPONENT}", "Hypothèse : une petite maison mobilise moins d'ouvriers ; un seul planning réel ne permet pas d'estimer l'exposant"),
        ("Durée", f"chemin critique ÷ {WORKING_DAYS_PER_MONTH:.2f} jours ouvrés par mois ; équipes calibrées sur Ankerana (27 semaines = {ANKERANA_WORKING_DAYS} jours ouvrés) ; bruit σ {DURATION_SIGMA}", "Semaine de 5 jours : hypothèse ; le planning d'Ankerana inclut des postes non modélisés"),
    ],
    columns=["paramètre", "valeur", "justification"],
)


def _mapped_share() -> float:
    """Part du coût TTC des mémoires couverte par les postes rattachés à une tâche (médiane des DQE détaillés)."""
    covered = MADA_ITEMS.groupby("project_id").amount_mga.sum()
    total = MADA_PROJECTS.set_index("project_id").cost_ttc_mga
    return float((covered / total[covered.index]).median())


MAPPED_SHARE = _mapped_share()


def _mada_prices() -> pd.DataFrame:
    it = map_items(mada_items()).merge(MADA_PROJECTS[["project_id", "year"]], on="project_id")
    return it[it.year.notna()][["rate_id", "rate_mga", "year"]]


_MADA_PRICES = _mada_prices()


def _real_cost_per_m2() -> float:
    """Coût TTC au m² médian des mémoires datés, en prix de PRICE_YEAR."""
    p = MADA_PROJECTS.dropna(subset=["year"])
    return float((p.cost_ttc_mga / p.surface_m2 * [cpi_factor(int(y), PRICE_YEAR) for y in p.year]).median())


REAL_COST_PER_M2 = _real_cost_per_m2()


def crew_scales(projects: pd.DataFrame, anchor_scale: float) -> dict[str, float]:
    """Facteur d'équipe par projet : celui d'Ankerana, modulé par la racine du rapport des surfaces."""
    anchor = float(MADA_PROJECTS.set_index("project_id").surface_m2[ANKERANA])
    return {pid: anchor_scale * (s / anchor) ** CREW_SURFACE_EXPONENT for pid, s in zip(projects.project_id, projects.surface_m2, strict=True)}


def unit_prices(year: int, fallback: pd.Series | None = None) -> pd.Series:
    """Prix unitaire médian (Ar) par coefficient, exprimé en prix de l'année `year`."""
    p = _MADA_PRICES.assign(price=[r * cpi_factor(y, year) for r, y in zip(_MADA_PRICES.rate_mga, _MADA_PRICES.year, strict=True)])
    prices = p.groupby("rate_id").price.median()
    if fallback is not None:
        extra = fallback[~fallback.index.isin(prices.index)] * cpi_factor(PRICE_YEAR, year)
        prices = pd.concat([prices, extra])
    return prices


def task_cost_per_m2(year: int) -> pd.Series:
    """Coût médian par m² bâti de chaque catégorie de tâche dans les DQE malgaches datés, en prix de `year`."""
    it = map_items(mada_items()).merge(MADA_PROJECTS[["project_id", "year", "surface_m2"]], on="project_id")
    it = it[it.year.notna()]
    it = it.assign(value=[a * cpi_factor(y, year) / s for a, y, s in zip(it.amount_mga, it.year, it.surface_m2, strict=True)])
    return it.groupby(["project_id", "task_code"]).value.sum().groupby("task_code").median()


@dataclass(frozen=True)
class Donors:
    projects: pd.DataFrame
    items: pd.DataFrame
    fallback_prices: pd.Series


def donor_pool(projects: pd.DataFrame, items: pd.DataFrame) -> Donors:
    """Donneurs : projets réels ayant des lignes rattachées (mémoires malgaches et métrés indiens corrigés)."""
    india = map_items(items[items.residential])
    india = india[india.task_code.notna()]
    mada = map_items(mada_items())
    cols = ["project_id", "sub_category", "item_name", "unit", "quantity", "task_code", "rate_id"]
    all_items = pd.concat([mada[cols], india[cols]], ignore_index=True)
    real = pd.concat([mada_projects(), projects], ignore_index=True)
    real = real[real.project_id.isin(set(all_items.project_id))][["project_id", "surface_m2", "num_floors"]].copy()
    is_mada = real.project_id.str.startswith("MG-")
    n_mada, n_india = int(is_mada.sum()), int((~is_mada).sum())
    weight = np.where(is_mada, MADA_DONOR_WEIGHT / max(n_mada, 1), (1 - MADA_DONOR_WEIGHT) / max(n_india, 1))
    if n_india == 0:
        weight = np.where(is_mada, 1 / n_mada, 0.0)
    real["weight"] = weight / weight.sum()
    real["footprint_m2"] = real.surface_m2 / real.num_floors
    priced = india[india.rate_per_unit_inr.notna()] if "rate_per_unit_inr" in india else india.iloc[0:0]
    fallback = priced.groupby("rate_id").rate_per_unit_inr.median() * INR_TO_MGA if len(priced) else pd.Series(dtype=float)
    return Donors(real.reset_index(drop=True), all_items, fallback)


def generate(n: int, donors: Donors, seed: int = SEED) -> tuple[pd.DataFrame, pd.DataFrame]:
    """`n` projets synthétiques et leurs lignes de métré (non rattachées : passer par map_items)."""
    rng = np.random.default_rng(seed)
    floors = rng.choice(FLOORS, size=n, p=FLOOR_WEIGHTS)
    footprint = np.clip(np.exp(rng.normal(np.log(FOOTPRINT_MEDIAN_M2), FOOTPRINT_SIGMA, n)), *FOOTPRINT_BOUNDS).round(2)
    surface = (footprint * floors).round(2)
    cities = list(CITIES)
    city = rng.choice(len(cities), size=n, p=[w for _, w in CITIES.values()])
    year = rng.integers(YEARS[0], YEARS[1] + 1, size=n)
    month = rng.integers(1, 13, size=n)
    donor = rng.choice(len(donors.projects), size=n, p=donors.projects.weight.to_numpy())
    price_noise = np.exp(rng.normal(0, PRICE_SIGMA, n))

    by_donor = dict(tuple(donors.items.groupby("project_id", sort=False)))
    prices = {y: unit_prices(int(y), donors.fallback_prices) for y in range(YEARS[0], YEARS[1] + 1)}
    per_m2 = {y: task_cost_per_m2(y) for y in range(YEARS[0], YEARS[1] + 1)}
    item_frames, costs = [], []
    for i in range(n):
        d = donors.projects.iloc[donor[i]]
        src = by_donor[d.project_id]
        ratio = np.where(src.task_code == "T12", footprint[i] / d.footprint_m2, surface[i] / d.surface_m2)
        qty = (src.quantity.to_numpy() * ratio * np.exp(rng.normal(0, QUANTITY_SIGMA, len(src)))).round(3)
        pid = f"SY-{i + 1:05d}"
        item_frames.append(
            pd.DataFrame(
                {
                    "item_id": [f"{pid}-{k:02d}" for k in range(len(src))],
                    "project_id": pid,
                    "sub_category": src.sub_category.to_numpy(),
                    "item_name": src.item_name.to_numpy(),
                    "unit": src.unit.to_numpy(),
                    "quantity": qty,
                }
            )
        )
        unit = src.rate_id.map(prices[int(year[i])]).fillna(0.0).to_numpy()
        # Catégories absentes du métré du donneur : coût médian au m² des mémoires (sinon le coût serait sous-estimé).
        missing = per_m2[int(year[i])].drop(index=list(set(src.task_code)), errors="ignore")
        costs.append((float((qty * unit).sum()) + float(missing.sum()) * surface[i]) / MAPPED_SHARE * price_noise[i])

    # Calage du niveau : coût au m² médian (prix 2025) = celui des mémoires malgaches datés.
    to_ref = np.array([cpi_factor(int(y), PRICE_YEAR) for y in year])
    costs = np.asarray(costs) * (REAL_COST_PER_M2 / float(np.median(np.asarray(costs) / surface * to_ref)))
    ids = [f"SY-{i + 1:05d}" for i in range(n)]
    donor_ids = donors.projects.project_id.to_numpy()[donor]
    projects = pd.DataFrame(
        {
            "project_id": ids,
            "building_type": [f"maison individuelle (R+{f - 1})" for f in floors],
            "surface_m2": surface,
            "num_floors": floors,
            "city": [cities[c] for c in city],
            "state": [CITIES[cities[c]][0] for c in city],
            "country": "Madagascar",
            "project_start_date": [f"{y}-{m:02d}-01" for y, m in zip(year, month, strict=True)],
            "estimated_duration_months": np.nan,
            "cost_inr": np.nan,
            "cost_inr_original": np.nan,
            "cost_mga_direct": np.round(costs, 0),
            "provenance": "synthetique",
            "source_ref": [f"synthétique — ratios du projet réel {d}" for d in donor_ids],
            "donnee_synthetique": True,
            "duration_learnable": True,
        }
    )
    items = pd.concat(item_frames, ignore_index=True).assign(residential=True, priced=True, provenance="synthetique")
    return projects, items


def calibrate_crew_scale(mapped_items: pd.DataFrame, projects: pd.DataFrame, target_days: float = ANKERANA_WORKING_DAYS) -> float:
    """Facteur d'équipe tel que le chemin critique d'Ankerana égale son planning réel (dichotomie)."""
    one = projects[projects.project_id == ANKERANA]
    mine = mapped_items[mapped_items.project_id == ANKERANA]

    def days(k: float) -> float:
        return float(derive_tasks(mine, one, crew_scale=k).ef.max())

    lo, hi = 0.25, 64.0
    for _ in range(40):
        mid = (lo * hi) ** 0.5
        lo, hi = (mid, hi) if days(mid) > target_days else (lo, mid)
    return round(hi, 4)


def attach_durations(projects: pd.DataFrame, tasks: pd.DataFrame, seed: int = SEED) -> pd.DataFrame:
    """Durée des projets synthétiques = chemin critique en mois (× bruit) ; les projets réels gardent leur durée source."""
    rng = np.random.default_rng(seed + 1)
    cpm = tasks.groupby("project_id").ef.max() / WORKING_DAYS_PER_MONTH
    out = projects.copy()
    syn = out.donnee_synthetique.fillna(False).astype(bool)
    noise = np.exp(rng.normal(0, DURATION_SIGMA, int(syn.sum())))
    out.loc[syn, "estimated_duration_months"] = (out.loc[syn, "project_id"].map(cpm).to_numpy() * noise).round(1)
    return out

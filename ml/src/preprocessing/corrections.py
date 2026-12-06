"""Corrections C01–C07 des métrés indiens, chacune journalisée avec sa règle et son motif."""

from __future__ import annotations

from dataclasses import dataclass

import pandas as pd

SQFT_TO_M2 = 0.092903
SQM_PER_SQFT_ERROR = 10.7639
MAX_LEVELS = 5
ROOF_OVERHANG = 1.15
HOUSE_TYPE = "Residential - Independent House"
CODES = ("C01", "C02", "C03", "C04", "C05", "C06", "C07")

# (sous-catégorie, article) ; « * » désigne toute la sous-catégorie.
NON_RESIDENTIAL: frozenset[tuple[str, str]] = frozenset(
    {
        ("Transformer", "*"),
        ("DG Set", "*"),
        ("Cable Trays", "*"),
        ("Fire Safety Electrical", "*"),
        ("Cables", "*"),
        ("Pumps", "*"),
        ("Lighting", "LED street/flood light 50W"),
        ("Lighting", "Emergency exit light"),
        ("Switchgear", "Main LT panel (custom)"),
        ("Switchgear", "MCCB panel 200A"),
    }
)


@dataclass(frozen=True)
class Correction:
    code: str
    rule: str
    motive: str
    rows: int
    before: str
    after: str


def _example(before: object, after: object) -> tuple[str, str]:
    return str(before), str(after)


def _non_residential(items: pd.DataFrame) -> pd.Series:
    whole = {sub for sub, name in NON_RESIDENTIAL if name == "*"}
    named = {(sub, name) for sub, name in NON_RESIDENTIAL if name != "*"}
    pairs = list(zip(items.sub_category, items.item_name, strict=True))
    return items.sub_category.isin(whole) | pd.Series([p in named for p in pairs], index=items.index)


def correct(projects: pd.DataFrame, items: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame, list[Correction]]:
    """Ne garde que les maisons individuelles et applique C02, C03, C01, C07, C04, C05, C06."""
    log: list[Correction] = []
    p = projects[projects.building_type == HOUSE_TYPE].copy()
    p["provenance"] = "public"

    # C02 — surface en m².
    p["surface_m2"] = p.built_up_area_sqft * SQFT_TO_M2
    first = p.iloc[0]
    log.append(
        Correction(
            "C02",
            "Surface bâtie convertie de sqft en m² (× 0,092903).",
            "Le cahier des charges et l'application expriment les surfaces en m².",
            len(p),
            *_example(f"{first.built_up_area_sqft} sqft", f"{first.surface_m2:.2f} m²"),
        )
    )

    # C03 — au plus 5 niveaux.
    too_high = p.num_floors > MAX_LEVELS
    sample = p[too_high].iloc[0] if too_high.any() else None
    log.append(
        Correction(
            "C03",
            f"Maisons de plus de {MAX_LEVELS} niveaux exclues (projet et lignes).",
            "Une maison individuelle de 6 à 15 niveaux est incohérente ; le domaine de l'application est de 1 à 5 niveaux.",
            int(too_high.sum()),
            *_example(
                f"{sample.project_id} : {sample.num_floors} niveaux" if sample is not None else "aucun",
                "exclu",
            ),
        )
    )
    p = p[~too_high].copy()
    it = items[items.project_id.isin(p.project_id)].copy()
    it["quantity_original"] = it.quantity
    it["provenance"] = "public"

    # C01 — postes en m² mesurés en sqft.
    sqm = it.unit == "sqm"
    ex = it[sqm].iloc[0] if sqm.any() else None
    it.loc[sqm, "quantity"] = it.loc[sqm, "quantity"] / SQM_PER_SQFT_ERROR
    it.loc[sqm, "amount_inr"] = (it.loc[sqm, "quantity"] * it.loc[sqm, "rate_per_unit_inr"]).round(2)
    it.loc[sqm, "provenance"] = "corrige"
    log.append(
        Correction(
            "C01",
            "Quantités des postes en m² divisées par 10,7639 ; montant recalculé (quantité × prix unitaire).",
            "Environ 10 m² de carrelage et 10 m² de toiture par m² bâti : des surfaces en sqft ont été "
            "comptées comme des m². Après division, environ 0,93 m² de carrelage par m², ce qui est plausible. "
            "Les postes en m³ et en kg sont plausibles et ne sont pas modifiés.",
            int(sqm.sum()),
            *_example(
                f"{ex.item_name} : {ex.quantity_original} m²" if ex is not None else "aucun",
                f"{ex.quantity_original / SQM_PER_SQFT_ERROR:.2f} m²" if ex is not None else "aucun",
            ),
        )
    )

    # C07 — toiture limitée à l'emprise.
    footprint = it.project_id.map(p.set_index("project_id").surface_m2 / p.set_index("project_id").num_floors)
    cap = footprint * ROOF_OVERHANG
    roof = (it.sub_category == "Roofing") & (it.unit == "sqm") & (it.quantity > cap)
    ex = it[roof].iloc[0] if roof.any() else None
    before = f"{ex.item_name} : {ex.quantity:.2f} m²" if ex is not None else "aucun"
    it.loc[roof, "quantity"] = cap[roof]
    it.loc[roof, "amount_inr"] = (it.loc[roof, "quantity"] * it.loc[roof, "rate_per_unit_inr"]).round(2)
    it.loc[roof, "provenance"] = "corrige"
    log.append(
        Correction(
            "C07",
            f"Toiture limitée à l'emprise (surface ÷ niveaux) × {ROOF_OVERHANG} pour les débords.",
            "La source ignore le nombre de niveaux : la toiture dépassait l'emprise du bâtiment.",
            int(roof.sum()),
            before,
            f"{it.loc[ex.name, 'quantity']:.2f} m²" if ex is not None else "aucun",
        )
    )

    # C04 — équipements non résidentiels.
    it["residential"] = ~_non_residential(it)
    ex = it[~it.residential].iloc[0] if (~it.residential).any() else None
    log.append(
        Correction(
            "C04",
            "Postes d'immeuble ou d'usine retirés du coût des maisons (transformateur, groupe électrogène, "
            "chemins de câbles, câbles armés, alarme incendie, pompes, éclairage de rue, tableaux de puissance) ; "
            "coût d'origine conservé dans cost_inr_original.",
            "Ces équipements ne relèvent pas d'une maison individuelle et gonflent la cible ML01.",
            int((~it.residential).sum()),
            *_example(f"{ex.item_name} (inclus)" if ex is not None else "aucun", "retiré du coût"),
        )
    )

    # C05 — lignes sans prix.
    it["priced"] = it.rate_per_unit_inr.notna()
    ex = it[~it.priced].iloc[0] if (~it.priced).any() else None
    log.append(
        Correction(
            "C05",
            "Lignes sans prix unitaire : quantité conservée, aucun montant imputé, exclues du coût.",
            "Inventer un prix fausserait la cible ML01 ; la quantité reste utile aux matériaux.",
            int((~it.priced).sum()),
            *_example(f"{ex.item_name} : prix vide" if ex is not None else "aucun", "exclue du coût"),
        )
    )

    # C06 — durée manquante.
    missing = p.estimated_duration_months.isna()
    log.append(
        Correction(
            "C06",
            "Durée manquante laissée vide ; projet exclu de ML02 uniquement.",
            "On n'impute pas une cible.",
            int(missing.sum()),
            *_example(f"{p[missing].project_id.iloc[0]} : vide" if missing.any() else "aucun", "exclu de ML02"),
        )
    )

    p["cost_inr_original"] = p.total_project_cost_inr
    counted = it[it.residential & it.priced]
    # Aucune ligne chiffrée : coût inconnu (vide), jamais 0.
    p["cost_inr"] = p.project_id.map(counted.groupby("project_id").amount_inr.sum()).round(2)
    p.loc[p.cost_inr != p.cost_inr_original, "provenance"] = "corrige"
    order = {code: i for i, code in enumerate(CODES)}
    return p.reset_index(drop=True), it.reset_index(drop=True), sorted(log, key=lambda c: order[c.code])

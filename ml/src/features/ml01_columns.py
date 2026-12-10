"""Colonnes étendues de ML01 et ML02 (formats de MLdata/dataset_complet.csv et dataset_complet(1).csv).

Règle : une caractéristique n'est remplie que si elle est documentée ou calculable.
- Lignes synthétiques externes : valeurs de leur fichier (hypothèses de scénario).
- Mémoires malgaches : valeurs lues dans le mémoire (DQE et texte), sinon « inconnu ».
- Maisons indiennes et synthétiques IOLTY : « inconnu » (la source ou le générateur ne les décrit pas).
- price_index : niveau des prix de l'année ÷ niveau 2025 (inflation Banque mondiale) ; 1,0 pour des prix 2025.
Les numériques inconnus (floor_height, price_index) restent vides : jamais de valeur inventée.
"""

from __future__ import annotations

import pandas as pd

from features.mada import MADA_PROJECTS, cpi_factor

COLUMNS = [
    "id", "project_id", "country", "surface_m2", "num_floors", "building_type", "city", "region", "start_year",
    "start_month", "cost_mga", "provenance", "donnee_synthetique", "split", "finishing_level", "structure_type",
    "foundation_type", "wall_material", "roof_type", "soil_type", "terrain_slope", "floor_height",
    "site_accessibility", "price_index", "source_url", "cost_scope", "cost_kind", "price_year",
    "feature_provenance", "verification_status", "eligible_experimental",
]
CATEGORICAL = ["finishing_level", "structure_type", "foundation_type", "wall_material", "roof_type", "soil_type",
               "terrain_slope", "site_accessibility"]
UNKNOWN = "inconnu"
PRICE_BASE_YEAR = 2025
INDIA_SOURCE = "MLdata/archive(3).zip : boq_projects.csv, boq_line_items.csv (jeu public, origine non datée)"

# Caractéristiques lues dans les mémoires (mot-clé et ligne de DQE) ; absentes = « inconnu ».
# MG-AMB et MG-WEB1 : reprises de la fiche MLdata/documentaire_a_verifier.csv fournie par l'utilisateur.
MADA_FEATURES: dict[str, dict[str, str]] = {
    "MG-AMB": {"structure_type": "beton_arme", "foundation_type": "semelles_isolees", "wall_material": "brique_cuite",
               "roof_type": "inclinee"},
    "MG-FID": {"structure_type": "beton_arme", "foundation_type": "semelles_isolees", "wall_material": "parpaing",
               "roof_type": "plate"},      # béton armé, semelles isolées, maçonnerie de parpaing (4-04), toiture terrasse (8-05)
    "MG-RBJ": {"structure_type": "beton_arme", "foundation_type": "semelles_isolees", "wall_material": "parpaing",
               "roof_type": "plate"},      # béton 350 + acier HA, parpaing (IV-6), dalle pleine en toiture terrasse
    "MG-VTB": {"structure_type": "bois", "foundation_type": "plots_beton", "wall_material": "bois",
               "roof_type": "inclinee"},   # ossature bois sur plots (1.4), charpente et couverture en tôle
    "MG-VTP": {"foundation_type": "maconnerie_moellons", "wall_material": "parpaing", "roof_type": "inclinee"},
    "MG-WEB1": {"structure_type": "beton_arme", "wall_material": "brique_pleine"},
}


def derive_features(items: pd.DataFrame) -> dict[str, dict[str, object]]:
    """Caractéristiques déduites des lignes de métré ou de DQE d'un projet (pas d'hypothèse ajoutée) :
    - murs : maçonnerie de briques, de blocs AAC, ou les deux ;
    - toiture : dalle en béton armé étanchée -> plate ; tôle -> inclinée ;
    - structure : béton armé si une ligne de béton armé ou d'acier existe ;
    - fondations : béton armé de semelles (« footings ») -> semelles en béton armé (type non précisé)."""
    out: dict[str, dict[str, str]] = {}
    for pid, g in items.groupby("project_id"):
        names = (g.sub_category + "|" + g.item_name).tolist()
        has = lambda prefix: any(n.startswith(prefix) for n in names)  # noqa: E731
        f: dict[str, object] = {}
        brick, aac = has("Masonry|Brick"), has("Masonry|AAC")
        masonry = g[g.sub_category == "Masonry"]
        if not masonry.empty and masonry.thickness.notna().any():
            # Épaisseur de la maçonnerie la plus présente (230 mm brique, 200 mm bloc AAC), lue dans le libellé.
            main = masonry.dropna(subset=["thickness"]).sort_values("quantity").iloc[-1]
            f["wall_thickness_m"] = float(main.thickness)
        if brick or aac:
            f["wall_material"] = "mixte_brique_aac" if brick and aac else "brique_cuite" if brick else "bloc_beton_cellulaire"
        if has("Roofing|RCC roof slab"):
            f["roof_type"] = "plate"
        elif has("Roofing|Tôle"):
            f["roof_type"] = "inclinee"
        if has("Concrete|RCC") or has("Reinforcement|"):
            f["structure_type"] = "beton_arme"
        if has("Concrete|RCC M25 for footings"):
            f["foundation_type"] = "semelles_beton_arme"
        if f:
            out[pid] = f
    return out


def _price_index(year: float) -> float:
    if pd.isna(year):
        return float("nan")
    return round(1 / cpi_factor(int(year), PRICE_BASE_YEAR), 4)


ML02_COLUMNS = [
    "id", "project_id", "country", "surface_m2", "num_floors", "building_type", "city", "region", "start_year",
    "start_month", "provenance", "donnee_synthetique", "split", "finishing_level", "structure_type",
    "foundation_type", "wall_material", "roof_type", "soil_type", "terrain_slope", "floor_height",
    "site_accessibility", "feature_provenance", "verification_status", "eligible_experimental", "surface_kind",
    "source_url", "duration_months", "duration_kind", "duration_scope", "cible_apprenable", "notes", "source_page",
]


ML03_COLUMNS = [
    "id", "project_id", "country", "surface_m2", "num_floors", "building_type", "city", "region", "start_year",
    "start_month", "provenance", "donnee_synthetique", "split", "finishing_level", "structure_type",
    "foundation_type", "wall_material", "roof_type", "soil_type", "terrain_slope", "floor_height",
    "site_accessibility", "feature_provenance", "verification_status", "eligible_experimental", "surface_kind",
    "footprint_m2", "side_m_estimated", "wall_thickness_m", "slab_thickness_m", "wall_area_estimated_m2",
    "concrete_volume_estimated_m3", "roof_area_estimated_m2", "ciment_kg", "sable_m3", "gravier_m3", "acier_kg",
    "briques_u", "bois_m3", "carrelage_m2", "peinture_L", "couverture_m2", "eau_L", "source_url", "quantity_kind",
    "notes",
]
NUMERIC = {"surface_m2", "num_floors", "start_year", "start_month", "cost_mga", "duration_months", "floor_height",
           "price_index", "price_year", "source_page", "footprint_m2", "side_m_estimated", "wall_thickness_m",
           "slab_thickness_m", "wall_area_estimated_m2", "concrete_volume_estimated_m3", "roof_area_estimated_m2",
           "ciment_kg", "sable_m3", "gravier_m3", "acier_kg", "briques_u", "bois_m3", "carrelage_m2", "peinture_L",
           "couverture_m2", "eau_L"}


def _surface_kind(basis: str) -> str:
    b = str(basis)
    if b.startswith("déduite"):
        return "deduite"
    if "emprise" in b:
        return "emprise"
    return "citee"


def _values(row: pd.Series, mada: pd.DataFrame, derived: dict[str, dict[str, str]]) -> dict[str, object]:
    """Colonnes étendues d'une ligne IOLTY (hors lignes externes), remplies seulement si connues."""
    pid, prov = row.project_id, str(row.provenance)
    values: dict[str, object] = {c: UNKNOWN for c in CATEGORICAL}
    values.update(derived.get(pid, {}))  # déduit du métré ; une valeur lue dans le mémoire passe devant
    if prov == "mada_these":
        p = mada.loc[pid]
        values.update(MADA_FEATURES.get(pid, {}))
        web = pid.startswith("MG-WEB")
        values.update(
            price_index=_price_index(p.year), source_url=p.source_url, cost_scope="construction_ttc",
            cost_kind="devis_estimatif", price_year=p.year,
            feature_provenance="documented_partial" if pid in MADA_FEATURES else "derive_dqe" if pid in derived else "unknown",
            verification_status="source_consultee_non_relue" if web else "source_lue",
            eligible_experimental=False, surface_kind=_surface_kind(p.surface_basis),
            duration_kind="previsionnelle", duration_scope="travaux", notes=p.reference,
            quantity_kind="derive_dqe_consommations",
        )
    elif prov in ("corrige", "public", "derive") or str(pid).startswith("PRJ"):
        values.update(
            price_index=float("nan"), source_url=INDIA_SOURCE, cost_scope="construction_boq_converti",
            cost_kind="metre_public_corrige", price_year=float("nan"),
            feature_provenance="derive_metre" if pid in derived else "unknown",
            verification_status="source_heritee_non_reverifiee", eligible_experimental=False,
            surface_kind="convertie_sqft_m2", duration_kind=UNKNOWN, duration_scope=UNKNOWN,
            notes="Durée de la source, sans lien établi avec les entrées (cible non apprenable)",
            quantity_kind="derive_metre_consommations",
        )
    else:  # synthétique IOLTY (features/synthetic.py) : prix malgaches indexés en 2025, durée du chemin critique
        values.update(
            price_index=1.0, source_url=pd.NA, cost_scope="construction_simulee", cost_kind="simulation",
            price_year=float(PRICE_BASE_YEAR), feature_provenance="derive_metre_synthetique" if pid in derived else "non_simule",
            verification_status="simulation",
            eligible_experimental=True, surface_kind=pd.NA, duration_kind="simulation_chemin_critique",
            duration_scope="construction_complete_derivee",
            notes="Durée = chemin critique des tâches dérivées, avec bruit (features/synthetic.py)",
            quantity_kind="simulation_derivee",
        )
    return values


def _extend(table: pd.DataFrame, external: pd.DataFrame, columns: list[str],
            derived: dict[str, dict[str, str]] | None = None) -> pd.DataFrame:
    t = table.copy()
    for c in columns:
        if c not in t:
            t[c] = pd.NA
        if t[c].dtype != object and c not in NUMERIC | {"donnee_synthetique", "cible_apprenable"}:
            t[c] = t[c].astype(object)
    mada = MADA_PROJECTS.set_index("project_id")
    ext = external.set_index("id") if not external.empty else pd.DataFrame()
    first_extra = columns.index("finishing_level")
    for i, row in t.iterrows():
        if row.id in ext.index and (str(row.provenance).startswith("synthetique_externe:")
                                    or str(row.provenance) == "memoire_en_ligne"):
            src = ext.loc[row.id]
            for c in columns[first_extra:]:
                if c in src and c != "split":
                    t.at[i, c] = src[c]
            continue
        for c, v in _values(row, mada, derived or {}).items():
            if c in columns and c not in ("cible_apprenable",):
                t.at[i, c] = v
    t["donnee_synthetique"] = t["donnee_synthetique"].astype(bool)
    return t[columns]


def extend_ml01(table: pd.DataFrame, external: pd.DataFrame,
                derived: dict[str, dict[str, str]] | None = None) -> pd.DataFrame:
    """Ajoute à ML01 les colonnes du format de MLdata/dataset_complet.csv."""
    return _extend(table, external, COLUMNS, derived)


def extend_ml02(table: pd.DataFrame, external: pd.DataFrame,
                derived: dict[str, dict[str, str]] | None = None) -> pd.DataFrame:
    """Ajoute à ML02 les colonnes du format de MLdata/dataset_complet(1).csv."""
    return _extend(table, external, ML02_COLUMNS, derived)


def extend_ml03(table: pd.DataFrame, external: pd.DataFrame,
                derived: dict[str, dict[str, object]] | None = None) -> pd.DataFrame:
    """Ajoute à ML03 les colonnes du format de MLdata/dataset_complet(2).csv. Les surfaces de murs, volume de béton
    et surface de toiture « estimés » restent vides hors lignes externes : calculés depuis le métré, ils seraient les
    quantités mêmes dont viennent les cibles (fuite de cible) ; l'épaisseur de dalle n'est dans aucune source."""
    return _extend(table, external, ML03_COLUMNS, derived)

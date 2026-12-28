"""Tests de ML01 à ML03 sur des projets malgaches réels uniquement 
Le calage de complet.py juge chaque document sans l'utiliser.

Chaque ligne garde son origine : `devis` (étude relue dans le document) ou `a_verifier` (collecte non relue).
Un document compte une fois, quel que soit son nombre de projets.
"""

import pandas as pd

from commun import DONNEES, facteur_ipc
from prix_reels import projets_reels

REFERENCE = 2025  # dernière année couverte par l'indice des prix
# Quantités relevées dans les devis que ML03 prédit aussi.
RELEVEES = {"E03-T05": "total_fer_beton_kg", "E03-T12": "total_toiture_m2", "E05-T07": "total_carrelage_m2"}


def fiches(r: pd.DataFrame, entrees: list[str]) -> pd.DataFrame:
    """Projets au format du modèle. Les entrées absentes des sources prennent une valeur courante, la même avant et après."""
    chambres = (r.surface_m2 / 30).round().clip(lower=1).astype(int)
    return pd.DataFrame({
        "annee": REFERENCE, "saison_demarrage": "seche", "region": r.region.str.replace("[' ]", "_", regex=True),
        "zone_urbaine_rurale": "peripherie", "zone_cyclonique": 0, "acces_chantier": "camion_direct", "nature_sol": "laterite_ferme",
        "mur_soutenement_m2": 0, "surface_habitable_m2": r.surface_m2, "nb_niveaux": r.num_floors.astype(int), "hauteur_sous_plafond_m": 3.0,
        "nb_chambres": chambres, "nb_sdb_wc": (chambres * 0.55 + 1).round().astype(int), "materiau_mur_principal": "brique_cuite",
        "type_toiture": "tole_bac_prelaquee", "standing": r.standing.fillna("standard") if "standing" in r else "standard", "installation_solaire": "aucune", "autonomie_eau": "cuve_surpresseur"})[entrees]


def prix() -> pd.DataFrame:
    """Coût au m² de maisons de 40 à 500 m², ramené à 2025."""
    devis = projets_reels().assign(origine="devis")
    devis["document"] = devis.project_id
    a = pd.read_csv(DONNEES / "complet" / "a_verifier_projets.csv")
    catalogue = a[a.project_id.str.startswith(("NEW_ROYAL", "NEW_BATIREVE", "NEW_TSILA"))].copy()
    catalogue["document"] = catalogue.project_id.str.split("_").str[1]
    # Niveaux absents du catalogue Royal : plain-pied jusqu'à 130 m², un étage au-delà.
    catalogue["num_floors"] = catalogue.num_floors.fillna((catalogue.surface_m2 > 130) + 1)
    # Autres habitations avec un coût complet. Hazovy : seule l'offre « clé en main » comprend toute la construction.
    cles = {"MEM_ALASORA_R2": 1, "MEM_ANDRONONOBE_VILLA": 2, "NEW_MEM_BETSIZARAINA_R1_HAB": 1, "NEW_HAZOVY_CLE_EN_MAIN_rooftop": 1,
            "NEW_HAZOVY_CLE_EN_MAIN_sans_rooftop": 1, "NEW_TRANOFALY": 1, "NEW_NEWSMADA_61": 1}
    divers = a[a.project_id.isin(cles)].copy()
    divers["document"] = divers.project_id.where(~divers.project_id.str.contains("HAZOVY"), "HAZOVY")
    divers["surface_m2"] *= divers.project_id.map(cles)  # Andrononobe : surface au sol de 115,8 m², deux niveaux
    divers["num_floors"] = divers.num_floors.fillna(1)
    divers["standing"] = divers.project_id.map({"NEW_NEWSMADA_61": "economique"})  # seul standing écrit dans une source
    autres = pd.concat([catalogue, divers]).assign(origine="a_verifier")
    autres = autres[autres.surface_m2.between(40, 500) & (autres.cout_mga > 0)]
    r = pd.concat([devis, autres], ignore_index=True)
    # Prix de catalogue sans date : pris comme actuels.
    r["reel"] = r.cout_mga / r.surface_m2 * [1.0 if pd.isna(x) else facteur_ipc(int(x), REFERENCE) for x in r.annee]
    r["region"] = r.region.fillna("Analamanga")
    return r


def durees() -> pd.DataFrame:
    """Durées de chantier : quatre mesurées, trois prévues à l'étude. Les chantiers de bénévoles sont écartés."""
    r = pd.read_csv(DONNEES / "complet" / "reel_projets.csv")
    r = r[r.duree_mois.notna() & r.surface_m2.notna() & ~r.usage_conseille.fillna("").str.contains("bénévoles")].reset_index(drop=True)
    return r.assign(reel=r.duree_mois * 30, document=r.project_id, origine="devis")

"""Prix unitaires malgaches relevés, ramenés à l'année de référence des générateurs (2026)."""

import pandas as pd
from commun import DONNEES

INFLATION = 0.075  # celle des générateurs


def prix() -> dict[str, float]:
    p = pd.read_csv(DONNEES / "ml02_v2_materiaux" / "reel_prix_materiaux.csv")
    p = p[~p.controle.fillna("").str.startswith("atypique")]
    # Le ciment a des relevés de 2026 : ils passent avant les prix anciens corrigés de l'inflation.
    ciment = p[(p.material == "ciment") & (p.unit == "sac 50 kg") & (p.annee == 2026)].prix_unitaire_ar.median()
    mediane = lambda nom: p[p.material == nom].prix_2025_ar.median() * (1 + INFLATION)
    return {"ciment": float(ciment), "fer": mediane("acier"), "brique": mediane("brique"),
            "parpaing": mediane("parpaing"), "sable": mediane("sable"), "gravier": mediane("gravillon")}


def projets_reels() -> pd.DataFrame:
    """Habitations réelles dans le domaine des modèles de prix (40 à 500 m², 1 à 4 niveaux)."""
    r = pd.read_csv(DONNEES / "complet" / "reel_projets.csv")
    r = r[r.usage_conseille.isin(["entrainement", "vérification"]) & r.surface_m2.between(40, 500) & r.num_floors.between(1, 4)]
    return r[r.cout_mga > 0].reset_index(drop=True)


if __name__ == "__main__":
    print(prix())
    print(projets_reels()[["project_id", "surface_m2", "num_floors", "annee", "cout_m2_mga"]])

"""Tables d'entraînement 100 % malgaches, une par usage, construites depuis les fichiers `reel_*` et `a_verifier_*`.

Écrit dans ../datasets/ :
- complet/mada_prix.csv, complet/mada_quantites.csv, complet/mada_durees.csv
- ml05_task_duration/mada_heures.csv, ml06_task_materials/mada_materiaux.csv, ml07_task_quantity/mada_quantites.csv
Colonnes communes : `document` (unité d'indépendance), `origine` (devis relu ou a_verifier), `dans_domaine`.
"""

import pandas as pd

from commun import DONNEES
from donnees_reelles import RELEVEES, durees, prix

PARTIELS = {"MG-WCS": "rez-de-chaussée seulement", "MG-AMR": "sans fondations"}


def domaine(d: pd.DataFrame) -> pd.Series:
    """Maisons de 40 à 500 m² et 4 niveaux au plus : ce que l'application propose d'estimer."""
    return d.surface_m2.between(40, 500) & d.num_floors.between(1, 4)


def programme(project_id: str) -> str:
    """Les bâtiments d'un même programme partagent leurs hypothèses de calcul : ils forment un seul document."""
    return "MIONJO" if project_id.startswith("MG-MJ-") else project_id


def lignes_devis() -> pd.DataFrame:
    """Quantités de travaux des devis malgaches, sans les projets générés ni les relevés partiels à écarter."""
    d = pd.concat([pd.read_csv(DONNEES / "ml07_task_quantity" / f"{n}.csv") for n in ("quantites", "reel_quantites")])
    # Les corrections relues dans les devis passent avant l'ancienne extraction.
    corrections = pd.read_csv(DONNEES / "ml07_task_quantity" / "corrections_devis.csv").assign(reel=True)
    d = pd.concat([corrections, d], ignore_index=True)
    d = d[d.reel & (d.work_quantity > 0) & (d.surface_m2 > 0)].copy()
    # « ne pas entraîner » : quantités d'un seul niveau. Le hors périmètre (grands immeubles) reste, signalé.
    d = d[~d.usage_conseille.fillna("").str.startswith("ne pas")]
    d["document"], d["origine"] = d.project_id.map(programme), "devis"
    d["dans_domaine"] = domaine(d)
    d["remarque"] = d.project_id.map(PARTIELS).fillna("")
    return d.drop_duplicates(["project_id", "activity_id"])[
        ["document", "project_id", "activity_id", "work_quantity", "surface_m2", "num_floors", "origine", "dans_domaine", "remarque"]]


def quantites_projet(devis: pd.DataFrame) -> pd.DataFrame:
    """Acier, toiture et carrelage par projet, complétés par deux mémoires de la collecte non relue."""
    d = devis[devis.activity_id.isin(RELEVEES)]
    # Un devis partiel ne donne pas l'acier de tout le bâtiment.
    d = d[~((d.activity_id == "E03-T05") & d.project_id.isin(PARTIELS))].copy()
    q = pd.read_csv(DONNEES / "ml06_task_materials" / "a_verifier_quantites_materiaux.csv")
    r = pd.read_csv(DONNEES / "complet" / "reel_projets.csv").set_index("project_id")
    a = pd.read_csv(DONNEES / "complet" / "a_verifier_projets.csv").set_index("project_id")
    acier = lambda nom: q[(q.project_id == nom) & (q.material == "acier")].quantite.sum()
    total = lambda nom, m: float(q[(q.project_id == nom) & (q.material == m)].quantite.iloc[0])
    ajouts = [
        # Même maison R+1 d'Analamahitsy, 2022, que MG-WEB1, qui en donne la surface.
        ("MG-WEB1", "E03-T05", total("MEM_ANALAMAHITSY_2022", "acier_total"), r.surface_m2["MG-WEB1"], 2, "surface prise dans MG-WEB1"),
        ("MG-WEB1", "E05-T07", total("MEM_ANALAMAHITSY_2022", "carrelage"), r.surface_m2["MG-WEB1"], 2, "surface prise dans MG-WEB1"),
        ("MEM_ANDRONONOBE_VILLA", "E03-T05", acier("MEM_ANDRONONOBE_VILLA"), 2 * a.surface_m2["MEM_ANDRONONOBE_VILLA"], 2, "surface = 2 × emprise"),
    ]
    e = pd.DataFrame(ajouts, columns=["project_id", "activity_id", "work_quantity", "surface_m2", "num_floors", "remarque"])
    e = e.assign(document=e.project_id, origine="a_verifier", dans_domaine=domaine(e))
    d = pd.concat([d, e], ignore_index=True)
    return d.assign(cle=d.activity_id.map(RELEVEES), par_m2=d.work_quantity / d.surface_m2)


def ecrire(d: pd.DataFrame, chemin: str) -> None:
    d.to_csv(DONNEES / chemin, index=False)
    domaine_ = f", {int(d.dans_domaine.sum())} dans le domaine" if "dans_domaine" in d else ""
    print(f"{chemin} : {len(d)} lignes, {d.document.nunique()} documents{domaine_}")


def main() -> None:
    p = prix()
    ecrire(p.assign(dans_domaine=domaine(p), prix_m2_2025=p.reel)[["document", "project_id", "surface_m2", "num_floors", "region", "annee", "taxe", "prix_m2_2025", "origine", "dans_domaine"]], "complet/mada_prix.csv")
    d = durees()
    ecrire(d.assign(dans_domaine=domaine(d), duree_jours=d.reel)[["document", "project_id", "surface_m2", "num_floors", "duree_jours", "nature_duree", "origine", "dans_domaine"]], "complet/mada_durees.csv")
    devis = lignes_devis()
    ecrire(devis, "ml07_task_quantity/mada_quantites.csv")
    ecrire(quantites_projet(devis), "complet/mada_quantites.csv")
    for source, sortie in (("ml05_task_duration/reel_main_oeuvre.csv", "ml05_task_duration/mada_heures.csv"),
                           ("ml06_task_materials/reel_materiaux_par_unite.csv", "ml06_task_materials/mada_materiaux.csv")):
        s = pd.read_csv(DONNEES / source)
        ecrire(s.assign(document=s.project_id, origine="devis"), sortie)


if __name__ == "__main__":
    main()

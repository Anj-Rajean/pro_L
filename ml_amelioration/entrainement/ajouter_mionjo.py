"""Ajoute les bâtiments des dossiers Mionjo et les durées de chantier mesurées aux fichiers `reel_*`.

À relancer sans risque : les lignes de ces projets sont d'abord retirées. Les quantités sont recopiées des
devis quantitatifs (sans prix) ; `calcul` décrit chaque total formé à partir de plusieurs lignes.
"""

import pandas as pd

from commun import DONNEES

URL = "https://mionjo.mg/api/uploads/documents/"
DOCS = {
    "ambovombe": ("Projet Mionjo, dossier d’appel d’offres, cantonnements d’Ambovombe et de Betroka", URL + "240731daocantonnementambovombebetroka.pdf", 2024),
    "dredd": ("Projet Mionjo, dossier d’appel d’offres, trois sites DREDD", URL + "250209dao03sitesdredd.pdf", 2025),
}
UNITES = {"T01": "m3", "T02": "m3", "T03": "m3", "T04": "m2", "T05": "kg", "T06": "m2", "T07": "m2", "T08": "m2", "T09": "m2", "T12": "m2", "T15": "m2"}
# identifiant : document, objet, ville, région, niveaux, emprise, base de la surface, pages, lignes
BATIMENTS = {
    "MG-MJ-AMBV": ("ambovombe", "bureau et logement R+1", "Ambovombe", "Androy", 2, 240.0, "20 × 12 m × 2 niveaux", "55-59", {
        "E02-T01": [64], "E02-T02": [108], "E02-T03": [5.9, 26.5, 20.5], "E02-T05": [2365], "E03-T03": [46.6, 256 * 0.13], "E03-T04": [843, 39],
        "E03-T12": [239.15], "E04-T09": [2300], "E05-T07": [396, 64], "E05-T08": [625.2, 1410, 224, 68]}),
    "MG-MJ-BTK": ("ambovombe", "bureau et logement R+1", "Betroka", "Anosy", 2, 90.0, "9 × 10 m × 2 niveaux", "120-123", {
        "E02-T01": [13], "E02-T02": [36.4], "E02-T03": [2.36, 8.58, 6.31], "E02-T05": [772.17], "E03-T03": [13.38, 96.2 * 0.13], "E03-T04": [385.74, 22.73],
        "E03-T12": [87.27], "E04-T09": [1045.45], "E05-T07": [137.73, 27.18], "E05-T08": [395.11, 283.54, 112.02, 75]}),
    "MG-MJ-BTKG": ("ambovombe", "maison de gardien", "Betroka", "Anosy", 1, 31.5, "6,23 × 5,05 m", "123-125", {
        "E02-T01": [2.58], "E02-T02": [4.28], "E02-T03": [0.56, 2.29, 2.07], "E02-T05": [183.51], "E03-T03": [3.37], "E03-T04": [86.45, 11.24], "E03-T05": [183.51, 320.39],
        "E03-T12": [25.6], "E04-T09": [195.38], "E05-T08": [74.83, 120.55, 43.57, 15]}),
    "MG-MJ-FTD": ("dredd", "bureau et logement R+1", "Fort-Dauphin", "Anosy", 2, 240.0, "20 × 12 m × 2 niveaux", "62-67", {
        "E02-T01": [7.6], "E02-T02": [81.8], "E02-T03": [4.1, 19.2, 39.7, 28.7], "E02-T05": [4494], "E03-T03": [91.15], "E03-T04": [613, 24.6], "E03-T05": [4494, 8613],
        "E03-T06": [147.6, 784], "E04-T09": [2744.1], "E05-T07": [221.6, 151.7, 75.7, 99.9], "E05-T08": [3407.7, 196.4, 89.96]}),
    "MG-MJ-BEL": ("dredd", "bureau et logement R+1", "Beloha", "Androy", 2, 120.0, "12 × 10 m × 2 niveaux", "76-82", {
        "E02-T01": [26.9], "E02-T02": [38.3], "E02-T03": [1.66, 8.27, 15.61, 12.4], "E02-T05": [1834], "E03-T03": [34.65], "E03-T04": [330.2, 29.8], "E03-T05": [1834, 3118.2],
        "E03-T06": [76.8, 316.4], "E03-T12": [91.8], "E04-T09": [1043.1], "E05-T07": [83.85, 50.8, 35.7, 33.3], "E05-T08": [1211.05, 154.2]}),
}
NOTES = {
    "MG-MJ-AMBV": "acier de la superstructure hors dalle (4 892 kg) : l’acier de la dalle pleine est compris dans son prix au m²",
    "MG-MJ-BTK": "acier de la superstructure hors dalle (1 405,17 kg) : l’acier de la dalle pleine est compris dans son prix au m²",
    "MG-MJ-FTD": "toiture-terrasse étanchée de 239,6 m², pas de couverture en tôle",
    "MG-MJ-BEL": "même plan à Morombe et dans le dossier Beloha 2025 : compté une fois",
}
RAPPORT = "https://www.unenfantparlamain.org/files/"
ECAE = "Un Enfant par la Main, rapport final, "
BLOG = "http://maisondiego-suarez.blogspot.com/"
LAGUN = "https://www.grandirailleurs.org/wp-content/uploads/2016/05/Compte-rendu-Projet-LagunIsa-Madagascar-18-04.pdf"
# identifiant, objet, type, ville, région, niveaux, surface, base, jours, remarque, source, adresse, année, usage
CHANTIERS = [
    ("MG-DIEGO", "maison individuelle R+1", "maison_individuelle", "Antsiranana", "Diana", 2, 229.0, "RDC 137 m² garage compris + étage 92 m², calculés sur les plans cotés du blog", 116,
     "du 14/04/2012 au 08/08/2012, clôture et cabane de chantier comprises", "Blog « construction maison diego-suarez »", BLOG, 2012, "entraînement possible"),
    ("MG-UEPM-ANDRA", "salle de classe, CEG Andranovelona", "ecole", "Fihaonana", "Analamanga", 1, 56.0, "surface de la salle", 88,
     "du 4 juin à fin août 2021 : fin prise au 31 août", ECAE + "CEG Andranovelona", RAPPORT + "2020/02/Rapport-final-SDC-CEG-Madagascar-V2.pdf", 2021, "entraînement possible"),
    ("MG-UEPM-ANTAN", "salle de classe, CEG Antanetibe", "ecole", "Antanetibe Mahazaza", "Analamanga", 1, 50.0, "surface de la salle", 85,
     "de fin août au 21 novembre 2022 : début pris au 28 août", ECAE + "CEG Antanetibe", RAPPORT + "2023/01/Rapport-final-SDC-CEG-Antanetibe_compressed-1.pdf", 2022, "entraînement possible"),
    ("MG-UEPM-MORAF", "groupe scolaire de 10 salles et sanitaires", "ecole", "Morafeno", "Sofia", 1, 560.0, "10 salles de 56 m², sanitaires et terrain de sport non comptés", 165,
     "du 22 mai au 3 novembre 2024, plusieurs bâtiments menés ensemble", ECAE + "groupe scolaire 2024", RAPPORT + "2025/03/Rapport-final-Groupe-scolaire-2024_compressed.pdf", 2024, "hors périmètre actuel (plusieurs bâtiments)"),
    ("MG-LAGUN", "extension de 4 salles de classe", "ecole", "Ivory-Sabotsy", "Vakinankaratra", 1, 300.0, "surface annoncée", 35,
     "cinq semaines en mars 2014, chantier de bénévoles", "Projet Lagun’ISA, compte rendu", LAGUN, 2014, "ne pas entraîner : effectif de bénévoles"),
]
# Étapes datées : début, fin, étape, remarque
ETAPES = [
    ("MG-DIEGO", "E02", "fondations et dalle du rez-de-chaussée", 28, "du 14/04 au 12/05/2012, installation comprise"),
    ("MG-DIEGO", "E03", "murs, dalle d’étage, charpente et toiture", 59, "du 12/05 au 10/07/2012, enduits commencés le 15/06"),
    ("MG-DIEGO", "E04+E05", "second œuvre et finitions après mise hors d’eau", 29, "du 10/07 au 08/08/2012, en partie menés avant"),
    ("MG-LAGUN", "E03", "murs, charpente et tôles", 22, "du 03/03 au 25/03/2014, bénévoles"),
]


def completer(chemin: str, lignes: list[dict], ids: set[str]) -> None:
    d = pd.read_csv(DONNEES / chemin)
    d = d[~d.project_id.isin(ids)]
    nouvelles = pd.DataFrame(lignes)
    d = pd.concat([d, nouvelles[[c for c in d.columns if c in nouvelles]]], ignore_index=True)
    d.to_csv(DONNEES / chemin, index=False)
    print(f"{chemin} : {len(lignes)} lignes ajoutées, {len(d)} au total")


def main() -> None:
    quantites, projets, etapes = [], [], []
    for pid, (doc, objet, ville, region, niveaux, emprise, base, pages, lignes) in BATIMENTS.items():
        source, url, annee = DOCS[doc]
        surface = emprise * niveaux
        commun = {"project_id": pid, "source": source, "url": url, "page": pages, "annee": annee}
        for activite, valeurs in lignes.items():
            total = round(sum(valeurs), 2)
            detail = " + ".join(f"{v:g}" for v in valeurs)
            note = " ; dalle pleine de 13 cm convertie en m³" if activite == "E03-T03" and pid in ("MG-MJ-AMBV", "MG-MJ-BTK") else ""
            quantites.append({**commun, "activity_id": activite, "work_quantity": total, "unite": UNITES[activite[-3:]], "surface_m2": surface, "num_floors": niveaux,
                              "quantite_par_m2": round(total / surface, 4), "nb_lignes": len(valeurs), "reel": True,
                              "usage_conseille": "entrainement possible", "verification": f"recopié du PDF : {detail}{note}"})
        projets.append({**commun, "projet": f"{objet}, {ville}", "building_type": "bureau_logement", "city": ville, "region": region, "num_floors": niveaux, "surface_m2": surface,
                        "base_surface": base, "emprise_sol_m2": emprise, "usage_conseille": "quantités utilisables, aucun prix", "remarque": NOTES.get(pid, ""), "verification": "recopié du PDF"})
    for pid, objet, genre, ville, region, niveaux, surface, base, jours, remarque, source, url, annee, usage in CHANTIERS:
        commun = {"project_id": pid, "building_type": genre, "source": source, "url": url, "annee": annee, "verification": "dates recopiées de la source"}
        projets.append({**commun, "projet": f"{objet}, {ville}", "city": ville, "region": region, "num_floors": niveaux, "surface_m2": surface, "base_surface": base,
                        "duree_mois": round(jours / 30, 3), "nature_duree": "mesurée", "usage_conseille": usage, "remarque": remarque})
        etapes.append({**commun, "niveau": "projet", "objet": objet, "duree_jours": jours, "nature_duree": "mesurée sur chantier", "mesuree": "oui", "quantite": surface, "unite": "m2", "remarque": remarque})
    par_id = {c[0]: c for c in CHANTIERS}
    for pid, etape, objet, jours, remarque in ETAPES:
        c = par_id[pid]
        etapes.append({"project_id": pid, "niveau": "etape", "objet": f"{etape} : {objet}", "building_type": c[2], "duree_jours": jours, "nature_duree": "mesurée sur chantier",
                       "mesuree": "oui", "quantite": c[6], "unite": "m2", "remarque": remarque, "source": c[10], "url": c[11], "annee": c[12], "verification": "dates recopiées de la source"})
    completer("ml07_task_quantity/reel_quantites.csv", quantites, set(BATIMENTS))
    completer("complet/reel_projets.csv", projets, set(BATIMENTS) | set(par_id))
    completer("ml04_stage_duration/reel_durees.csv", etapes, set(par_id))


if __name__ == "__main__":
    main()

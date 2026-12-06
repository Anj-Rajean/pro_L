"""Point d'entrée : `python src/build_datasets.py --mldata ../MLdata --out data/processed --inr-mga … --rate-source … --rate-date …`."""

from __future__ import annotations

import argparse
from dataclasses import asdict
from pathlib import Path

import pandas as pd

from features.catalog import STAGES, TASK_CATALOG, map_items, unmapped_items
from features.datasets import MODEL_FOLDERS, VARIABLES, build_model_tables
from features.derive import SEQUENCE, derive_stages, derive_tasks, task_materials
from features.reference import CONSUMPTION, EXCHANGE, MATERIALS, RATES, plaster_comparison
from output.writers import WARNING, write_csv, write_model_folder, write_workbook
from preprocessing.corrections import (
    MAX_LEVELS,
    ROOF_OVERHANG,
    SQFT_TO_M2,
    SQM_PER_SQFT_ERROR,
    Correction,
    correct,
)
from preprocessing.sources import load_boq, load_plaster_rates

SHEETS = [
    "Lisez-moi",
    "Définition des variables",
    "Paramètres",
    "Sources",
    "Corrections",
    "Catalogue des tâches",
    "Rendements",
    "Matériaux",
    "Consommations",
    "Articles non rattachés",
    "Projets",
    "Étapes",
    "Tâches",
    *MODEL_FOLDERS,
]

SOURCES = pd.DataFrame(
    [
        ("archive(3) : boq_projects.csv, boq_line_items.csv (Inde)", "Retenue : 60 maisons de 1 à 5 niveaux", "Seule source décrivant des maisons, avec des quantités par poste ; vraisemblablement synthétique (calculs exacts au centime, équipements d'immeuble dans des maisons)"),
        ("Fully integrated construction planning (Israël)", "Retenue : format de référence, décalage FS+3, comparaison des rendements d'enduit", "Seule source de rendements observés ; ne couvre que l'enduit de façade"),
        ("APSR 2021, Arunachal Pradesh PWD (web)", "Retenue : main-d'œuvre et matériaux par unité", "Barème officiel indien, même origine que les métrés"),
        ("CPWD DAR (E&M) 2016 (web)", "Retenue : main-d'œuvre d'un point électrique", "Lu via l'index de recherche, le PDF officiel répond 404 : à confirmer"),
        ("IS 10262:2019, tableau 4 (web)", "Retenue : eau de gâchage du béton", "Lu dans des sources secondaires : à confirmer dans la norme"),
        ("BFM et RBI/FBIL (web)", "Retenue : taux INR→MGA croisé par l'USD", "La BFM ne publie pas la roupie"),
        ("Construction Schedule data set (PDF, tours)", "Écartée", "Hors domaine : immeubles de 11 à 19 étages"),
        ("Bills of Materials IBC 2021", "Écartée", "Hors domaine : immeubles de 8 à 18 étages"),
        ("ConstructionData.csv, sampleProject.csv", "Écartées", "Hors domaine : marchés routiers"),
        ("construction_estimates.csv", "Écartée", "Aucune caractéristique du bâtiment"),
        ("construction_spending.csv", "Écartée", "Agrégat national mensuel (États-Unis)"),
        ("RASMI (s41597-024-03190-7.pdf)", "Référence de plausibilité", "Seul l'article est présent, pas ses données"),
        ("DBMS.accdb, fichiers .dyn", "Non lus", "Pas d'outil Access ; scripts Dynamo, pas des données"),
    ],
    columns=["source", "décision", "motif"],
)

NOTES = {
    "ML01": ["Projets sans ligne chiffrée exclus (coût inconnu, jamais 0).", "Coûts indiens convertis au taux du jour : la conversion ne corrige pas les écarts de prix entre l'Inde et Madagascar.", "Indice des prix et caractéristiques du terrain absents des sources."],
    "ML02": ["Cible non apprenable : dans la source, la durée n'a aucun lien avec la surface (corrélation 0,04) ni les niveaux (0,12).", "Un projet sans durée est exclu (C06)."],
    "ML03": ["Quantités dérivées : métrés × consommations APSR 2021.", "Cible vide (et non 0) quand aucune ligne du métré ne produit ce matériau : par exemple une maison sans poste de toiture. Exclure ces lignes pour cette cible.", "Pas de surface de toiture en entrée : la couverture en est le produit exact (fuite de cible).", "Volumes de béton de la source élevés (~0,75 m³/m², usuel 0,25–0,40) : ciment et gravier gonflés, non corrigés faute de norme sourcée.", "Eau des mortiers non comptée (APSR ne la donne pas) ; seule l'eau du béton l'est."],
    "ML04": ["Durée d'étape = enveloppe CPM des tâches : dépend de l'hypothèse de taille d'équipe (provenance synthetique).", "Gros œuvre (E03) très long : coffrage dérivé des volumes de dalles de la source, eux-mêmes élevés.", "E01 (étude) et E06 (réception) n'ont aucune tâche dans les sources : absentes."],
    "ML05": ["Cible : labour_hours, sourcée (APSR 2021, DAR E&M 2016). duration_hours et la taille d'équipe (hypothèse) sont dans la feuille Tâches, hors des fichiers d'entraînement : duration_hours = labour_hours ÷ équipe.", "La cible est une consultation du barème APSR par type de tâche : un modèle peut l'apprendre exactement, ses métriques ne mesurent rien de réel.", "Productivités indiennes en main-d'œuvre manuelle.", "Coffrage (T06) dérivé du volume de dalles : gonflé comme ce volume."],
    "ML06": ["Quantités dérivées : quantité de travaux × consommation APSR 2021, pertes incluses dans les coefficients.", "Seules les tâches ayant au moins un matériau du §21 figurent."],
}


def _corrections_table(corrections: list[Correction]) -> pd.DataFrame:
    return pd.DataFrame([asdict(c) for c in corrections]).rename(
        columns={"code": "code", "rule": "règle", "motive": "motif", "rows": "lignes", "before": "avant", "after": "après"}
    )


def _parameters(args: argparse.Namespace) -> pd.DataFrame:
    rows = [
        ("INR_MGA utilisé", args.inr_mga, args.rate_date, args.rate_source),
        ("SQFT_TO_M2", SQFT_TO_M2, "", "définition du pied carré"),
        ("SQM_PER_SQFT_ERROR (C01)", SQM_PER_SQFT_ERROR, "", "1 m² = 10,7639 sqft"),
        ("MAX_LEVELS (C03)", MAX_LEVELS, "", "domaine de l'application"),
        ("ROOF_OVERHANG (C07)", ROOF_OVERHANG, "", "hypothèse de débord de toiture"),
        ("HOURS_PER_DAY", 8, "", "journée de travail"),
        ("SPLIT", "70 / 15 / 15 par projet, graine 2026", "", "cahier des charges §28"),
    ]
    params = pd.DataFrame(rows, columns=["paramètre", "valeur", "date", "source"])
    exchange = EXCHANGE.assign(source=EXCHANGE.reference + " — " + EXCHANGE.source)[["parametre", "valeur", "date", "source"]]
    exchange = exchange.rename(columns={"parametre": "paramètre"})
    return pd.concat([params, exchange], ignore_index=True)


def _readme_sheet(args: argparse.Namespace) -> pd.DataFrame:
    return pd.DataFrame(
        {
            "IOLTY — données d'entraînement ML01–ML06": [
                WARNING,
                "Généré par ml/src/build_datasets.py à partir de MLdata/ (non versionné).",
                f"Taux INR→MGA : {args.inr_mga} ({args.rate_source}, {args.rate_date}).",
                "Colonne provenance : public (repris tel quel), corrige (journal Corrections), derive (calcul par règle technique sourcée), "
                "synthetique (hypothèse), source_publique / source_publique_secondaire (valeur de référence trouvée sur le web).",
                "Une feuille par modèle ; les mêmes données, découpées, sont dans data/processed/<modèle>/.",
                "Régénération : make ml-data",
            ]
        }
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mldata", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--inr-mga", type=float, required=True)
    parser.add_argument("--rate-source", required=True)
    parser.add_argument("--rate-date", required=True)
    args = parser.parse_args(argv)

    projects, items = load_boq(args.mldata)
    projects, items, corrections = correct(projects, items)
    mapped = map_items(items[items.residential])
    tasks = derive_tasks(mapped, projects)
    stages = derive_stages(tasks)
    mats = task_materials(tasks)
    tables = build_model_tables(projects, tasks, stages, mats, args.inr_mga)

    rates = pd.concat([RATES, pd.DataFrame([plaster_comparison(load_plaster_rates(args.mldata))])], ignore_index=True)
    catalog = pd.DataFrame(
        [{"code": c.code, "désignation": c.name, "unité": c.unit, "requises": ", ".join(c.required), "facultatives": ", ".join(c.optional),
          "modèles": ", ".join(c.models), "prédiction possible": "oui" if c.code in set(tasks.task_code) else "non (aucune donnée)"} for c in TASK_CATALOG.values()]
    )
    sequence = {aid: ";".join(f"{p}{'' if lag == 0 else f' (FS+{lag})'}" for p, lag in preds) for aid, preds in SEQUENCE}
    stages_out = stages.assign(stage_name=stages.stage_code.map(STAGES))
    tasks_out = tasks.assign(task_name=tasks.task_code.map({k: v.name for k, v in TASK_CATALOG.items()}), sequence_type=tasks.activity_id.map(sequence))

    sheets = {
        "Lisez-moi": _readme_sheet(args),
        "Définition des variables": VARIABLES,
        "Paramètres": _parameters(args),
        "Sources": SOURCES,
        "Corrections": _corrections_table(corrections),
        "Catalogue des tâches": catalog,
        "Rendements": rates,
        "Matériaux": MATERIALS,
        "Consommations": CONSUMPTION,
        "Articles non rattachés": unmapped_items(mapped),
        "Projets": projects,
        "Étapes": stages_out,
        "Tâches": tasks_out,
        **tables,
    }
    out = args.out
    write_workbook(out / "IOLTY_ML_datasets.xlsx", sheets)
    write_csv(projects, out / "construction_projects.csv")
    write_csv(stages_out, out / "construction_stages.csv")
    write_csv(tasks_out, out / "construction_tasks.csv")
    for model, name in MODEL_FOLDERS.items():
        write_model_folder(name, model, tables[model], VARIABLES, corrections, NOTES[model], out)
    print(f"{len(projects)} projets, {len(tasks)} tâches ; sorties dans {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

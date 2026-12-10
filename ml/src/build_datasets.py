"""Point d'entrée : `python src/build_datasets.py --mldata ../MLdata --out data/processed --inr-mga … --rate-source … --rate-date …`."""

from __future__ import annotations

import argparse
from dataclasses import asdict
from pathlib import Path

import pandas as pd

from features.catalog import STAGES, TASK_CATALOG, map_items, unmapped_items
from features.datasets import MODEL_FOLDERS, VARIABLES, assign_split, build_model_tables, cap_rows, drop_redundant_synthetic
from features.external import external_synthetic, external_synthetic_ml01, online_theses_ml02
from features.ml01_columns import derive_features, extend_ml01, extend_ml02, extend_ml03
from features.mada import CPI_INFLATION, MADA_EXCLUSIONS, MADA_ITEMS, MADA_PROJECTS, WORLD_BANK_CPI, mada_items, mada_projects
from features.synthetic import HYPOTHESES, attach_durations, calibrate_crew_scale, crew_scales, donor_pool, generate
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
    "Mémoires malgaches",
    "DQE malgaches",
    "Lignes écartées",
    "Hypothèses synthétiques",
    "Inflation Madagascar",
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
        ("Mémoires de fin d'études malgaches (ESPA ; mcours.net et bibliothèque de l'Université d'Antananarivo)", "Retenus : 11 projets réels de 10 mémoires (coût TTC en Ariary, surface, niveaux) dont 7 avec DQE détaillé et 2 avec une durée ; MG-WEB1 et MG-WEB2 repris d'une fiche fournie par l'utilisateur, sans relecture des PDF", "Seules données malgaches réelles trouvées ; feuilles Mémoires malgaches et DQE malgaches"),
        ("Banque mondiale, inflation Madagascar (FP.CPI.TOTL.ZG)", "Retenue : indexation des prix des mémoires (2006–2023) à l'année du projet", WORLD_BANK_CPI),
        ("Newsmada, « Faire construire une maison économique : à partir de 800 000 Ar le m² » (https://newsmada.com/?p=54545)", "Contrôle de vraisemblance du coût au m² synthétique", "Article de presse, non daté avec précision : non utilisé dans les calculs"),
        ("Données synthétiques", "Complètent chaque modèle jusqu'au nombre de lignes demandé", "Marquées donnee_synthetique = vrai et provenance = synthetique ; méthode : feuille Hypothèses synthétiques"),
        ("Mémoires étrangers téléchargés (OpenAlex, Équateur, Pérou, Brésil…)", "Non exploités", "Lecture et extraction manuelles non faites ; MLdata/memoires/"),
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
    "ML01": ["Lignes réelles : maisons indiennes corrigées et 11 projets de mémoires malgaches (coût TTC en Ariary de l'année du mémoire, 2006–2023). Le reste est synthétique (donnee_synthetique = vrai) : coût = quantités × prix des DQE malgaches indexés par l'inflation, niveau calé sur le coût au m² médian des mémoires.", "Évaluer un modèle sur les lignes réelles seulement : les métriques sur données synthétiques mesurent la reproduction du générateur.", "Projets sans ligne chiffrée exclus (coût inconnu, jamais 0).", "Coûts indiens convertis au taux du jour : la conversion ne corrige pas les écarts de prix entre l'Inde et Madagascar.", "Indice des prix et caractéristiques du terrain absents des sources.", "En plus des 5 000 lignes : lignes synthétiques externes fournies par l'utilisateur (MLdata/dataset_complet.csv, provenance synthetique_externe:…), simulations calées sur une page commerciale (polymur.mg), générateur non documenté ; à exclure pour comparer au générateur IOLTY."],
    "ML02": ["Deux durées malgaches réelles : Ankerana (planning de 27 semaines) et l'immeuble R+3 d'Ivandry (délai estimé à 15 mois par le mémoire). Les durées synthétiques sont le chemin critique des tâches, avec des équipes calibrées sur Ankerana et proportionnelles à la racine de la surface : hypothèse, à remplacer par des plannings réels.", "Durées indiennes : cible non apprenable (cible_apprenable = faux) : dans la source, la durée n'a aucun lien avec la surface (corrélation 0,04) ni les niveaux (0,12).", "Un projet sans durée est exclu (C06)."],
    "ML03": ["Quantités dérivées : métrés (indiens, malgaches ou synthétiques) × consommations APSR 2021.", "Lignes synthétiques : ratios par m² d'un projet réel donneur (mémoire malgache dans 50 % des cas) × bruit de 15 %.", "Cible vide (et non 0) quand aucune ligne du métré ne produit ce matériau : par exemple une maison sans poste de toiture. Exclure ces lignes pour cette cible.", "Pas de surface de toiture en entrée : la couverture en est le produit exact (fuite de cible).", "Volumes de béton de la source élevés (~0,75 m³/m², usuel 0,25–0,40) : ciment et gravier gonflés, non corrigés faute de norme sourcée.", "Eau des mortiers non comptée (APSR ne la donne pas) ; seule l'eau du béton l'est."],
    "ML04": ["Toutes les durées d'étape dépendent de l'hypothèse d'équipe (calibrée sur Ankerana) : provenance synthetique même pour les projets réels.", "Durée d'étape = enveloppe CPM des tâches : dépend de l'hypothèse de taille d'équipe (provenance synthetique).", "Gros œuvre (E03) très long : coffrage dérivé des volumes de dalles de la source, eux-mêmes élevés.", "E01 (étude) et E06 (réception) n'ont aucune tâche dans les sources : absentes."],
    "ML05": ["Lignes mada_these : quantités lues dans les DQE malgaches ; heures de main-d'œuvre du barème APSR (pas de rendement malgache extrait).", "Cible : labour_hours, sourcée (APSR 2021, DAR E&M 2016). duration_hours et la taille d'équipe (hypothèse) sont dans la feuille Tâches, hors des fichiers d'entraînement : duration_hours = labour_hours ÷ équipe.", "La cible est une consultation du barème APSR par type de tâche : un modèle peut l'apprendre exactement, ses métriques ne mesurent rien de réel.", "Productivités indiennes en main-d'œuvre manuelle.", "Coffrage (T06) dérivé du volume de dalles : gonflé comme ce volume."],
    "ML06": ["Lignes synthétiques marquées donnee_synthetique = vrai ; évaluer sur les lignes réelles.", "Quantités dérivées : quantité de travaux × consommation APSR 2021, pertes incluses dans les coefficients.", "Seules les tâches ayant au moins un matériau du §21 figurent."],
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
                f"{args.rows} lignes par modèle : toutes les lignes réelles (Inde corrigée, mémoires malgaches), complétées par des lignes synthétiques marquées donnee_synthetique = vrai et provenance = synthetique.",
                "Les lignes synthétiques ne sont pas des observations : feuille Hypothèses synthétiques. Évaluer un modèle sur les lignes réelles.",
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
    parser.add_argument("--rows", type=int, default=5000, help="lignes par modèle (réelles + synthétiques)")
    parser.add_argument("--seed", type=int, default=2026)
    args = parser.parse_args(argv)

    india, items, corrections = correct(*load_boq(args.mldata))
    real = pd.concat([india.assign(country="Inde", donnee_synthetique=False, duration_learnable=False), mada_projects()], ignore_index=True)
    real_items = pd.concat([items[items.residential], mada_items()], ignore_index=True)
    crew_scale = calibrate_crew_scale(map_items(mada_items()), mada_projects())
    syn_projects, syn_items = generate(args.rows, donor_pool(india, items), seed=args.seed)
    projects = pd.concat([real, syn_projects], ignore_index=True)
    mapped = map_items(pd.concat([real_items, syn_items], ignore_index=True))
    tasks = derive_tasks(mapped, projects, crew_scale=crew_scales(projects, crew_scale))
    projects = attach_durations(projects, tasks, seed=args.seed)
    stages = derive_stages(tasks)
    mats = task_materials(tasks)
    tables, redundant = drop_redundant_synthetic(build_model_tables(projects, tasks, stages, mats, args.inr_mga))
    tables = cap_rows(tables, args.rows)
    short = {k: len(v) for k, v in tables.items() if len(v) < args.rows}
    if short:
        raise SystemExit(f"Lignes insuffisantes : {short}")
    # ML01 : lignes synthétiques externes fournies par l'utilisateur, ajoutées en plus (marquées synthétiques).
    external = external_synthetic_ml01(args.mldata)
    if not external.empty:
        clash = set(external.project_id) & set(tables["ML01"].project_id)
        if clash:
            raise SystemExit(f"Identifiants externes déjà utilisés : {sorted(clash)[:5]}")
        merged, extra = drop_redundant_synthetic({"ML01": pd.concat([tables["ML01"], external[tables["ML01"].columns]], ignore_index=True)})
        tables["ML01"] = merged["ML01"]
        redundant["ML01"] += extra["ML01"]
    # ML01 : colonnes étendues (format de MLdata/dataset_complet.csv), remplies seulement si documentées.
    derived = derive_features(mapped)
    tables["ML01"] = extend_ml01(tables["ML01"], external, derived)
    # ML02 : simulations externes (synthétiques) et durées de mémoires en ligne fournies par l'utilisateur.
    external2 = external_synthetic(args.mldata, "ML02")
    if not external2.empty:
        clash = set(external2.project_id) & set(tables["ML02"].project_id)
        if clash:
            raise SystemExit(f"Identifiants externes ML02 déjà utilisés : {sorted(clash)[:5]}")
        merged, extra = drop_redundant_synthetic({"ML02": pd.concat([tables["ML02"], external2[tables["ML02"].columns]], ignore_index=True)})
        tables["ML02"] = merged["ML02"]
        redundant["ML02"] += extra["ML02"]
    online = online_theses_ml02(args.mldata)
    known = pd.concat([external2, online], ignore_index=True)
    ml02_review = extend_ml02(online[online.split == "a_verifier"], known) if not online.empty else pd.DataFrame()
    usable = online[online.split != "a_verifier"]
    if not usable.empty:
        usable = usable.assign(split=usable.project_id.map(assign_split(usable.project_id)))
        tables["ML02"] = pd.concat([tables["ML02"], usable[tables["ML02"].columns]], ignore_index=True)
    tables["ML02"] = extend_ml02(tables["ML02"], known, derived)
    # ML03 : simulations externes (synthétiques) fournies par l'utilisateur ; colonnes de leur format.
    external3 = external_synthetic(args.mldata, "ML03")
    if not external3.empty:
        clash = set(external3.project_id) & set(tables["ML03"].project_id)
        if clash:
            raise SystemExit(f"Identifiants externes ML03 déjà utilisés : {sorted(clash)[:5]}")
        merged, extra = drop_redundant_synthetic({"ML03": pd.concat([tables["ML03"], external3[tables["ML03"].columns]], ignore_index=True)})
        tables["ML03"] = merged["ML03"]
        redundant["ML03"] += extra["ML03"]
    tables["ML03"] = extend_ml03(tables["ML03"], external3, derived)
    kept = set().union(*(set(t.project_id) for t in tables.values()))
    used_tasks = set(tables["ML05"].id) | set(tables["ML06"].id)
    used_stages = set(tables["ML04"].id)

    rates = pd.concat([RATES, pd.DataFrame([plaster_comparison(load_plaster_rates(args.mldata))])], ignore_index=True)
    catalog = pd.DataFrame(
        [{"code": c.code, "désignation": c.name, "unité": c.unit, "requises": ", ".join(c.required), "facultatives": ", ".join(c.optional),
          "modèles": ", ".join(c.models), "prédiction possible": "oui" if c.code in set(tasks.task_code) else "non (aucune donnée)"} for c in TASK_CATALOG.values()]
    )
    sequence = {aid: ";".join(f"{p}{'' if lag == 0 else f' (FS+{lag})'}" for p, lag in preds) for aid, preds in SEQUENCE}
    synthetic = dict(zip(projects.project_id, projects.donnee_synthetique.astype(bool), strict=True))
    projects = projects[projects.project_id.isin(kept)]
    stages = stages[(stages.project_id + "-" + stages.stage_code).isin(used_stages)]
    tasks = tasks[(tasks.project_id + "-" + tasks.activity_id).isin(used_tasks)]
    stages_out = stages.assign(stage_name=stages.stage_code.map(STAGES), donnee_synthetique=stages.project_id.map(synthetic))
    tasks_out = tasks.assign(donnee_synthetique=tasks.project_id.map(synthetic), task_name=tasks.task_code.map({k: v.name for k, v in TASK_CATALOG.items()}), sequence_type=tasks.activity_id.map(sequence))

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
        "Articles non rattachés": unmapped_items(mapped[~mapped.project_id.str.startswith("SY-")]),
        "Mémoires malgaches": MADA_PROJECTS,
        "DQE malgaches": MADA_ITEMS,
        "Lignes écartées": MADA_EXCLUSIONS,
        "Hypothèses synthétiques": pd.concat([HYPOTHESES, pd.DataFrame([("Facteur d'équipe calibré (Ankerana, 800 m²)", crew_scale, "Chemin critique d'Ankerana = 27 semaines")], columns=HYPOTHESES.columns)], ignore_index=True),
        "Inflation Madagascar": pd.DataFrame({"année": list(CPI_INFLATION), "inflation_pct": list(CPI_INFLATION.values()), "source": WORLD_BANK_CPI}),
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
    if not ml02_review.empty:
        # Durées réelles sans surface : hors entraînement et test, à compléter.
        write_csv(ml02_review, out / MODEL_FOLDERS["ML02"] / "a_verifier.csv")
    counts = ", ".join(f"{k} {len(v)} ({int((~v.donnee_synthetique).sum())} réelles)" for k, v in tables.items())
    print(f"Facteur d'équipe {crew_scale} ; {counts} ; synthétiques redondantes retirées : {redundant} ; sorties dans {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

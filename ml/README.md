# IOLTY — données d'entraînement ML01–ML06

Ce dossier prépare les données d'entraînement des six modèles du cahier des charges (Partie II, §18–§27). Il couvre les phases IA01 à IA05 : recherche, compatibilité, constitution, analyse et prétraitement. **Aucun modèle n'est entraîné ici.**

> Les données ne sont **ni malgaches ni réelles**. Ce sont des métrés indiens, vraisemblablement synthétiques, corrigés puis complétés par des coefficients publics. Un modèle entraîné sur ces données ne doit pas être déployé comme opérationnel (§35).

## Régénérer

```bash
make ml-install   # une fois : environnement Python isolé (pandas, openpyxl, pytest)
make ml-test      # tests
make ml-data      # lit ../MLdata/ (non versionné) et écrit data/processed/
```

Le taux INR→MGA est un paramètre de `make ml-data`. Valeurs par défaut :
- 49,5153 Ar par roupie, soit 4 607,06 Ar/USD (BFM, 02/12/2026) divisé par 93,0431 INR/USD (RBI/FBIL, 04/12/2026) ;
- pour une autre date : `make ml-data INR_MGA=… RATE_SOURCE="…" RATE_DATE=…`.

## Résultats (`data/processed/`)

Ces fichiers ne sont pas versionnés : la règle `data/` du `.gitignore` les exclut, et les licences des sources n'ont pas été vérifiées. `make ml-data` les régénère à l'identique, à l'octet près.

| Fichier ou dossier | Contenu |
|---|---|
| `IOLTY_ML_datasets.xlsx` | Classeur complet, sur le modèle de *Fully integrated construction planning* (voir les feuilles ci-dessous) |
| `construction_projects.csv`, `construction_stages.csv`, `construction_tasks.csv` | Les trois jeux du §27 |
| `ml01_budget/` … `ml06_task_materials/` | Pour chaque modèle : `train.csv`, `validation.csv`, `test.csv`, un `.xlsx` et un `README.md` (variables, provenance, corrections, limites) |

Feuilles du classeur :
- **Documentation** : Lisez-moi, Définition des variables, Paramètres, Sources, Corrections.
- **Référentiels** : Catalogue des tâches, Rendements, Matériaux, Consommations, Articles non rattachés.
- **Données** : Projets, Étapes, Tâches, puis une feuille par modèle, ML01 à ML06.

Le découpage 70 / 15 / 15 est fait **par projet** (graine 2026) : un projet est dans le même ensemble pour tous les modèles.

## Provenance de chaque ligne

| Valeur | Sens |
|---|---|
| `public` | Repris tel quel de la source |
| `corrige` | Modifié par une correction du journal (C01–C07, chacune motivée) |
| `derive` | Calculé par une règle technique à partir de coefficients sourcés |
| `synthetique` | Dépend d'une hypothèse (taille d'équipe, débord de toiture) |
| `source_publique` | Coefficient lu dans un document public (référence et URL dans la feuille) |
| `source_publique_secondaire` | Coefficient lu dans une source secondaire : à confirmer |

## Sources des coefficients

- **APSR 2021**, Arunachal Pradesh PWD, *Analytical Rates for Building Works* : main-d'œuvre et matériaux par unité. Le code de l'article (E0027, E0904…) figure dans chaque ligne.
- **CPWD DAR (E&M) 2016** : main-d'œuvre d'un point électrique. Lu via l'index de recherche, car le PDF officiel répond 404.
- **IS 10262:2019**, tableau 4 : eau de gâchage du béton. Lu dans des sources secondaires.
- **BFM** et **RBI/FBIL** : taux de change.
- **Classeur israélien** (`MLdata/`) : décalage `FS+3` avant carrelage et ligne de comparaison des rendements d'enduit.

## Limites connues

- **Durée des projets (ML02)** : non apprenable, car elle n'a aucun lien avec la surface dans la source.
- **Volumes de béton de la source** (~0,75 m³/m²) : élevés, non corrigés faute de norme sourcée. Le ciment et le coffrage en sont gonflés.
- **Taille des équipes** : c'est une hypothèse. `labour_hours` est sourcée, mais `duration_hours`, le CPM et ML04 dépendent de cette hypothèse.
- **Données absentes des sources**, jamais inventées : nature du sol, pente, fondation, structure, nombre de pièces, accessibilité…

## Structure

```text
ml/
├── src/preprocessing/   sources.py (lecture des .zip), corrections.py (C01–C07)
├── src/features/        catalog.py (T01–T12), reference.py (coefficients sourcés), derive.py, datasets.py
├── src/planning_cpm.py  chemin critique
├── src/output/          écriture du classeur, des CSV et des README
├── src/build_datasets.py
└── tests/
```

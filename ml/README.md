# IOLTY — données d'entraînement ML01–ML06

Ce dossier prépare les données d'entraînement des six modèles du cahier des charges (Partie II, §18–§27). Il couvre les phases IA01 à IA05 : recherche, compatibilité, constitution, analyse et prétraitement. `src/evaluate_models.py` compare aussi les algorithmes candidats sur les jeux de test ML01 et ML02. **Seuls ML05 à ML07 sont enregistrés ici, par `make ml-train`.**

> Chaque modèle a **5 000 lignes**. Toutes les lignes réelles sont gardées : métrés indiens corrigés (vraisemblablement synthétiques à la source) et 11 projets lus dans 10 mémoires malgaches. Le reste est **synthétique**, marqué `donnee_synthetique = vrai` et `provenance = synthetique`. ML01 reçoit en plus les lignes synthétiques externes de `MLdata/dataset_complet.csv` (`provenance = synthetique_externe:…`). Un modèle entraîné sur ces données ne doit pas être déployé comme opérationnel (§35), et il doit être évalué sur les lignes réelles.

## Régénérer

```bash
make ml-install   # une fois : environnement Python isolé (pandas, openpyxl, pytest)
make ml-test      # tests
make ml-data      # lit ../MLdata/ (non versionné) et écrit data/processed/
cd ml && .venv/bin/python src/evaluate_models.py   # erreurs sur les lignes réelles et synthétiques
```

### Modèles de tâche (ML05 à ML07)

`make ml-train` réentraîne ML05, ML06 et ML07 dans `models/ml_complet/`, à partir de `data/processed/` et de `src/features/task_extension.py`. Ce sont les seuls modèles que ce dossier enregistre.

- **T13 à T19** (charpente, menuiserie, faux plafond, équipements sanitaires, caniveaux, clôture, moellons) : heures et matériaux de l'analyse de prix [APSR Building 2021](https://arunachalpwd.org/pdf/23022022/apsr_building-2021_analytical_rate.pdf). Chaque tarif porte sa référence et sa provenance. Les lignes d'entraînement sont tirées de ce barème : elles sont synthétiques.
- **ML07** : quantité d'une tâche par m² bâti, moyenne logarithmique des devis malgaches ramenée vers les projets générés. Sur 7 projets réels, écartés un par un, l'écart médian est de 55 %. Le métré réel tombe dans la fourchette affichée dans 74 % des cas. Une forêt aléatoire faisait moins bien.
- **Non couverts, faute de source fiable** : câbles et gaines par point électrique, raccords, fosse septique, implantation, risque de retard et durée restante.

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

## Données malgaches réelles

| Projet | Mémoire | Données reprises |
|---|---|---|
| MG-AMB | R+1 avec sous-sol, Ambositra, 2010 ([PDF](https://www.mcours.net/fra8/fra8hamrp2525.pdf)) | Coût TTC, surface, 11 lignes de DQE |
| MG-ANK | Maison R+2, Ankadikely Ilafy ([PDF](https://www.mcours.net/fra8/fra8hamrp1718.pdf)) | Coût TTC, surface habitable, 20 lignes de DQE |
| MG-ANR | Villa R+2 avec sous-sol, Ankerana, ESPA 2016 ([PDF](https://www.mcours.net/fra19/fra19rapham997.pdf)) | Coût TTC, surface, 19 lignes de DQE, planning de 27 semaines |
| MG-IVA | Immeuble R+3, Ivandry, ESPA 2015 ([PDF](https://www.mcours.net/fra19/fra19rapham1002.pdf)) | Coût TTC, surface |
| MG-AMT | Immeuble R+4, Ambatomena, 2011 ([PDF](https://www.mcours.net/fra18/fra18meeyrp250.pdf)) | Coût TTC, surface |

Chaque ligne de DQE garde son code et sa désignation d'origine (feuille DQE malgaches). Les lignes écartées sont listées avec leur motif (feuille Lignes écartées). Les mémoires sont dans `MLdata/memoires_mada/` (non versionné).

## Données synthétiques

`features/synthetic.py` crée des projets malgaches fictifs. Chaque paramètre est dans la feuille **Hypothèses synthétiques** :
- **Quantités** : chaque projet copie les ratios par m² d'un projet réel donneur (mémoire malgache dans 50 % des cas, métré indien sinon), avec un bruit de 15 %.
- **Coût** : quantités × prix unitaires des DQE malgaches, indexés par l'inflation ([Banque mondiale](https://data.worldbank.org/indicator/FP.CPI.TOTL.ZG?locations=MG)). Le niveau est calé sur le coût au m² médian des mémoires datés.
- **Durée** : chemin critique, équipes calibrées pour retrouver les 27 semaines du planning d'Ankerana et proportionnelles à la racine de la surface.
- **Vraisemblance** : le coût au m² médian en 2025 (environ 1,7 M Ar) se situe entre 0,8 M Ar pour une maison économique et 1,5 M Ar et plus pour du moyen standing, selon la [presse malgache](https://newsmada.com/?p=54545).

`make ml-data ROWS=…` change le nombre de lignes par modèle.

## Provenance de chaque ligne

| Valeur | Sens |
|---|---|
| `public` | Repris tel quel de la source |
| `corrige` | Modifié par une correction du journal (C01–C07, chacune motivée) |
| `derive` | Calculé par une règle technique à partir de coefficients sourcés |
| `mada_these` | Lu dans un mémoire malgache (référence et URL dans la feuille Mémoires malgaches) |
| `synthetique` | Généré (projets SY-) ou dépendant d'une hypothèse (durées d'étape) |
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

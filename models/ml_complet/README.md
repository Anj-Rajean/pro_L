# Modèles IOLTY — tous rangés dans `models/ml_complet/`, un sous-dossier par modèle

| Sous-dossier | Ce qu'il prédit | Point d'entrée |
|---|---|---|
| `complet/` | **modèle principal** : budget, planning, devis quantitatif (12 matériaux), bon de commande | `predict.py` → `predict_projet()` |
| `relationnel/` | coûts par poste (gros œuvre, élec, plomberie, finitions), 14 étapes, matériaux par étape | `predict.py` → `predire_projet()` |
| `ml01_v2_prix_duree/` | prix au m² + durées (gros œuvre, second œuvre, totale) | `predict.py` → `predict_projet()` |
| `ml02_v2_materiaux/` | coût des matériaux au m² | `materiaux_lightgbm.joblib` |
| `ml03_v2_quantites/` | 11 quantités au m² + calculateur de prix régionaux | `calcul_materiaux.py` → `calculer_materiaux()` |
| `ml03_v3_dqe/` | 9 quantités totales (DQE) + barres de fer | `predict.py` → `predict_quantites_materiaux()` |
| `ml05_v2_14_etapes/`, `ml05_v3_14_etapes/` | durée des 14 étapes, planning calendaire | `planning.py` / `train_ml05.py` → `predict_planning_projet()` |
| `ml01_budget/` … `ml06_task_materials/` | modèles d'origine (scikit-learn, pipeline initial) | `*.joblib` |
| `champs_formulaires.json` | champs de formulaire des modèles d'origine | — |

Chaque sous-dossier est autonome : lancer Python depuis ce dossier, ou l'ajouter à `sys.path`.

# Modèles entraînés ML01 – ML06 et modèles v2

Entraînés le 10/12/2026 avec scikit-learn 1.10.0 (les charger avec la même version).

| Modèle | Fichier | Algorithme retenu | Erreur moyenne (MAPE) test réel | Test synthétique |
|---|---|---|---|---|
| ML01 | `ml01_budget/ml01_budget.joblib` | G. C + perte absolue | 37.3 % (52 lignes réelles) | 16.0 % |
| ML02 | `ml02_project_duration/ml02_project_duration.joblib` | G. C + perte absolue | 27.1 % (19 lignes réelles) | 19.7 % |
| ML03 | `ml03_project_materials/ml03_project_materials.joblib` | 1 modèle par matériau (boosting) | 25.1 % (médiane des 10 matériaux) | — |
| ML04 | `ml04_stage_duration/ml04_stage_duration.joblib` | moyenne de quatre modèles | écart médian 25,5 % (37 étapes réelles, chaque chantier prédit sans lui) | — |
| ML05 (T01–T19) | `ml05_task_duration/ml05_task_duration.joblib` | foret | sans objet (barème) | ≤ 0,4 % par tâche |
| ML06 (17 matériaux) | `ml06_task_materials/ml06_task_materials.joblib` | 1 forêt par matériau | écart médian 6,1 % (78 valeurs réelles, chaque projet prédit sans lui) | — |
| ML07 | `ml07_task_quantity/ml07_task_quantity.joblib` | formules de métier | écart médian 23,5 % (chaque devis prédit sans lui) | — |

`evaluation.json` : écart mesuré des modèles installés, affiché par l'application.

Chaque dossier contient le modèle (`.joblib`), ses métriques (`metriques.json`) et ses graphiques (`figures/`).

## Utilisation

```python
import joblib, pandas as pd
a = joblib.load("models/ml_complet/ml01_budget/ml01_budget.joblib")
cols = a["entrees_numeriques"] + a["entrees_categorielles"]
# ML01 : le modèle prédit le coût AU M² ; multiplier par la surface.
# ML02 : le modèle prédit la durée en mois.
# ML03 : a["modeles"][materiau] prédit la quantité AU M² ; multiplier par la surface.
# ML04 : durée d'étape en jours.
# ML05 : heures de main-d'œuvre PAR UNITÉ de travaux ; multiplier par work_quantity.
# ML07 : a["activites"]["E03-T03"]["termes"] : somme de coefficient × produit des grandeurs du bâtiment (voir backend/app/ai/quantities.py).
# ML06 : a["modeles"][materiau] prédit la consommation PAR UNITÉ de travaux ; multiplier par work_quantity.
```
Les entrées doivent être préparées comme dans les scripts (complétion des valeurs manquantes avec
`a["completion"]`, variables dérivées log_surface et emprise_m2 pour ML01/ML02) : voir la section
« Exemple d'utilisation » de chaque script.

ML05 et ML06 réapprennent le barème APSR : leurs erreurs quasi nulles ne mesurent rien de réel.
Exceptions : ML05 est recalé sur des études de prix malgaches pour le ferraillage (T05) et le coffrage (T06) ; écart médian
134,8 % à 55,7 % sur 48 valeurs. ML06 est recalé de la même façon pour le béton (T03), les murs (T04), l'acier (T05) et
l'enduit (T09) : 13,3 % à 6,1 %. Dans `complet/`, l'acier (× 0,50), le carrelage (× 0,56) et la toiture (× 0,77) sont recalés
sur des devis malgaches : 81,5 % à 30,3 %. Le modèle `relationnel/` reçoit les mêmes facteurs : 65 % à 33 %.
Ces fichiers sont écrits par `ml_amelioration/entrainement/installer.py`.

ML05 et ML07 datent du 28/12/2026, ML06 du 29/12/2026 (`make ml-train`) ; les graphiques
(`figures/`) de ML05 et ML06 datent encore du 10/12/2026.

⚠️ Données majoritairement synthétiques : ne pas déployer comme opérationnel (cahier des charges, §35).


## Modèles v2 (spécifications du 10/12/2026, LightGBM)

| Dossier | Ce qu'il prédit | Test synthétique | Réel (hors pli) |
|---|---|---|---|
| `ml01_v2_prix_duree/` | prix au m² + durées gros œuvre, second œuvre et totale (4 modèles) | prix MAPE 5.9 % ; durée totale MAE 8.1 jours | prix MAPE 20.6 % (39 projets) ; durée MAPE 56.1 % (9 projets) |
| `ml02_v2_materiaux/` | coût des matériaux au m² : gros œuvre, second œuvre, total (3 modèles) | total MAPE 1.7 % | non mesuré (pas de coûts matériaux réels complets) |

### Utilisation de ml01_v2

```python
import sys; sys.path.insert(0, "models/ml_complet/ml01_v2_prix_duree")
from predict import predict_projet, EXEMPLE
predict_projet(EXEMPLE)   # les 28 variables ; renvoie prix_m2_estime_ar, budget_total_estime_ar,
                          # duree_gros_oeuvre_jours, duree_second_oeuvre_jours, duree_totale_jours, duree_totale_mois
```
Les entrées sont validées (variable manquante, valeur hors bornes ou catégorie inconnue -> erreur). Les 28 variables et
leurs valeurs possibles sont dans `predict.py` (BORNES) et dans le modèle (`categories`).

### Utilisation de ml02_v2

`joblib.load("models/ml_complet/ml02_v2_materiaux/materiaux_lightgbm.joblib")` -> `a["modeles"][cible]`, entrées = 10 variables
(`a["variables_numeriques"] + a["variables_categorielles"]`, catégories dans `a["categories"]`), sortie = log du coût au m².

⚠️ Les modèles v2 sont entraînés surtout sur des données SYNTHÉTIQUES générées par des règles (hypothèses de la
spécification) ; ml01_v2 inclut 39 prix et 9 durées réels malgaches. Pour les grands bâtiments (> 300 m²), la durée
prédite est probablement trop longue. Ne pas déployer comme opérationnel sans validation.
Régénération : `ml01_v2/` (generate_dataset.py, preparer_donnees_reelles.py, train_model.py) et `ml02_v2/`
(generate_materiaux_dataset.py, train_materiaux_model.py). Bibliothèque requise : lightgbm.

## ML03 v2 — quantités de matériaux + calculateur (`ml03_v2_quantites/`)

- `quantites_lightgbm.joblib` : 11 modèles LightGBM, un par quantité au m² habitable (ciment en sacs de 50 kg, fer, briques,
  parpaings, sable, gravier, moellons, couverture, bois, carrelage, peinture). Entraînés sur les 2 500 projets de ml02_v2
  (règles rapprochées du cours de 12/2026) + 8 projets réels malgaches (poids ×10). Contient aussi les règles de prix unitaires.
- `calcul_materiaux.py` : `calculer_materiaux(projet)` -> pour chaque matériau : quantité/m², quantité totale, unité,
  prix unitaire régional (région, année, saison, accès) et coût ; + forfait plomberie/électricité/menuiserie et totaux.
  Quantités PRÉDITES (ML03 v2) × prix unitaires CALCULÉS (règles ml02_v2).
- `metriques.json`, `comparaison_reel.csv` : test synthétique (MAPE ≈ 2,5–3 %) et réel hors pli par matériau.
- Régénération : `python ml02_v2/generate_materiaux_dataset.py && python ml03_v2/train_quantites.py`.

## ML03 v3 — DQE : 9 quantités totales + bon de commande (`ml03_v3_dqe/`)

- `dqe_xgboost.joblib` : `MultiOutputRegressor(XGBRegressor)` sur les formules de métré de la spécification du 11/12/2026
  (3 000 projets synthétiques). Test : 1,8 à 2,5 % d'erreur selon la quantité, R² ≥ 0,995.
- `predict.py` : `predict_quantites_materiaux(projet)` (12 variables) -> 9 quantités totales, arrondi supérieur des sacs,
  briques et parpaings, masquage brique/parpaing, `detail_barres_fer_11m8` (HA6/8/10/12) ; `bon_de_commande()`.
- `comparaison_reel.csv` : vérification sur 6 projets réels malgaches. Les formules SURESTIMENT nettement le réel
  (fer ≈ ×4, sable ×2,5, ciment ×2, carrelage ×2 en médiane) ; seule la toiture est cohérente. Données 100 % synthétiques.
- Régénération : `python ml03_v3/generate_dataset.py && python ml03_v3/train_model.py` (requiert xgboost).

## Modèle complet — budget + planning + devis quantitatif (`complet/`)

- `modeles_complets.joblib` : 3 pipelines (OneHotEncoder + StandardScaler -> XGBoost) : `model_prix` (prix au m²),
  `model_duree` (gros œuvre, second œuvre), `model_materiaux` (12 quantités). 18 variables d'entrée.
  Test synthétique : prix 3,1 %, durée totale 2,0 % (4,5 jours), quantités 2,1 à 2,6 %.
- `predict.py` : `predict_projet(projet)` -> budget, planning, devis quantitatif, bon de commande (barres de fer 11,8 m,
  camions de 6 m³, sacs de colle) ; `rapport()` pour l'affichage.
- `resultats_test_fournis.csv` : test sur les 8 projets fournis le 11/12/2026 (erreur moyenne 7,2 %).
- Données 100 % synthétiques (spécification du 11/12/2026 ; main-d'œuvre, frais généraux, lots et équipements complétés).
- Régénération : `python ml_complet/generate_dataset.py && python ml_complet/train_model.py` (requiert xgboost).

## Schéma relationnel Madagascar (`relationnel/`)

- 3 tables liées par `project_id` (régénérées dans `processed/mada_relationnel/`) : `projects_master` (coûts en Ariary,
  durée), `ml04_stage_duration` (14 étapes), `ml06_task_materials` (11 matériaux par étape). Aucune donnée indienne.
- `modeles_mada.joblib` : `model_ml04` (durée par étape), `model_ml06` (quantité de matériau par m²), `models_cout`
  (4 postes de coût au m²). `predict.py` : `predire_projet(projet)` -> coûts, planning, matériaux.
- `evaluation_projets_fournis.csv` : 10 projets déclarés (sans source) : coût au m² à 11,3 % près, durée à 11,2 %.
- Le dossier est autonome (formules copiées : `etapes_ml05.py`, `chaine_complete.py`). Requiert lightgbm.

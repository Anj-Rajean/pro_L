# Amélioration des modèles de l'application

Espace de travail : `datasets/<modèle>/` contient les données, `entrainement/` les codes
d'entraînement, `models/<modèle>/` le modèle retenu (`.joblib` et `metriques.json`). L'application lit `models/ml_complet/` :
seul `entrainement/installer.py` y copie les modèles retenus. Les modèles d'avant sont gardés dans `models/depart/`.

Installés le 28/12/2026 : ML03, ML05, ML07 (formules de métier, écart médian 23,5 %) et les facteurs de ML03 dans le
modèle relationnel (acier, carrelage, toiture : 65 % à 33 % sur 39 mesures). ML01, ML02, ML04 et ML06 n'ont pas changé.

| Dossier | Prédit | Données |
|---|---|---|
| `complet` | prix, durée, 12 quantités | `dataset_btp_mada_complet.csv` ; contrôle : `donnees_test_fournies.csv` |
| `ml02_v2_materiaux` | coût des matériaux au m² | `dataset_materiaux_madagascar.csv` |
| `relationnel` | coûts par poste, étapes, matériaux par étape | 3 tables ; contrôle : `projets_evaluation_fournis.csv` |
| `ml04_stage_duration` | durée d'une étape | `train`, `validation`, `test` |
| `ml05_task_duration` | main-d'œuvre d'une tâche | `train`, `validation`, `test` |
| `ml06_task_materials` | matériaux d'une tâche | `train`, `validation`, `test` |
| `ml07_task_quantity` | quantité de travaux | `quantites.csv` (`reel` = devis malgache) |

Pour ML05 et ML06, `train.csv` et `test.csv` sont les tables complètes de l'entraînement, tâches
T13 à T19 comprises. `validation.csv` ne les contient pas : l'entraînement actuel ne l'utilise pas.

Ne pas entraîner sur les fichiers de contrôle : ils servent à mesurer les progrès.

Les données réelles de Madagascar sont dans `reel_*.csv`, `corrections_devis.csv` et `a_verifier_*.csv` : voir
[`datasets/SOURCES.md`](datasets/SOURCES.md).

## Évaluation de ML01 à ML07 sur données réelles (28/12/2026)

Avant = modèle de l'application avant installation. Candidat = modèle calé sur les documents malgaches, chaque document étant jugé
par un calage fait sans lui. Un candidat est retenu s'il réduit l'écart logarithmique moyen d'au moins 5 %.
Aucun projet généré n'entre dans le score.

| Modèle | Mesure réelle | Documents | Valeurs | Écart médian avant | Candidat | Écart log moyen avant | Candidat | Retenu |
|---|---|---|---|---|---|---|---|---|
| ML01 | prix au m² | 13 | 13 | 31.5 % | 30.9 % | 0.319 | 0.343 | départ (inchangé) |
| ML02 | durée prévue | 7 | 7 | 61.6 % | 34.5 % | 0.626 | 0.500 | départ (inchangé) |
| ML02 | dont maisons de 40 à 500 m² |  | 3 | 12.0 % | 34.5 % | 0.424 | 0.476 |  |
| ML03 | acier, toiture, carrelage | 13 | 30 | 81.5 % | 30.3 % | 0.760 | 0.461 | calé sur le réel |
| ML03 | dont maisons de 40 à 500 m² |  | 13 | 65.8 % | 23.5 % | 0.618 | 0.352 |  |
| ML04 | durée d'étape | 0 | 0 | non testable | non testable | non testable | non testable | départ (inchangé) |
| ML05 | heures par unité | 13 | 48 | 134.8 % | 55.7 % | 0.836 | 0.581 | réentraîné |
| ML06 | matériaux par unité | 11 | 76 | 11.2 % | 7.5 % | 0.183 | 0.177 | départ (inchangé) |
| ML07 | quantité de travaux | 12 | 151 | 52.8 % | 48.0 % | 0.526 | 0.519 | départ (inchangé) |

- « Réel » veut dire tiré d'un document malgache : devis d'étude, études de prix, catalogues. Ce ne sont pas des relevés de chantier.
- **Objectif de 20 % d'écart : atteint par ML06 seul.** Les autres modèles manquent de devis malgaches et d'entrées.
- ML01 : 13 sources (devis, catalogues, un article de presse), un point par document ; niveaux, date et standing supposés quand ils manquent. Aucun biais net à corriger.
- ML02 : quatre durées mesurées et trois prévues. Sur les trois petits bâtiments, l'application est à 12 %, mais trois valeurs ne prouvent rien.
- ML03 : acier × 0,50, carrelage × 0,56, toiture × 0,77. Les neuf autres quantités ne sont pas calées et restent celles du générateur.
  Limite : la toiture d'un plain-pied peut descendre sous l'emprise plus les débords.
- ML04 : une seule maison a des durées d'étape mesurées, sans les quantités demandées en entrée. Le modèle n'est pas testable.
- ML05 : seuls T05 (ferraillage, × 4,41) et T06 (coffrage, × 0,39) sont calés ; les autres tâches gardent le barème APSR, indien.

## Écart minimal atteignable

`plafonds.py` règle un coefficient par grandeur sur les réponses elles-mêmes. C'est une estimation optimiste, pas un score.

| Modèle | Champs actuels | Avec les champs essayés |
|---|---|---|
| ML01 | 32 % | |
| ML02 | 46 % | |
| ML03 | 23 % | |
| ML05 | 51 % | 29 % (rendement journalier) |
| ML07 | 33 % | 28 % (niveaux et tâches liées) |

Même ainsi, aucun ne passe sous 20 % : les bâtiments de même surface ont des quantités, des prix et des rendements trop différents.
Réentraîner sur ces champs ne suffit donc pas.

## Essais de nouveaux champs

Ces essais sont séparés des modèles au format de l'application, qui ne connaît pas ces champs.

- ML07 avec le nombre de niveaux et les quantités liées (`ml07_champs.py`, variante D) : écart médian de 51 % à 36 %, mais écart
  logarithmique moyen stable (0,505 à 0,499) et 29 % des valeurs seulement à moins de 20 %. Maisons : 50 % à 35 %.
  La variante D est un peu optimiste : ses règles ont été écrites après une première lecture des ratios.
  Ses gains portent sur la toiture (15 %), l'enduit (21 %), le carrelage (21 %) et le béton de fondation (34 %).
  Elle est moins bonne que l'application pour le béton de structure, le remblai et le coffrage.
- ML05 avec le rendement journalier de l'équipe (`ml05_champs.py`) : 79 % à 47 %, sur 54 valeurs.

Graphes dans [`graphes/`](graphes) : `erreur_par_modele.png`, `ml07_par_ouvrage.png`, `ml07_predit_reel.png`.

Seuls ces fichiers réels sont versionnables ; les autres `.csv` et les `.joblib` restent ignorés par Git.

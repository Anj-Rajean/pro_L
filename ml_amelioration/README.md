# Amélioration des modèles de l'application

Espace de travail : `datasets/<modèle>/` contient les données, `entrainement/` les codes
d'entraînement, `models/<modèle>/` le modèle retenu (`.joblib` et `metriques.json`). L'application lit `models/ml_complet/` :
seul `entrainement/installer.py` y copie les modèles retenus. Les modèles d'avant sont gardés dans `models/depart/`.

Installés le 28/12/2026 : ML03, ML05, ML07 (formules de métier, écart médian 23,5 %) et les facteurs de ML03 dans le
modèle relationnel (acier, carrelage, toiture : 65 % à 33 % sur 39 mesures). ML01 et ML02 n'ont pas changé.
Installé le 29/12/2026 : ML04, moyenne de quatre avis : modèle de départ, forêt sur des chantiers malgaches générés,
régression sur les étapes réelles, forêt sur des chantiers malgaches générés avec dates, effectif et délai.
Installé le 29/12/2026 : ML06, recalé pour le béton, les murs, l'acier et l'enduit.

| Dossier | Prédit | Données |
|---|---|---|
| `complet` | prix, durée, 12 quantités | `dataset_btp_mada_complet.csv` ; contrôle : `donnees_test_fournies.csv` |
| `ml02_v2_materiaux` | coût des matériaux au m² | `dataset_materiaux_madagascar.csv` |
| `relationnel` | coûts par poste, étapes, matériaux par étape | 3 tables ; contrôle : `projets_evaluation_fournis.csv` |
| `ml04_stage_duration` | durée d'une étape | `reel_etapes.csv` (étapes réelles), `test` (durées calculées) |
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
| ML04 | durée d'étape (29/12/2026) | 9 | 37 | 80.9 % | 25.5 % | 0.719 | 0.333 | réentraîné |
| ML04 | dont Madagascar | 3 | 11 | 80.9 % | 38.2 % | 0.779 | 0.368 |  |
| ML05 | heures par unité | 13 | 48 | 134.8 % | 55.7 % | 0.836 | 0.581 | réentraîné |
| ML06 | matériaux par unité (29/12/2026) | 12 | 78 | 13.3 % | 6.1 % | 0.213 | 0.131 | réentraîné |
| ML07 | quantité de travaux | 12 | 171 | 52.8 % | 23.5 % | 0.526 | 0.330 | formules de métier |

- `evaluer.py` écrit aussi `models/ml_complet/evaluation.json` : l'application y lit l'écart habituel affiché avec chaque estimation.
- « Réel » veut dire tiré d'un document malgache : devis d'étude, études de prix, catalogues. Ce ne sont pas des relevés de chantier.
- **Objectif de 20 % d'écart : atteint par ML06 seul.** Les autres modèles manquent de devis malgaches et d'entrées.
- ML01 : 13 sources (devis, catalogues, un article de presse), un point par document ; niveaux, date et standing supposés quand ils manquent. Aucun biais net à corriger.
- ML02 : quatre durées mesurées et trois prévues. Sur les trois petits bâtiments, l'application est à 12 %, mais trois valeurs ne prouvent rien.
- ML03 : acier × 0,50, carrelage × 0,56, toiture × 0,77. Les neuf autres quantités ne sont pas calées et restent celles du générateur.
  Limite : la toiture d'un plain-pied peut descendre sous l'emprise plus les débords.
- ML04 : 37 étapes de neuf chantiers, dont 17 mesurées et 20 prévues. Trois chantiers sont malgaches (11 étapes, 3 mesurées) ;
  les autres sont en Indonésie (4), en Algérie (1) et en Inde (1), en maçonnerie eux aussi.
  Écart relatif médian de 48 à 23 %, moyen de 52 à 38 % ; 17 étapes sur 37 à moins de 20 %, contre 6.
  Avec neuf chantiers, cette médiane est incertaine : entre 12 et 28 % (90 %, rééchantillonnage des chantiers).
  Par étape, écart relatif médian : fondations 28 %, gros œuvre 9 %, second œuvre 17 %, finitions 28 %. Avec la définition du
  tableau (écart logarithmique), que l'application affiche : 38, 10, 21 et 29 %.
  Madagascar seul : écart médian de 47 à 28 %, 5 étapes sur 11 à moins de 20 %.
  Huit chantiers sur neuf publient leur délai (`delai_jours`) : écart médian de 19 % sur leurs 31 étapes. Pour les chantiers
  mesurés, c'est le délai constaté : dans l'application, l'échéance du contrat est moins sûre. L'effectif est publié pour 10 étapes.
  2 000 chantiers synthétiques datés (`generer_chantiers.py`) apprennent au modèle le lien entre effectif, délai et durée.
  Ils suivent les règles tirées des relevés : ils ne remplacent pas de vrais chantiers et ne servent jamais au score.
  Une cinquantaine de recettes ont été comparées sur ces mêmes étapes : le gain est un peu optimiste.
  Ce qui limite ML04 (29/12/2026) : l'information publiée, pas l'algorithme. Une base physique (heures ÷ effectif), de vraies
  étapes ajoutées à la forêt et un générateur recalé ont tous fait moins bien. Au-delà de 2 000 chantiers générés, le score
  ne bouge plus. Sans délai ni effectif, l'écart logarithmique passe de 0,34 à 0,42. Les fondations portaient la moitié de
  l'erreur (au carré) : le type de fondation et le sol ne sont presque jamais publiés.
  Limite connue : la durée baisse trop peu quand l'effectif augmente (× 0,8 pour la forêt datée quand il double).
  Deux villas voisines, MG-IVA (742 m²) et MG-ANR (800 m²), prévoient 173 et 70 jours de gros œuvre : l'écart reste grand.
- ML06 : 78 valeurs au lieu de 76. Le mortier des murs en parpaing de trois projets s'ajoute à celui de la brique : un seul
  facteur (× 0,50) pour tous les murs. Deux sous-détails de MG-ANR sont écartés : une chape classée en béton armé, et un enduit
  de 1,5 cm qui ne compte que 1 cm de sable. Sans ces deux retraits, le gain reste du même ordre (0,215 à 0,150).
  Par tâche, écart médian : béton 6 %, acier 1 %, murs 28 %, enduit 31 %. Carrelage : un seul document, non calé (88 %).
  Les autres tâches n'ont aucun relevé : l'application n'affiche alors aucun écart. Le béton et l'acier font 56 valeurs sur 78.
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

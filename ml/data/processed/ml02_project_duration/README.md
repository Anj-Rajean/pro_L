# ML02 — `ml02_project_duration`

> Données réelles en petit nombre (métrés indiens corrigés, 11 projets de mémoires malgaches) complétées par des données synthétiques marquées comme telles ; quantités dérivées et durées fondées sur des hypothèses. Un modèle entraîné sur ces données ne doit pas être déployé comme opérationnel (cahier des charges, §35).

## Fichiers

| Fichier | Lignes |
|---|---:|
| `train.csv` | 7002 |
| `validation.csv` | 1491 |
| `test.csv` | 1506 |
| `ml02_project_duration.xlsx` | les trois ensembles, les variables et les limites |

Lignes réelles : 61 ; lignes synthétiques : 9938 (colonne `donnee_synthetique` = vrai, provenance `synthetique`). **Les lignes synthétiques sont générées, pas observées** : évaluer un modèle sur les lignes réelles.

Le découpage est fait **par projet** (graine 2026, 70 / 15 / 15), séparément pour les projets réels et synthétiques : un projet est dans le même ensemble pour tous les modèles.

## Variables

| Type | Nom | Unité | Description | Disponibilité |
|---|---|---|---|---|
| identifiant | `id` |  | Identifiant de la ligne (projet, projet-étape ou projet-activité) | disponible |
| identifiant | `project_id` |  | Projet d'origine (MG- : mémoire malgache, SY- : synthétique) ; sert au découpage sans fuite | disponible |
| information | `donnee_synthetique` |  | Vrai si la ligne est synthétique (générée, pas observée) ; ne pas utiliser en entrée | disponible |
| information | `provenance` |  | public, corrige, derive, mada_these ou synthetique | disponible |
| information | `cible_apprenable` |  | Vrai si la durée est liée au projet (mémoire ou chemin critique) ; faux pour les durées indiennes | disponible |
| entrée | `surface_m2` | m² | Surface bâtie (C02) | disponible |
| entrée | `num_floors` | niveaux | Nombre de niveaux (1 à 5, C03) | disponible |
| entrée | `building_type` |  | Type de bâtiment | disponible |
| entrée | `country` |  | Pays du projet (Inde ou Madagascar) | disponible |
| entrée | `city` |  | Ville | disponible |
| entrée | `region` |  | État (Inde) ou région (Madagascar) | disponible |
| entrée | `start_year` | année | Année de démarrage | disponible |
| entrée | `start_month` | mois | Mois de démarrage | disponible |
| cible | `duration_months` | mois | Durée de la source ; non apprenable (aucun lien avec les entrées) | disponible |
| entrée | `nature_sol` |  | Nature du sol | absente des sources |
| entrée | `pente` |  | Pente du terrain | absente des sources |
| entrée | `fondation` |  | Type de fondation | absente des sources |
| entrée | `structure` |  | Type de structure | absente des sources |
| entrée | `toiture_type` |  | Type de toiture | absente des sources |
| entrée | `finition` |  | Niveau de finition | absente des sources |
| entrée | `chambres / salons / cuisines / sanitaires` |  | Nombre de pièces | absente des sources |
| entrée | `accessibilite` |  | Accessibilité du chantier | absente des sources |
| entrée | `complexite` |  | Complexité | absente des sources |

## Provenance

| Provenance | Lignes |
|---|---:|
| mada_these | 2 |
| public | 59 |
| synthetique | 4939 |
| synthetique_externe:simulation_ML02_v1 | 4999 |

## Corrections appliquées aux données sources

- **C01** (510 lignes) : Quantités des postes en m² divisées par 10,7639 ; montant recalculé (quantité × prix unitaire). *Motif :* Environ 10 m² de carrelage et 10 m² de toiture par m² bâti : des surfaces en sqft ont été comptées comme des m². Après division, environ 0,93 m² de carrelage par m², ce qui est plausible. Les postes en m³ et en kg sont plausibles et ne sont pas modifiés.
- **C02** (101 lignes) : Surface bâtie convertie de sqft en m² (× 0,092903). *Motif :* Le cahier des charges et l'application expriment les surfaces en m².
- **C03** (41 lignes) : Maisons de plus de 5 niveaux exclues (projet et lignes). *Motif :* Une maison individuelle de 6 à 15 niveaux est incohérente ; le domaine de l'application est de 1 à 5 niveaux.
- **C04** (510 lignes) : Postes d'immeuble ou d'usine retirés du coût des maisons (transformateur, groupe électrogène, chemins de câbles, câbles armés, alarme incendie, pompes, éclairage de rue, tableaux de puissance) ; coût d'origine conservé dans cost_inr_original. *Motif :* Ces équipements ne relèvent pas d'une maison individuelle et gonflent la cible ML01.
- **C05** (33 lignes) : Lignes sans prix unitaire : quantité conservée, aucun montant imputé, exclues du coût. *Motif :* Inventer un prix fausserait la cible ML01 ; la quantité reste utile aux matériaux.
- **C06** (1 lignes) : Durée manquante laissée vide ; projet exclu de ML02 uniquement. *Motif :* On n'impute pas une cible.
- **C07** (32 lignes) : Toiture limitée à l'emprise (surface ÷ niveaux) × 1.15 pour les débords. *Motif :* La source ignore le nombre de niveaux : la toiture dépassait l'emprise du bâtiment.

## Limites

- Deux durées malgaches réelles : Ankerana (planning de 27 semaines) et l'immeuble R+3 d'Ivandry (délai estimé à 15 mois par le mémoire). Les durées synthétiques sont le chemin critique des tâches, avec des équipes calibrées sur Ankerana et proportionnelles à la racine de la surface : hypothèse, à remplacer par des plannings réels.
- Durées indiennes : cible non apprenable (cible_apprenable = faux) : dans la source, la durée n'a aucun lien avec la surface (corrélation 0,04) ni les niveaux (0,12).
- Un projet sans durée est exclu (C06).

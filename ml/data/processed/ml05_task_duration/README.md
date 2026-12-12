# ML05 — `ml05_task_duration`

> Données réelles en petit nombre (métrés indiens corrigés, 11 projets de mémoires malgaches) complétées par des données synthétiques marquées comme telles ; quantités dérivées et durées fondées sur des hypothèses. Un modèle entraîné sur ces données ne doit pas être déployé comme opérationnel (cahier des charges, §35).

## Fichiers

| Fichier | Lignes |
|---|---:|
| `train.csv` | 3477 |
| `validation.csv` | 785 |
| `test.csv` | 738 |
| `ml05_task_duration.xlsx` | les trois ensembles, les variables et les limites |

Lignes réelles : 726 ; lignes synthétiques : 4274 (colonne `donnee_synthetique` = vrai, provenance `synthetique`). **Les lignes synthétiques sont générées, pas observées** : évaluer un modèle sur les lignes réelles.

Le découpage est fait **par projet** (graine 2026, 70 / 15 / 15), séparément pour les projets réels et synthétiques : un projet est dans le même ensemble pour tous les modèles.

## Variables

| Type | Nom | Unité | Description | Disponibilité |
|---|---|---|---|---|
| identifiant | `id` |  | Identifiant de la ligne (projet, projet-étape ou projet-activité) | disponible |
| identifiant | `project_id` |  | Projet d'origine (MG- : mémoire malgache, SY- : synthétique) ; sert au découpage sans fuite | disponible |
| information | `donnee_synthetique` |  | Vrai si la ligne est synthétique (générée, pas observée) ; ne pas utiliser en entrée | disponible |
| information | `provenance` |  | public, corrige, derive, mada_these ou synthetique | disponible |
| entrée | `stage_code` |  | Étape standard E02–E05 | disponible |
| entrée | `task_type` |  | Catégorie technique T01–T12 | disponible |
| entrée | `work_quantity` |  | Quantité de travaux | disponible |
| entrée | `work_unit` |  | Unité de la quantité | disponible |
| entrée | `work_area` | m² | Surface de travaux si l'unité est le m² | disponible |
| entrée | `work_volume` | m³ | Volume de travaux si l'unité est le m³ | disponible |
| entrée | `material_type` |  | Type de matériau ou d'ouvrage | disponible |
| cible | `labour_hours` | h | Heures de main-d'œuvre (APSR 2021 / DAR E&M) | disponible |
| entrée | `accessibilite` |  | Accessibilité du chantier | absente des sources |
| entrée | `complexite` |  | Complexité | absente des sources |
| entrée | `longueur / largeur / hauteur` |  | Dimensions réelles | absente des sources |
| entrée | `equipment_type / execution_method` |  | Équipement et méthode d'exécution | absente des sources |
| entrée | `team_productivity` |  | Productivité réelle de l'équipe | absente des sources |

## Provenance

| Provenance | Lignes |
|---|---:|
| derive | 664 |
| mada_these | 62 |
| synthetique | 4274 |

## Corrections appliquées aux données sources

- **C01** (510 lignes) : Quantités des postes en m² divisées par 10,7639 ; montant recalculé (quantité × prix unitaire). *Motif :* Environ 10 m² de carrelage et 10 m² de toiture par m² bâti : des surfaces en sqft ont été comptées comme des m². Après division, environ 0,93 m² de carrelage par m², ce qui est plausible. Les postes en m³ et en kg sont plausibles et ne sont pas modifiés.
- **C02** (101 lignes) : Surface bâtie convertie de sqft en m² (× 0,092903). *Motif :* Le cahier des charges et l'application expriment les surfaces en m².
- **C03** (41 lignes) : Maisons de plus de 5 niveaux exclues (projet et lignes). *Motif :* Une maison individuelle de 6 à 15 niveaux est incohérente ; le domaine de l'application est de 1 à 5 niveaux.
- **C04** (510 lignes) : Postes d'immeuble ou d'usine retirés du coût des maisons (transformateur, groupe électrogène, chemins de câbles, câbles armés, alarme incendie, pompes, éclairage de rue, tableaux de puissance) ; coût d'origine conservé dans cost_inr_original. *Motif :* Ces équipements ne relèvent pas d'une maison individuelle et gonflent la cible ML01.
- **C05** (33 lignes) : Lignes sans prix unitaire : quantité conservée, aucun montant imputé, exclues du coût. *Motif :* Inventer un prix fausserait la cible ML01 ; la quantité reste utile aux matériaux.
- **C06** (1 lignes) : Durée manquante laissée vide ; projet exclu de ML02 uniquement. *Motif :* On n'impute pas une cible.
- **C07** (32 lignes) : Toiture limitée à l'emprise (surface ÷ niveaux) × 1.15 pour les débords. *Motif :* La source ignore le nombre de niveaux : la toiture dépassait l'emprise du bâtiment.

## Limites

- Lignes mada_these : quantités lues dans les DQE malgaches ; heures de main-d'œuvre du barème APSR (pas de rendement malgache extrait).
- Cible : labour_hours, sourcée (APSR 2021, DAR E&M 2016). duration_hours et la taille d'équipe (hypothèse) sont dans la feuille Tâches, hors des fichiers d'entraînement : duration_hours = labour_hours ÷ équipe.
- La cible est une consultation du barème APSR par type de tâche : un modèle peut l'apprendre exactement, ses métriques ne mesurent rien de réel.
- Productivités indiennes en main-d'œuvre manuelle.
- Coffrage (T06) dérivé du volume de dalles : gonflé comme ce volume.

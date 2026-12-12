# ML06 — `ml06_task_materials`

> Données réelles en petit nombre (métrés indiens corrigés, 11 projets de mémoires malgaches) complétées par des données synthétiques marquées comme telles ; quantités dérivées et durées fondées sur des hypothèses. Un modèle entraîné sur ces données ne doit pas être déployé comme opérationnel (cahier des charges, §35).

## Fichiers

| Fichier | Lignes |
|---|---:|
| `train.csv` | 3515 |
| `validation.csv` | 817 |
| `test.csv` | 668 |
| `ml06_task_materials.xlsx` | les trois ensembles, les variables et les limites |

Lignes réelles : 506 ; lignes synthétiques : 4494 (colonne `donnee_synthetique` = vrai, provenance `synthetique`). **Les lignes synthétiques sont générées, pas observées** : évaluer un modèle sur les lignes réelles.

Le découpage est fait **par projet** (graine 2026, 70 / 15 / 15), séparément pour les projets réels et synthétiques : un projet est dans le même ensemble pour tous les modèles.

## Variables

| Type | Nom | Unité | Description | Disponibilité |
|---|---|---|---|---|
| identifiant | `id` |  | Identifiant de la ligne (projet, projet-étape ou projet-activité) | disponible |
| identifiant | `project_id` |  | Projet d'origine (MG- : mémoire malgache, SY- : synthétique) ; sert au découpage sans fuite | disponible |
| information | `donnee_synthetique` |  | Vrai si la ligne est synthétique (générée, pas observée) ; ne pas utiliser en entrée | disponible |
| information | `provenance` |  | public, corrige, derive, mada_these ou synthetique | disponible |
| entrée | `task_type` |  | Catégorie technique T01–T12 | disponible |
| entrée | `work_quantity` |  | Quantité de travaux | disponible |
| entrée | `work_unit` |  | Unité de la quantité | disponible |
| entrée | `work_area` | m² | Surface de travaux si l'unité est le m² | disponible |
| entrée | `work_volume` | m³ | Volume de travaux si l'unité est le m³ | disponible |
| entrée | `material_type` |  | Type de matériau ou d'ouvrage | disponible |
| cible | `ciment_kg` |  | Quantité de ciment | disponible |
| cible | `sable_m3` |  | Quantité de sable | disponible |
| cible | `gravier_m3` |  | Quantité de gravier | disponible |
| cible | `acier_kg` |  | Quantité de acier | disponible |
| cible | `briques_u` |  | Quantité de briques | disponible |
| cible | `bois_m3` |  | Quantité de bois | disponible |
| cible | `carrelage_m2` |  | Quantité de carrelage | disponible |
| cible | `peinture_L` |  | Quantité de peinture | disponible |
| cible | `couverture_m2` |  | Quantité de couverture | disponible |
| cible | `eau_L` |  | Quantité de eau | disponible |
| entrée | `equipment_type / execution_method` |  | Équipement et méthode d'exécution | absente des sources |

## Provenance

| Provenance | Lignes |
|---|---:|
| derive | 461 |
| mada_these | 45 |
| synthetique | 4494 |

## Corrections appliquées aux données sources

- **C01** (510 lignes) : Quantités des postes en m² divisées par 10,7639 ; montant recalculé (quantité × prix unitaire). *Motif :* Environ 10 m² de carrelage et 10 m² de toiture par m² bâti : des surfaces en sqft ont été comptées comme des m². Après division, environ 0,93 m² de carrelage par m², ce qui est plausible. Les postes en m³ et en kg sont plausibles et ne sont pas modifiés.
- **C02** (101 lignes) : Surface bâtie convertie de sqft en m² (× 0,092903). *Motif :* Le cahier des charges et l'application expriment les surfaces en m².
- **C03** (41 lignes) : Maisons de plus de 5 niveaux exclues (projet et lignes). *Motif :* Une maison individuelle de 6 à 15 niveaux est incohérente ; le domaine de l'application est de 1 à 5 niveaux.
- **C04** (510 lignes) : Postes d'immeuble ou d'usine retirés du coût des maisons (transformateur, groupe électrogène, chemins de câbles, câbles armés, alarme incendie, pompes, éclairage de rue, tableaux de puissance) ; coût d'origine conservé dans cost_inr_original. *Motif :* Ces équipements ne relèvent pas d'une maison individuelle et gonflent la cible ML01.
- **C05** (33 lignes) : Lignes sans prix unitaire : quantité conservée, aucun montant imputé, exclues du coût. *Motif :* Inventer un prix fausserait la cible ML01 ; la quantité reste utile aux matériaux.
- **C06** (1 lignes) : Durée manquante laissée vide ; projet exclu de ML02 uniquement. *Motif :* On n'impute pas une cible.
- **C07** (32 lignes) : Toiture limitée à l'emprise (surface ÷ niveaux) × 1.15 pour les débords. *Motif :* La source ignore le nombre de niveaux : la toiture dépassait l'emprise du bâtiment.

## Limites

- Lignes synthétiques marquées donnee_synthetique = vrai ; évaluer sur les lignes réelles.
- Quantités dérivées : quantité de travaux × consommation APSR 2021, pertes incluses dans les coefficients.
- Seules les tâches ayant au moins un matériau du §21 figurent.

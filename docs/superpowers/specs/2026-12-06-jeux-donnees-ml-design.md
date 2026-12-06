# Jeux de données d'entraînement ML01–ML06 — conception

Date : 6 décembre 2026. Statut : **à approuver**.

## Intention

Préparer, à partir des sources rassemblées dans `MLdata/`, les données d'entraînement des six modèles du cahier des charges (Partie II, §18–§27). Elles sont présentées sur le modèle du classeur *Fully integrated construction planning* : définition des variables, activités avec prédécesseurs, dates au plus tôt et au plus tard, marges et ouvriers, matériaux avec taux de pertes. Chaque correction des données sources est **motivée** dans un journal.

Ce travail correspond aux phases IA01 à IA05 du cahier (recherche, compatibilité, constitution, analyse, prétraitement). L'entraînement (IA06 et suivantes) n'en fait pas partie.

## Objectifs

1. Un classeur `IOLTY_ML_datasets.xlsx` avec les feuilles communes, puis **une feuille par modèle** (ML01 à ML06), chacune contenant les données d'entraînement prêtes à l'emploi pour ce modèle (entrées et cible).
2. Les trois CSV du §27 : `construction_projects.csv`, `construction_stages.csv`, `construction_tasks.csv`.
3. **Un dossier par modèle** contenant ses propres données d'entraînement (demande de l'utilisateur), voir « Dossiers par modèle ».
4. Un journal des corrections : chaque modification de donnée source avec sa règle, son motif, le nombre de lignes touchées et un exemple avant/après.
5. Une colonne de provenance sur chaque ligne : `public` (repris tel quel), `corrige`, `derive` (calculé par règle technique), `synthetique` (produit par hypothèse).
6. Une génération reproductible par un script, avec des tests.

## Non-objectifs

- Entraîner, comparer ou déployer des modèles.
- Modifier l'application (backend et frontend). Les écarts relevés dans l'application feront l'objet d'une demande séparée.
- Fabriquer des données présentées comme réelles ou malgaches.

## Anti-objectifs (ce qui ferait échouer le travail même s'il « marche »)

- Une donnée synthétique ou dérivée qui ne serait pas étiquetée comme telle.
- Une correction silencieuse, sans motif dans le journal.
- Un découpage entraînement/validation/test qui mélange les tâches d'un même projet entre plusieurs ensembles (§28).
- Des coûts en roupies présentés comme des ariary sans conversion documentée.

## Sources retenues et écartées

| Source | Décision | Motif |
|---|---|---|
| `archive(3)` : `boq_projects.csv`, `boq_line_items.csv` (Inde) | **Retenue** : les 101 « Residential - Independent House », filtrées | Seule source décrivant des maisons, avec des quantités par poste |
| *Fully integrated construction planning*, classeurs `Scheduling` et `Resource leveling` | **Retenue** : rendements (m² par heure de travail, taille d'équipe), structure des activités, taux de pertes des matériaux | Seule source de rendements réels ; c'est aussi le format de référence |
| `Construction Schedule data set` (PDF, tours de 11 à 19 étages) | Écartée de l'entraînement ; listée dans la feuille Sources | Hors domaine (maisons de 1 à 5 niveaux) |
| Nomenclatures de matériaux IBC 2021 (8 à 18 étages) | Écartée ; listée | Hors domaine |
| `ConstructionData.csv`, `sampleProject.csv` (marchés routiers) | Écartées ; listées | Hors domaine |
| `construction_estimates.csv` | Écartée ; listée | Aucune caractéristique du bâtiment : rien à donner en entrée à ML01 |
| `construction_spending.csv` (États-Unis) | Écartée ; listée | Agrégat national mensuel, pas une observation par projet |
| Article RASMI (`s41597-024-03190-7.pdf`) | Citée comme référence de plausibilité pour ML03 | Seul l'article est présent ; ses données ne sont pas dans `MLdata/` |
| `DBMS.accdb`, fichiers `.dyn` | Non lues | Pas d'outil Access sur le poste ; les `.dyn` sont des scripts Dynamo (BIM), pas des données |

## Corrections prévues, avec leur motif

| Code | Règle | Motif |
|---|---|---|
| C01 | Postes mesurés en m² (carrelage, toiture, enduit, peinture, maçonnerie, étanchéité, menuiseries en m²) : quantité ÷ 10,7639 | Les ratios observés (environ 10 m² de carrelage et 10 m² de toiture par m² construit) correspondent à des surfaces en pieds carrés traitées comme des m². Après correction : environ 0,93 m²/m², ce qui est plausible. Les postes en m³ et en kg sont plausibles et ne sont pas touchés |
| C02 | Surface en `sqft` convertie en m² (× 0,092903) | Unité du cahier |
| C03 | Maisons de plus de 5 niveaux exclues | Une maison individuelle de 6 à 15 niveaux est incohérente ; c'est aussi la borne du domaine de l'application (1 à 5 niveaux) |
| C04 | Postes non résidentiels retirés des maisons (transformateur, groupe électrogène, éclairage de rue, alarme incendie, chemins de câbles, câbles armés de forte section…) ; coût total recalculé, avec l'original conservé dans une autre colonne | Équipements d'immeuble ou d'usine : ils gonflent la cible ML01 |
| C05 | Lignes sans prix (391) : quantité gardée, montant non imputé, marquées | Inventer un prix fausserait la cible |
| C06 | Durée manquante (15 projets) : laissée vide, ligne exclue de ML02 seulement | Pas d'imputation de la cible |
| C07 | Toiture limitée à l'emprise du bâtiment (surface ÷ niveaux) × 1,15 (débords) | Le jeu source ignore le nombre de niveaux pour la toiture |

Constat sans correction possible, écrit dans le journal et sur la feuille ML02 : **la durée n'a aucun lien avec la surface ou les niveaux** (corrélation 0,04 et 0,12). La cible ML02 de cette source n'est pas apprenable. Elle est fournie, mais marquée comme telle.

Constat général : les calculs sont exacts au centime et des équipements d'immeuble figurent dans les maisons. **La source indienne est vraisemblablement synthétique.** Sa provenance reste donc `public` (et non « réel »), avec une note.

## Approches considérées

- **A. Classeur complet au format de référence, étapes et tâches déduites des métrés, provenance étiquetée.** **Retenue par l'utilisateur**, avec en plus une feuille par modèle.
- B. Seulement les projets et les matériaux : rien pour ML04 et ML05.
- C. Audit de compatibilité sans jeu fusionné.

## Structure du classeur

Feuilles communes, inspirées du classeur de référence :

1. **Lisez-moi** : objet, avertissement (« données non malgaches, en partie dérivées ou synthétiques : un modèle entraîné dessus ne doit pas être déployé comme opérationnel, §35 »), mode de régénération.
2. **Définition des variables** : type (identifiant, entrée, cible, paramètre), nom, unité, description, modèles concernés. Équivalent de la feuille « הגדרת משתנים ».
3. **Paramètres** : taux de change INR→MGA (avec source et date), coefficient sqft→m², taux de pertes, horaire journalier (8 h), graine aléatoire du découpage.
4. **Sources** : la table ci-dessus.
5. **Corrections** : le journal (code, règle, motif, lignes touchées, exemple avant/après).
6. **Catalogue des tâches** : T01 à T12 (§25) et correspondance avec les sous-catégories et articles des métrés.
7. **Rendements** : catégorie, sous-tâche, effectif, rendement, unité, provenance. Les rendements de l'enduit viennent du classeur israélien ; les autres sont des hypothèses `synthetique` à valider par un ingénieur.
8. **Matériaux** : matériau, unité, conditionnement, taux de pertes, coefficients de conversion (par exemple ciment par m³ de béton dosé). Modèle de la feuille « חומרים - אחסון ».
9. **Projets** : une ligne par maison retenue.
10. **Étapes** : E01 à E06 par projet.
11. **Tâches** : par projet, sur le modèle de la feuille « מחשבון כ״א ». Colonnes : étape, code activité, catégorie T, quantité, unité, durée, prédécesseur, relation (`FS`, `FS+n`), dates au plus tôt et au plus tard, marge, tâche critique, ouvriers.

Puis **une feuille par modèle**, chacune réduite aux colonnes d'entrée du cahier, à la cible, à la provenance et au découpage :

| Feuille | Grain | Entrées (§19–§24, celles qui sont disponibles) | Cible |
|---|---|---|---|
| ML01 | projet | surface, niveaux, type, ville/région, année, indice des prix | coût total (MGA, et INR d'origine) |
| ML02 | projet | surface, niveaux, type, mois de démarrage | durée (mois) — marquée « non apprenable » |
| ML03 | projet | surface, niveaux, longueur et largeur estimées, toiture | 10 matériaux du §21 (ciment, sable, gravier, acier, briques, bois, carrelage, peinture, couverture, eau) |
| ML04 | étape | catégorie E, surface, niveaux, quantité de travaux | durée de l'étape (jours, calculée par CPM sur ses tâches) |
| ML05 | tâche | `task_type`, `work_quantity`, `work_unit`, dimensions disponibles, `material_type` | durée (heures) |
| ML06 | tâche | catégorie, quantité, unité, type de matériau, dosage | quantités de matériaux |

Une colonne `split` (`train`, `validation` ou `test`, en proportions 70/15/15) est attribuée **par projet**, avec une graine fixe, et reprise sur toutes les feuilles.

## Dossiers par modèle

Chaque modèle a son dossier, nommé comme au §30, avec le même contenu que sa feuille du classeur, déjà découpé :

```text
ml/data/processed/
├── IOLTY_ML_datasets.xlsx            # classeur complet (feuilles communes + ML01…ML06)
├── construction_projects.csv         # §27
├── construction_stages.csv
├── construction_tasks.csv
├── ml01_budget/
│   ├── train.csv
│   ├── validation.csv
│   ├── test.csv
│   ├── ml01_budget.xlsx              # les 3 ensembles en feuilles + variables + limites
│   └── README.md                     # entrées, cible, unités, provenance, effectifs, limites
├── ml02_project_duration/            # même structure (README : cible « non apprenable »)
├── ml03_project_materials/
├── ml04_stage_duration/
├── ml05_task_duration/
└── ml06_task_materials/
```

- Les trois ensembles d'un modèle reprennent le découpage par projet commun à tous les modèles : un projet est dans le même ensemble partout.
- Le `README.md` de chaque dossier est généré (nombre de lignes par ensemble, part de chaque provenance, corrections qui touchent ce modèle).

Les entrées du cahier qui n'existent dans aucune source (nature du sol, pente, fondation, accessibilité…) figurent dans la Définition des variables avec la mention « absente des sources ». Elles ne sont jamais inventées.

## Règles de dérivation

- **Tâches** : chaque article de métré est rattaché à une catégorie T01–T12 par une table de correspondance explicite. Les articles sans correspondance sont listés et exclus des tâches, mais gardés dans les projets.
- **Durée d'une tâche (heures)** = quantité ÷ rendement horaire de l'équipe. Provenance `derive` si le rendement est réel (enduit), `synthetique` sinon.
- **Ouvriers** : effectif de la sous-tâche, tiré de la feuille Rendements.
- **Dépendances** : enchaînement type d'une maison, en Fin-Début (§5.8 C) : terrassement → fouilles → béton de fondation → maçonnerie → toiture → enduit → carrelage et peinture… Le décalage `FS+n` est repris de la référence quand il a un sens (séchage d'enduit).
- **CPM** : passes avant et arrière, marge totale, tâches critiques ; étape = enveloppe de ses tâches.
- **Matériaux (ML03, ML06)** : quantités de base (m³ de béton, m² de maçonnerie…) × coefficients de la feuille Matériaux × (1 + taux de pertes). Provenance `derive`.
- **Monnaie** : la colonne INR d'origine est gardée ; la colonne MGA = INR × taux de la feuille Paramètres. Le taux est relevé à la génération, avec sa source et sa date. La conversion ne corrige pas les écarts de prix entre l'Inde et Madagascar, et c'est écrit.

## Réalisation

- Emplacement, conforme au §30 : `ml/` à la racine.
  - `ml/src/preprocessing/` : chargement et corrections C01–C07.
  - `ml/src/features/` : catalogue, rendements et dérivations.
  - `ml/src/planning_cpm.py` : CPM.
  - `ml/src/build_datasets.py` : point d'entrée.
  - `ml/tests/` : tests pytest (corrections, conversion d'unités, CPM, absence de dépendance circulaire, découpage par projet sans fuite).
  - `ml/data/processed/` : classeur et CSV générés.
  - `ml/README.md`.
- Dépendances isolées dans `ml/requirements.txt` (pandas, openpyxl, pytest), sans rien ajouter au backend.
- **Les fichiers bruts ne sont pas commités** : `MLdata/` et `ml/data/raw/` vont dans `.gitignore`, car leurs licences ne sont pas vérifiées. Le script lit `MLdata/` directement.
- Les sorties générées sont commitées pour pouvoir être consultées, et régénérables par `make ml-data`.

## Laissé au réalisateur

- La table de correspondance exacte entre articles de métrés et catégories T01–T12, et la liste des postes non résidentiels (C04). Elles sont publiées dans le classeur, donc relisibles.
- Les valeurs des rendements et coefficients synthétiques : des ordres de grandeur courants, chacun marqué `synthetique — à valider`.
- La mise en forme du classeur : en-têtes figés, filtres, largeurs de colonnes, couleur selon la provenance.

## Décisions prises par Claude, à vérifier

- Seuil de 5 niveaux (C03), aligné sur l'application.
- Retrait des postes non résidentiels (C04), avec le coût d'origine conservé.
- Taux de change relevé à la génération plutôt que fixé à la main.
- Fichiers bruts hors de Git.

# Jeux de données d'entraînement ML01–ML06 — plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** Générer, à partir de `MLdata/`, un classeur au format *Fully integrated construction planning*, les 3 CSV du §27 et un dossier de données d'entraînement par modèle (ML01–ML06), avec chaque correction motivée et chaque ligne étiquetée par sa provenance.

**Architecture :** Un paquet Python autonome dans `ml/`, séparé du backend. Les sources sont lues directement dans les `.zip` de `MLdata/`. La chaîne est la suivante : chargement → corrections C01–C07 → correspondance avec le catalogue T01–T12 → dérivation des tâches et des étapes → CPM → tables par modèle → découpage par projet → écriture.

**Tech Stack :** Python 3.12, pandas, openpyxl, pytest.

**Spec :** `docs/superpowers/specs/2026-12-06-jeux-donnees-ml-design.md`

## Global Constraints

- Tout se trouve dans `ml/`. Le backend et le frontend ne sont pas modifiés. Les dépendances sont dans `ml/requirements.txt` uniquement.
- `MLdata/` et `ml/data/raw/` sont ajoutés au `.gitignore`. Aucun fichier brut n'est commité.
- La provenance de chaque ligne vaut exactement l'une de ces valeurs : `public`, `corrige`, `derive`, `synthetique`.
- Constantes : `SQFT_TO_M2 = 0.092903` ; `SQM_PER_SQFT_ERROR = 10.7639` ; `MAX_LEVELS = 5` ; `ROOF_OVERHANG = 1.15` ; `HOURS_PER_DAY = 8` ; `SPLIT = (0.70, 0.15, 0.15)` ; `SEED = 2026`.
- Le découpage `train`/`validation`/`test` se fait **par projet**, et il est identique sur toutes les feuilles et dans tous les dossiers.
- Les noms de dossiers suivent le §30 : `ml01_budget`, `ml02_project_duration`, `ml03_project_materials`, `ml04_stage_duration`, `ml05_task_duration`, `ml06_task_materials`.
- On n'invente aucune entrée absente des sources : elle figure dans « Définition des variables » avec la mention `absente des sources`.
- La cible ML02 porte `cible_apprenable = False`, et son README le dit.
- Taux INR→MGA : obligatoire en ligne de commande (`--inr-mga`, `--rate-source`, `--rate-date`). La colonne INR d'origine est toujours conservée.
- Textes du classeur et des README en français.
- La génération est déterministe : deux exécutions donnent des CSV identiques octet pour octet.

## Review Focus

1. **Projet sans article rattaché à une catégorie T** (par exemple aucun poste électrique) : il reste dans ML01–ML03, et le CPM saute les tâches absentes en héritant de leurs prédécesseurs. Test : `test_cpm_skips_missing_tasks` (tâche 3).
2. **Lignes sans prix (C05)** : elles ne comptent ni dans le coût ML01 ni dans le coût d'origine recalculé, mais leur quantité sert aux matériaux. Test : `test_unpriced_lines_excluded_from_cost` (tâche 1).
3. **Découpage stable** : le même projet tombe dans le même ensemble pour ML01 et ML05, et d'une exécution à l'autre. Test : `test_split_consistent_across_models` (tâche 4).
4. **Article inconnu des tables de correspondance** (une source future) : il est listé dans la feuille « Articles non rattachés », pas perdu. Test : `test_unmapped_items_reported` (tâche 2).
5. **Régénération** : deux exécutions donnent les mêmes CSV. Test : `test_build_is_deterministic` (tâche 5).

---

### Task 1 : Paquet `ml/`, chargement des sources et corrections C01–C07

**Files :**
- Create : `ml/pyproject.toml` (pytest : `pythonpath = ["src"]`, `testpaths = ["tests"]`), `ml/requirements.txt` (`pandas>=2.2`, `openpyxl>=3.1`, `pytest>=8`), `ml/README.md`
- Create : `ml/src/preprocessing/__init__.py`, `ml/src/preprocessing/sources.py`, `ml/src/preprocessing/corrections.py`
- Create : `ml/tests/conftest.py` (petites tables de projets et de lignes construites en mémoire, au format des CSV `boq_*`)
- Test : `ml/tests/test_corrections.py`
- Modify : `.gitignore` (ajouter `MLdata/`, `ml/data/raw/`, `ml/.venv/`)

**Interfaces :**
- Produces :
  - `load_boq(mldata: Path) -> tuple[pd.DataFrame, pd.DataFrame]` lit `boq_projects.csv` et `boq_line_items.csv` dans `MLdata/archive(3).zip` avec `zipfile`.
  - `load_plaster_rates(mldata: Path) -> pd.DataFrame` lit la feuille `תתי מלאכות - טיח` de `Scheduling - truck cranes.xlsx`, dans `MLdata/Fully integrated construction planning.zip`. Colonnes : `subtask` (traduite en français dans une table fixe), `crew: int`, `rate_m2_per_hour: float`.
  - `@dataclass(frozen=True) Correction(code: str, rule: str, motive: str, rows: int, before: str, after: str)`.
  - `correct(projects, items) -> tuple[pd.DataFrame, pd.DataFrame, list[Correction]]`. Il ne garde que `building_type == "Residential - Independent House"`. Il ajoute aux projets `surface_m2`, `cost_inr_original`, `cost_inr`, `provenance` ; aux lignes `quantity_original`, `priced: bool`, `residential: bool`, `provenance`.
  - `NON_RESIDENTIAL: frozenset[tuple[str, str]]` : couples (sous-catégorie, article ou `"*"`). Valeur de départ : `("Transformer","*")`, `("DG Set","*")`, `("Cable Trays","*")`, `("Fire Safety Electrical","*")`, `("Lighting","LED street/flood light 50W")`, `("Lighting","Emergency exit light")`, `("Cables","*")`, `("Switchgear","Main LT panel (custom)")`, `("Switchgear","MCCB panel 200A")`, `("Pumps","*")`. L'exécutant affiche la liste complète des articles des maisons et la complète. Chaque ajout doit être justifié dans `motive`.

- [ ] **Step 1 : Écrire les tests qui échouent** dans `ml/tests/test_corrections.py` :
  - `test_c01_divides_sqm_quantities_only` : une ligne `sqm` de 1076.39 devient 100.0 et passe en `corrige` ; une ligne `cum` de 5.0 reste 5.0 et `public`.
  - `test_c02_surface_in_m2` : 1000 sqft donne `surface_m2 == 92.903`.
  - `test_c03_excludes_more_than_five_levels` : des maisons de 5 et de 6 niveaux, seule celle à 5 niveaux reste. La correction `C03` a `rows == 1`.
  - `test_c04_removes_non_residential_and_keeps_original_cost` : une ligne Transformer donne `residential == False`, `cost_inr < cost_inr_original`.
  - `test_unpriced_lines_excluded_from_cost` : une ligne avec `rate_per_unit_inr` NaN donne `priced == False`, n'est pas comptée dans `cost_inr`, et sa quantité est conservée.
  - `test_c06_missing_duration_kept_as_nan`.
  - `test_c07_roof_capped_to_footprint` : surface de 200 m², 2 niveaux, toiture corrigée de 400 m² ramenée à `100 * 1.15`.
  - `test_every_correction_has_motive_and_example` : chaque élément de la liste a `motive`, `before` et `after` non vides, et son code est dans `C01`…`C07`.
- [ ] **Step 2 : Lancer les tests** : `cd ml && python -m pytest tests/test_corrections.py -v`. Résultat attendu : échec à l'import.
- [ ] **Step 3 : Implémenter** `sources.py` et `corrections.py`. Ordre : C02 → C03 → C01 → C07 → C04 → C05 → C06. C07 s'applique aux lignes `Roofing` en `sqm`, après C01.
- [ ] **Step 4 : Relancer** la même commande. Résultat attendu : tous les tests réussissent. Ensuite, avec les vraies données : `python -c "from pathlib import Path; from preprocessing.sources import load_boq; from preprocessing.corrections import correct; p,i=load_boq(Path('../MLdata')); p2,i2,c=correct(p,i); print(len(p2), [(x.code,x.rows) for x in c])"`. Résultat attendu : 60 projets (101 maisons moins 41 de plus de 5 niveaux).
- [ ] **Step 5 : Commit** `feat(ml): chargement des sources et corrections motivées C01–C07`.

### Task 2 : Catalogue T01–T12, rendements et coefficients des matériaux

**Files :**
- Create : `ml/src/features/__init__.py`, `ml/src/features/catalog.py`, `ml/src/features/reference.py`
- Test : `ml/tests/test_catalog.py`

**Interfaces :**
- Consumes : la table des lignes corrigées (tâche 1) et `load_plaster_rates`.
- Produces :
  - `TASK_CATALOG: dict[str, TaskCategory]`. `TaskCategory(code, name, unit, required: tuple[str,...], optional: tuple[str,...], models: tuple[str,...])`. Les codes, noms et unités sont ceux du §25 : T01 Terrassement m³ … T12 Pose de toiture m².
  - `map_items(items) -> pd.DataFrame` ajoute `task_code: str | None` et `stage_code: str | None`. Correspondance :
    - Earthwork « Excavation » → T02/E02 ; « Backfilling » → T01/E02.
    - Concrete « PCC » et « footings » → T03/E02 ; les autres RCC → T03/E03.
    - Reinforcement → T05/E03 ; Masonry → T04/E03 ; Roofing → T12/E03.
    - Plastering → T09/E04 ; lignes `nos` de Sockets and Switches et de Lighting → T10/E04 ; lignes `meter` de Water Supply et de Drainage → T11/E04.
    - Flooring → T07/E05 ; Painting → T08/E05.
    - T06 Coffrage n'est pas un article. Il est dérivé dans la tâche 3 : volume RCC × `FORMWORK_M2_PER_M3`.
  - `unmapped_items(items) -> pd.DataFrame` : articles distincts sans `task_code`, avec leur nombre de lignes.
  - `RATES: pd.DataFrame` : colonnes `task_code, crew, rate_per_hour, unit, provenance, source`. Pour T09, le rendement vient de `load_plaster_rates` : `1 / Σ(1/rate)` sur les sous-tâches, provenance `derive`, source = le classeur israélien. Les autres catégories ont des valeurs choisies par l'exécutant, provenance `synthetique`, source `"hypothèse — à valider par un ingénieur"`.
  - `MATERIALS: pd.DataFrame` : `material, unit, packaging, waste_rate`. Ce sont les 10 matériaux du §21 : Ciment kg, Sable m³, Gravier m³, Acier kg, Briques unité, Bois m³, Carrelage m², Peinture L, Couverture m², Eau L.
  - `CONSUMPTION: pd.DataFrame` : `task_code, base_unit, material, per_unit, provenance`. C'est la quantité de matériau par unité de travaux, par exemple pour T03 : ciment, sable, gravier, eau par m³ de béton.
  - `FORMWORK_M2_PER_M3: float`, provenance `synthetique`.

- [ ] **Step 1 : Tests qui échouent** :
  - `test_catalog_matches_spec_codes` : les clés valent `T01`…`T12`, et `TASK_CATALOG["T09"].unit == "m²"`.
  - `test_known_items_mapped` : « Internal cement plaster 12mm » donne `("T09","E04")` ; « Excavation for foundation » donne `("T02","E02")`.
  - `test_unmapped_items_reported` : un article inventé se retrouve dans `unmapped_items`.
  - `test_plaster_rate_from_reference` : avec les rendements 20, 40, 10, 10, 20, 40, on obtient `rate_per_hour ≈ 1/0.35` pour T09, provenance `derive`.
  - `test_every_rate_and_consumption_has_provenance` : toutes les valeurs sont dans l'ensemble autorisé, et aucune `source` n'est vide.
  - `test_ten_materials_of_spec`.
- [ ] **Step 2 : Lancer** `python -m pytest tests/test_catalog.py -v`. Résultat attendu : échec.
- [ ] **Step 3 : Implémenter** `catalog.py` et `reference.py`.
- [ ] **Step 4 : Relancer**. Résultat attendu : tous les tests réussissent. Afficher `unmapped_items` sur les vraies données et vérifier qu'aucun article de gros œuvre ou de second œuvre n'y figure par erreur.
- [ ] **Step 5 : Commit** `feat(ml): catalogue des tâches, rendements et coefficients de matériaux`.

### Task 3 : Dérivation des tâches et des étapes, CPM

**Files :**
- Create : `ml/src/planning_cpm.py`, `ml/src/features/derive.py`
- Test : `ml/tests/test_cpm.py`, `ml/tests/test_derive.py`

**Interfaces :**
- Consumes : `map_items`, `RATES`, `CONSUMPTION`, `MATERIALS`, `FORMWORK_M2_PER_M3`.
- Produces :
  - `@dataclass Activity(id: str, duration_days: float, predecessors: list[tuple[str, int]])` : un couple (identifiant, décalage en jours), relation Fin-Début.
  - `class CycleError(ValueError)`.
  - `schedule(activities: list[Activity]) -> pd.DataFrame` renvoie `id, es, ef, ls, lf, total_float, critical`. Il lève `CycleError` sur un cycle et `ValueError` sur un prédécesseur inconnu.
  - `SEQUENCE: list[tuple[str, list[tuple[str,int]]]]` : enchaînement type, sur des identifiants `"<stage>-<task>"`.
    - `E02-T02` → `E02-T03` → `E02-T01` → `E03-T06` → `E03-T05` → `E03-T03` → `E03-T04` → `E03-T12`.
    - `E04-T10` et `E04-T11` après `E03-T04`.
    - `E04-T09` après `E04-T10` et `E04-T11`.
    - `E05-T07` après `E04-T09` avec un décalage de 3 (`FS+3`, séchage de l'enduit, d'après la référence).
    - `E05-T08` après `E05-T07`.
  - `derive_tasks(mapped_items, projects) -> pd.DataFrame` : une ligne par (projet, activité). Colonnes : `project_id, stage_code, activity_id, task_code, work_quantity, work_unit, material_type, duration_hours, duration_days, workers, predecessor, relation, es, ef, ls, lf, total_float, critical, provenance`. Calcul de la durée : `duration_hours = work_quantity / rate_per_hour`, puis `duration_days = ceil(duration_hours / (crew * HOURS_PER_DAY))`. Une activité absente transmet ses prédécesseurs à ses successeurs.
  - `derive_stages(tasks) -> pd.DataFrame` : `project_id, stage_code, work_quantity_total, duration_days (= max ef − min es), provenance`. E01 et E06 n'ont aucune tâche dans les sources : ils sont absents, et le README de ML04 le dit.
  - `task_materials(tasks) -> pd.DataFrame` : `project_id, activity_id, material, quantity` (pertes incluses), provenance `derive`.

- [ ] **Step 1 : Tests qui échouent** :
  - `test_cpm_chain_with_lag` : A(2) → B(1, FS+3) → C(2) donne `es` = 0, 5, 6, `ef` final 8, toutes les activités critiques.
  - `test_cpm_parallel_float` : A(4) et B(1), toutes deux avant C, donne une marge de 3 pour B et 0 pour A.
  - `test_cpm_rejects_cycle` : A→B→A lève `CycleError`.
  - `test_cpm_rejects_unknown_predecessor`.
  - `test_cpm_skips_missing_tasks` : un projet sans `E04-T10` ni `E04-T11` donne `E04-T09` qui dépend de `E03-T04`.
  - `test_task_duration_from_rate` : 100 m² de T09 au rendement de la référence donne `duration_hours == 35.0`.
  - `test_stage_duration_is_envelope`.
  - `test_task_materials_include_waste`.
- [ ] **Step 2 : Lancer** `python -m pytest tests/test_cpm.py tests/test_derive.py -v`. Résultat attendu : échec.
- [ ] **Step 3 : Implémenter**. `schedule` utilise un tri topologique de Kahn : passe avant `es = max(ef_pred + lag)`, passe arrière `lf = min(ls_succ − lag)`.
- [ ] **Step 4 : Relancer**. Résultat attendu : tous les tests réussissent.
- [ ] **Step 5 : Commit** `feat(ml): dérivation des tâches et étapes, planification CPM`.

### Task 4 : Tables ML01–ML06 et découpage par projet

**Files :**
- Create : `ml/src/features/datasets.py`
- Test : `ml/tests/test_datasets.py`

**Interfaces :**
- Consumes : les sorties des tâches 1 à 3.
- Produces :
  - `assign_split(project_ids: Iterable[str], seed: int = 2026) -> dict[str, str]` : on mélange la liste triée avec `random.Random(seed)`, puis on découpe en 70/15/15.
  - `MODEL_FOLDERS: dict[str, str]` : `{"ML01": "ml01_budget", …}`.
  - `build_model_tables(projects, tasks, stages, task_mats, inr_mga: float) -> dict[str, pd.DataFrame]` : clés `ML01`…`ML06`. Chaque table a `id`, les entrées, la ou les cibles, `provenance` et `split`.
    - ML01 : cibles `cost_mga` et `cost_inr`.
    - ML02 : cible `duration_months` et colonne `cible_apprenable = False` ; les lignes sans durée sont exclues.
    - ML03 : une colonne par matériau du §21, agrégée depuis `task_mats`.
    - ML04 : une ligne par étape.
    - ML05 : colonnes du §23 (`task_type`, `work_quantity`, `work_unit`, `material_type`, `work_area`, `work_volume` si l'unité les donne) et cible `duration_hours`.
    - ML06 : une ligne par tâche, une colonne par matériau.
  - `VARIABLES: pd.DataFrame` : `type, name, unit, description, models, available` ; toutes les entrées des §19–§24, avec `available = "absente des sources"` quand c'est le cas.

- [ ] **Step 1 : Tests qui échouent** :
  - `test_split_proportions_and_determinism` : 100 identifiants donnent 70, 15 et 15, et deux appels donnent le même résultat.
  - `test_split_consistent_across_models` : pour chaque projet, la valeur `split` est la même dans ML01 et dans toutes les lignes de ML05.
  - `test_ml01_cost_conversion` : `cost_mga == cost_inr * inr_mga`.
  - `test_ml02_marked_not_learnable`.
  - `test_ml03_has_ten_material_targets_nonnegative`.
  - `test_variables_cover_spec_inputs` : `nature_sol` et `pente` sont présentes, avec `available == "absente des sources"`.
- [ ] **Step 2 : Lancer** `python -m pytest tests/test_datasets.py -v`. Résultat attendu : échec.
- [ ] **Step 3 : Implémenter** `datasets.py`.
- [ ] **Step 4 : Relancer**. Résultat attendu : tous les tests réussissent.
- [ ] **Step 5 : Commit** `feat(ml): tables d'entraînement ML01–ML06 et découpage par projet`.

### Task 5 : Écriture (classeur, CSV, dossiers par modèle), point d'entrée et génération

**Files :**
- Create : `ml/src/output/__init__.py`, `ml/src/output/writers.py`, `ml/src/build_datasets.py`
- Test : `ml/tests/test_build.py`
- Modify : `Makefile` (cibles `ml-test` et `ml-data` ; `ml-data` prend `INR_MGA`, `RATE_SOURCE`, `RATE_DATE`)
- Generate et commit : `ml/data/processed/**`

**Interfaces :**
- Consumes : tout ce qui précède.
- Produces :
  - `write_workbook(path: Path, sheets: dict[str, pd.DataFrame]) -> None` : en-têtes figés, filtres automatiques, largeurs de colonnes ; remplissage de la colonne `provenance` selon sa valeur (`public` sans couleur, `corrige` jaune, `derive` bleu, `synthetique` orange).
  - `write_model_folder(name: str, table: pd.DataFrame, variables: pd.DataFrame, corrections: list[Correction], out: Path) -> None` : crée `train.csv`, `validation.csv`, `test.csv`, `<name>.xlsx` (feuilles train, validation, test, variables, limites) et `README.md` (entrées, cible, unités, effectifs par ensemble, part de chaque provenance, corrections concernées, avertissement §35).
  - `main(argv: list[str] | None = None) -> int` dans `build_datasets.py` ; arguments `--mldata`, `--out`, `--inr-mga`, `--rate-source`, `--rate-date`. CSV en UTF-8, séparateur `,`, ordre stable des lignes (tri par `id`).
  - Feuilles du classeur, dans l'ordre : Lisez-moi, Définition des variables, Paramètres, Sources, Corrections, Catalogue des tâches, Rendements, Matériaux, Articles non rattachés, Projets, Étapes, Tâches, ML01 à ML06.

- [ ] **Step 1 : Tests qui échouent**, sur les petites tables de `conftest.py` écrites dans `tmp_path` :
  - `test_model_folders_created` : pour chacun des 6 dossiers, `train.csv`, `validation.csv`, `test.csv`, le `.xlsx` et `README.md` existent.
  - `test_workbook_sheet_order` : vérifié avec openpyxl.
  - `test_readme_mentions_provenance_and_warning`.
  - `test_build_is_deterministic` : deux exécutions de `main` donnent des CSV identiques.
  - `test_missing_rate_argument_fails` : sans `--inr-mga`, le code de sortie est différent de 0.
- [ ] **Step 2 : Lancer** `python -m pytest tests/test_build.py -v`. Résultat attendu : échec.
- [ ] **Step 3 : Implémenter** `writers.py`, `build_datasets.py` et les cibles du Makefile.
- [ ] **Step 4 : Relancer toute la suite** : `make ml-test`. Résultat attendu : tous les tests réussissent.
- [ ] **Step 5 : Relever le taux INR→MGA du jour** auprès d'une source publique (banque centrale ou convertisseur reconnu), puis lancer `make ml-data INR_MGA=<taux> RATE_SOURCE="<source>" RATE_DATE=2026-12-06`. Résultat attendu :
  - les 6 dossiers et le classeur existent ;
  - ML01 compte 60 lignes ;
  - le classeur s'ouvre (vérification avec openpyxl).
  - Lire un README de dossier et vérifier ses effectifs à la main.
- [ ] **Step 6 : Documentation** : compléter `ml/README.md` (régénération, structure, limites). Ajouter une ligne dans le tableau Documentation du `README.md` racine.
- [ ] **Step 7 : Commit** `feat(ml): classeur, CSV et dossiers d'entraînement par modèle`. Il contient le code, les sorties générées, le Makefile et les docs, **sans** `MLdata/`.

# V03 — Expérimentation PyTorch

## Entraînement intégral sur simulations — dernière expérience

```bash
ml/.venv/bin/python ml/src/pytorch_synthetic.py --output models/v3_models/runs/synthetique_integral
```

Depuis la racine, choisir un dossier de sortie **neuf** pour chaque calcul. Prérequis :
`ml/.venv` avec PyTorch CPU 2.8.0, pandas et openpyxl, et `backend/.venv` avec scikit-learn
1.10.0 pour évaluer les six `.joblib` historiques sans les modifier.

Le script lit les six feuilles du classeur `MLdata/v02/IOLTY_ML_datasets.xlsx`,
complétées par les budgets et les tâches d’origine synthétique disponibles dans les CSV V02
mais absents des feuilles ML01 et ML05. Les CSV externes repris dans le classeur ne sont pas
concaténés une deuxième fois. Les fichiers sans indicateur d’origine fiable, les durées de projet
nulles et les projets sans cible exploitable ne servent pas à l’apprentissage.

- Réserver 15 % des projets synthétiques pour choisir les variables et la durée d’apprentissage
  (ML01–ML04), ou la moyenne contre la médiane des rendements unitaires par combinaison
  d’ouvrage (ML05–ML06, ajustement direct de tenseurs PyTorch, sans réseau neuronal).
- Choisir la plus petite WAPE moyenne par cible. Les résultats par générateur sont dans
  `candidats.*.par_source` de `evaluation.json`. Ils décrivent la sélection, pas un test final.
- Repartir de zéro avec les paramètres retenus sur **toutes** les simulations admissibles.
  Enregistrer les six `.pt` et contrôler l’identité des sorties après rechargement.
- Évaluer séparément les devis V01, les devis V02, les plannings prévisionnels et les cibles
  dérivées par pays. Conserver les comparaisons dans `mlXX/comparaison.csv`. Les données non
  simulées ne participent ni au choix des réglages ni à la normalisation. Des projets V02 ont
  néanmoins servi à construire les simulations : ces tests ne garantissent pas l’indépendance
  des sources. Ne pas traiter les cibles dérivées comme des observations de chantier.

Pour recharger un modèle depuis Python, ajouter `ml/src` au chemin d’import puis utiliser
`pytorch_synthetic.predict(path, rows)` avec un `Path` et un DataFrame des mêmes champs d’entrée
que l’entraînement. Les modèles de tâches refusent une combinaison d’ouvrage inconnue.

## Utiliser les modèles dans IOLTY

L’API utilise les six exports `models/ml_complet/v03/ML01.npz` à `ML06.npz` (ou le sous-dossier
`v03/` de `ML_MODELS_DIR`). Aucun `.pt`, fichier source de chantier ou paquet PyTorch n’est
nécessaire sur le serveur. `backend/app/ai/v03_runtime.py` applique les poids avec NumPy.

Pour reproduire les exports depuis `runs/synthetique_integral`, lancer depuis la racine
`ml/.venv/bin/python ml/src/export_v03.py` **uniquement si la destination n’existe pas**.
Pour tester une nouvelle version séparément, appeler `export_v03.export(source, dest)` avec deux
`Path` et une destination neuve. Les six tests `ml/tests/test_v03_export.py` comparent les fichiers
déployés aux poids locaux de `synthetique_integral` si disponibles. Depuis `backend/`,
`.venv/bin/python -m app.ai.check_models` vérifie le chargement et le calcul sans base de données.

- Sur `/simulation` et `/simulation/ia`, cocher « Comparer avec V03 » avant d’estimer.
  `POST /ai/project` et `POST /ai/simulation` acceptent `?compare_v03=true`. L’objet `v03`
  contient un budget, une durée en mois et dix quantités indépendantes du bon de commande.
  Les contrôles documentaires ne montrent pas de gain fiable sur le budget ou le délai.
- Dans Projet → Planning, choisir V03 dans le formulaire d’étape ou de tâche. Le champ `engine`
  vaut `legacy` par défaut ou `v03` dans les entrées de `/ai/stage`, `/ai/task` et les paramètres
  des estimations du projet. L’historique identifie les exports par empreinte. Aucune application
  automatique. Pour T03 en E03, V03 couvre uniquement le béton armé M25.
- Un export demandé absent ou illisible entraîne `503 model_unavailable`, sans substitution.

## Ancienne expérience V03 équilibrée

**Points d’entrée :** `ml/src/pytorch_v03_data.py` pour les devis ML01 et
`ml/src/pytorch_v03_benchmark.py` pour entraîner et comparer les six modules.
Les anciens scripts de ce dossier et les premiers scripts de `MLdata/V03_datasets/` sont
les brouillons, pas la chaîne d’entraînement. Ces anciens poids ne sont pas utilisés dans l’application.

## Préparer et entraîner le budget ML01

Depuis la racine, dans l’environnement `ml/.venv` :

```bash
ml/.venv/bin/python -m pip --isolated install --index-url https://download.pytorch.org/whl/cpu 'torch==2.8.0+cpu'
ml/.venv/bin/python -I ml/src/pytorch_v03_data.py --output MLdata/V03_datasets/ml01_pilote
ml/.venv/bin/python -m pytest -q -rs ml/tests/test_pytorch_v03_training.py
ml/.venv/bin/python -I ml/src/pytorch_v03_train.py \
  --dataset MLdata/V03_datasets/ml01_pilote \
  --output models/v3_models/runs/ml01_pilote
```

Si le jeu `ml01_pilote` existe déjà, passer directement aux tests et à l’entraînement.
Pour régénérer, donner un **nouveau** dossier à `--output`. Pour lancer un nouvel entraînement,
choisir aussi un nouveau dossier de sortie. Ne pas versionner les jeux ni les poids.

Le modèle apprend le coût au m² à partir de la surface et du nombre de niveaux. Il restitue
le budget total en ariary. Le script sauvegarde `ml01_budget.pt` (poids + normalisation) et
`metriques.json` après vérification du rechargement. Le rapport compare le réseau au prix
au m² médian des devis d’entraînement, sur les devis et les simulations de test séparément.

## Entraîner et comparer ML01–ML06

Depuis la racine, après installation de PyTorch et génération du jeu ML01 :

```bash
ml/.venv/bin/python ml/src/pytorch_v03_benchmark.py \
  --output models/v3_models/runs/comparaison_v03
```

Le script requiert aussi `backend/.venv/bin/python` avec scikit-learn 1.10.0 pour
les anciennes prédictions. Choisir un dossier neuf à chaque exécution. Le rapport
`evaluation.json` sépare les provenances et donne la MAE, la WAPE (somme des erreurs
absolues / somme des cibles) et la MAPE sur les cibles strictement positives. Les
quantités inconnues sont ignorées, contrairement aux zéros explicitement mesurés
ou calculés. Les deux versions sont notées sur les mêmes lignes, en budget total,
mois, jours, heures totales ou quantité totale par matériau. Chaque sous-dossier
contient le fichier `.pt` et `comparaison.csv`. Les six `.joblib` historiques, pas
les variantes `complet`, `relationnel` ou v2, servent de références.

Les partitions V02 par projet sont conservées pour ML02–ML06. L’ancien entraînement
n’a pas de manifeste de provenance vérifié ligne à ligne : des lignes ou des sources
issues de la même famille de données peuvent lui être connues. C’est un benchmark
comparatif local, pas une validation indépendante sur des chantiers réels.

## Sources et limites de l’expérience équilibrée

- **ML01 :** devis résidentiels du classeur documentaire V01, en écartant les annonces,
  les lots manifestement partiels et les valeurs absentes. La présence d’un lien et de valeurs
  dans le classeur ne vaut pas validation du document original. Ce sont des montants de devis,
  pas des dépenses mesurées. Les simulations paramétriques proviennent du classeur V02.
  Regroupement des devis par URL normalisée et des simulations par projet ; 50/50 en nombre
  de lignes dans chaque partition. Des documents identiques sous des URL différentes peuvent
  échapper au filtre. Deux devis de test ne permettent pas une conclusion sur le terrain.
- **ML02 :** entraînement et validation sur simulations exclusivement, après exclusion des durées
  non apprenables. Deux prévisions documentaires sont évaluées à part et jamais utilisées pour ajuster V03.
- **ML03 :** métrés partiels et consommations dérivées, sans totaux validés de maisons.
- **ML04 :** durées d’étape calculées même pour des projets documentaires.
- **ML05–ML06 :** coefficients de barème et non mesures de chantier.

ML03 à ML06 utilisent un mélange 50/50 de lignes dérivées de projets non simulés et de lignes
simulées. Cela ne représente pas 50 % de cibles mesurées. Les effectifs et scores du benchmark figurent
dans `evaluation.json` ; l’audit strict des sources est dans `MLdata/V03_datasets/ml01_pilote/audit.json`.
Les valeurs manquantes ne sont pas remplacées par des cibles fictives. Le prototype ne doit
pas remplacer le budget de référence de l’application.

# Plan d’implémentation — Entraîner et comparer ML01–ML06

**Objectif :** enregistrer six points de contrôle PyTorch et comparer les prédictions aux six `.joblib` historiques sur les mêmes lignes et dans les mêmes unités.

**Architecture :** garder ML01 et ses données V01 ; reconstituer les partitions ML02–ML06 du classeur V02 dans `ml/src/pytorch_v03_benchmark.py`. Entraîner avec PyTorch depuis `ml/.venv` ; faire prédire les six modèles locaux versionnés dans `ml/src/pytorch_v03_legacy.py` avec l’environnement backend (scikit-learn 1.10.0).

**Spécification :** demande d’entraîner les six modèles et de les évaluer contre les anciens. Garder les différences de provenance visibles plutôt que d’appeler « réel » un résultat dérivé.

- [x] Tester la séparation par projet et l’équilibrage pour ML03 à ML06 ; garder ML02 exclusivement simulé à l’entraînement, et ses deux prévisions documentaires en contrôle séparé.
- [x] Tester le masque des matériaux manquants, les zéros des matériaux non utilisés, et le retour dans l’unité totale avant comparaison.
- [x] Enregistrer l’encodeur et les poids avec les métadonnées ; vérifier que chaque modèle rechargé reproduit les prédictions de test.
- [x] Mesurer MAE, MAPE sur cibles positives et WAPE par cible et provenance, avec le même masque pour les deux versions. Ne pas réappliquer l’inverse logarithmique des modèles joblib.
- [x] Exécuter le benchmark et les tests ML, puis documenter les scores et les limites des jeux de test et de la comparaison historique.

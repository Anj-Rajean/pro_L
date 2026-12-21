# Optimisation PyTorch et contrôles documentaires

**Objectif :** réentraîner ML01–ML06 sur toutes les simulations exploitables du jeu V02, sans les lignes documentaires, puis mesurer les écarts sur les sources non simulées disponibles. Cette demande remplace le mélange 50/50. Pas de changement dans l’API.

**Architecture :** `ml/src/pytorch_synthetic.py` complète les tables, choisit les réglages sur des groupes synthétiques et réajuste sur leur totalité. Les modèles historiques sont évalués dans l’environnement du backend avec l’adaptateur V03. Résultats et poids dans un nouveau dossier de `models/v3_models/runs`.

- [ ] Tester et implémenter le filtre de provenance, la couverture des exports et la séparation des projets. Ne pas confondre lignes documentaires et cibles mesurées.
- [ ] Comparer des configurations PyTorch sur validation synthétique par projet. Réajuster sur toutes les simulations valides ; contrôler le rechargement des poids et la conversion en valeurs totales.
- [ ] Évaluer les deux versions sur les mêmes devis et prévisions ; isoler les cibles calculées et les donneurs du générateur. Rapporter les statistiques de sélection par famille, sans appeler ces valeurs des tests hors échantillon du modèle final.
- [ ] Lancer les tests ML et vérifier les six fichiers sauvegardés et le rapport.

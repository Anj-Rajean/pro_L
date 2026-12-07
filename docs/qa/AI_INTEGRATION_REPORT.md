# Intégration de l'intelligence artificielle

**Aucun modèle réel n'est livré avec l'application, et aucun n'a été entraîné pendant l'audit.** Les tests automatisés entraînent un petit modèle sur des données inventées, dans la base de test seulement.

| Modèle | Statut | Ce qui existe |
|---|---|---|
| ML01 Budget global | BLOCKED | Calcul par règles ; régression facultative entraînée par l'administrateur |
| ML02 Durée globale | BLOCKED | Idem |
| ML03 Matériaux du projet | BLOCKED | Ratios du référentiel, pas d'apprentissage |
| ML04 Durée d'une étape | BLOCKED | — |
| ML05 Durée d'une tâche | BLOCKED | Durée saisie par l'ingénieur |
| ML06 Matériaux d'une tâche | BLOCKED | — |

| Situation | Statut | Résultat |
|---|---|---|
| Modèle absent ou désactivé | PASSED | Calcul par règles, méthode affichée |
| Paramètres vides, non numériques, incompatibles, mauvais nombre de variables | FIXED | Erreur 500 avant, calcul par règles maintenant (BUG-17) |
| Résultat négatif ou aberrant | PASSED | Écarté, calcul par règles |
| Modèle de test valide | PASSED | Utilisé et annoncé ; prouve le contrat, pas la qualité d'une IA |
| Application sans aucun modèle | PASSED | Tout le parcours Playwright s'exécute ainsi |

Les valeurs du référentiel sont des ordres de grandeur de démonstration, pas des prix vérifiés.

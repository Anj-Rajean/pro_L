# PostgreSQL

| Contrôle | Statut | Résultat |
|---|---|---|
| Données QA | PASSED | 43 comptes, 150 simulations, 60 demandes, 80 devis, 20 projets, 600 tâches, 800 dépendances, 1 500 matériaux, 3 000 saisies, 300 photos |
| Intégrité | PASSED | 8 contrôles SQL, 0 anomalie (`reports/seed.json`) |
| Écrans comparés à la base | PASSED | 156 comparaisons, 0 écart (`reports/tableaux-de-bord.txt`) |
| Montants | PASSED | 82 devis identiques entre l'API, la base et le PDF |
| Accès simultanés | PASSED | 8 acceptations d'un même devis : 1 acceptée, 1 projet |
| Migrations | PASSED | Montée depuis une base vide, retour arrière et remontée (`test_alembic_upgrade_downgrade_roundtrip`) |
| Sauvegarde et restauration | PASSED | Empreintes identiques sur 4 tables (`reports/resilience.txt`) |
| `EXPLAIN ANALYZE` | PASSED | 7 requêtes courantes, toutes sous 1 ms (`reports/explain-analyze.txt`) |

Les parcours complets visibles dans les plans portent sur de petites tables (800 lignes au plus pour les dépendances, hors sous-requêtes de choix). Aucun index n'a été ajouté : aucune mesure ne le justifie à ce volume.

Les 50 matériaux de référence et les 1 000 notifications demandés n'ont pas été créés : ces tables n'existent pas.

# Performance

**Conditions :** générateur de charge en Python sur la même machine que l'API et PostgreSQL, 15 secondes par palier, données de `qa.seed`. Les chiffres servent à comparer avant et après, pas à prédire la production.

| Utilisateurs | Avant, p95 | Après, 1 processus, p95 | Après, 4 processus, p95 |
|---:|---:|---:|---:|
| 10 | 135 ms | 195 ms | 175 ms |
| 50 | 1 301 ms | 1 192 ms | 262 ms |
| 100 | 60 070 ms, 78 échecs sur 121 | 3 265 ms, 0 échec | 856 ms, 0 échec |
| 200 | non mesuré | 5 501 ms, 0 échec | 1 781 ms, 0 échec |

À 10 et 25 utilisateurs, la version corrigée avec un seul processus est un peu plus lente dans cette mesure (195 contre 135 ms, 537 contre 449 ms). La cause n'a pas été recherchée. La correction supprime le blocage, elle n'accélère pas les petites charges.

Le gain vient surtout du nombre de processus : `WEB_CONCURRENCY` vaut 4 par défaut dans Docker Compose, soit 80 connexions PostgreSQL au plus pour une limite de 100.

| Autre mesure | Résultat |
|---|---|
| Requêtes SQL de `GET /quotes` | 96 → 16 |
| CPM sur 100, 500 et 1 000 tâches | moins d'une seconde (`test_large_networks`) |
| Fichier JavaScript principal | 115 ko compressés ; React 98 ko ; formulaires 69 ko |

`NOT_TESTED` : 250 et 500 utilisateurs, endurance de 60 minutes, utilisation du processeur et de la mémoire, Lighthouse, fuites de mémoire du navigateur. k6, Locust et Lighthouse ne sont pas installés.

Données : `reports/mesures-avant.json`, `mesures-apres.json`, `mesures-4-processus.json`.

# Corrections

Le détail de chaque anomalie est dans [BUG_TRACKER.md](BUG_TRACKER.md).

## Changements de comportement

| Sujet | Avant | Maintenant |
|---|---|---|
| Projet terminé | Encore modifiable | Figé ; « Rouvrir les travaux » pour corriger un oubli |
| Tâche déjà suivie | Supprimable, découpable | Refusé (409), l'historique est conservé |
| Devis expiré | Bloquait la demande | Une nouvelle version peut le remplacer |
| PostgreSQL arrêté | Erreur 500 | 503 avec `Retry-After` |
| Dates du jour | UTC | Madagascar (UTC+3) |
| Modèle de prédiction invalide | Erreur 500 | Calcul par règles, erreur journalisée |

## Fonctions ajoutées

Exigées par la mission et absentes au départ :

- **Visite technique :** `PUT /demands/{id}/visit` planifie, reporte ou annule. Deux visites du même ingénieur à moins de 2 heures sont refusées. Le client reçoit un email.
- **Chemin critique :** `GET /projects/{id}/critical-path` et diagramme de Gantt. Seules les durées saisies par l'ingénieur comptent. Le calcul n'écrit rien dans le planning et n'optimise pas la main-d'œuvre.
- **Réouverture** d'un projet terminé.

## Base de données

Une migration, `20261206_0e655a3fdfd6`, ajoute des colonnes sans rien supprimer. Elle a été appliquée à la base de développement après une sauvegarde ; les nombres de comptes, demandes, projets et tâches étaient identiques avant et après. Cette sauvegarde était dans un dossier temporaire, vidé depuis : elle n'existe plus.

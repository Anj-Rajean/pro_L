# 1. Retrouver les couches d'IOLTY

Quand tu veux changer une fonctionnalité, commence par identifier qui prend la décision. Le navigateur choisit les éléments visibles. L'API décide quelles données sont acceptées. Le stockage conserve le résultat.

## Correspondances avec le projet principal

| Question | Dans la liste de tâches | Dans IOLTY |
|---|---|---|
| Où démarre React ? | [main.tsx](../frontend/src/main.tsx) et [App.tsx](../frontend/src/App.tsx) | [App.tsx](../../frontend/src/App.tsx) |
| Quelle page ouvrir ? | [routes/router.tsx](../frontend/src/routes/router.tsx) | [routes/router.tsx](../../frontend/src/routes/router.tsx) |
| Où afficher une liste ? | [TodosPage.tsx](../frontend/src/features/todos/TodosPage.tsx) | [ProjectsPage.tsx](../../frontend/src/features/projects/ProjectsPage.tsx) |
| Où envoyer la requête HTTP ? | [lib/api.ts](../frontend/src/lib/api.ts) | [lib/api.ts](../../frontend/src/lib/api.ts) |
| Où démarre FastAPI ? | [main.py](../backend/app/main.py) | [main.py](../../backend/app/main.py) |
| Qui reçoit la requête ? | [todos/router.py](../backend/app/todos/router.py) | [projects/router.py](../../backend/app/projects/router.py) |
| Qui définit les champs autorisés ? | [schemas.py](../backend/app/todos/schemas.py) | [projects/schemas.py](../../backend/app/projects/schemas.py) |
| Qui applique les règles ? | [service.py](../backend/app/todos/service.py) | [projects/service.py](../../backend/app/projects/service.py) |
| Comment représenter un objet enregistré ? | [models.py](../backend/app/todos/models.py) | [projects/models.py](../../backend/app/projects/models.py) |
| Où vont les données ? | [db/file.py](../backend/app/db/file.py) et [todos.json](../data/todos.json) | [db](../../backend/app/db/) et PostgreSQL |

Dans la version pédagogique, le dossier `todos` joue le rôle d'un module métier comme `projects`. Les fichiers `__init__.py` indiquent à Python que les dossiers sont des paquets importables. Ils peuvent rester vides.

## Deux routeurs, deux responsabilités

Dans React, l'adresse `/` sélectionne le composant `TodosPage`. Dans FastAPI, `GET /api/v1/todos` sélectionne la fonction Python `index`. La page HTML affiche le résultat de cette deuxième requête.

Le préfixe `/api/v1` se trouve dans `main.py`, le segment `/todos` dans `router.py` et le suffixe `/{task_id}` dans les routes de modification et de suppression. On peut ainsi ajouter un module `projects` à côté de `todos` sans réécrire le démarrage du serveur.

## Trois endroits où vivent les données

| Emplacement | Exemple | Durée |
|---|---|---|
| État local React, avec `useState` | Titre en cours de saisie et filtre actif | Jusqu'à la fermeture ou au rechargement de la page |
| Cache de TanStack Query | Dernière liste reçue de l'API | En mémoire dans le navigateur |
| Fichier JSON | Tâches enregistrées | Sur disque, même après l'arrêt du serveur |

Dans [TodoRow.tsx](../frontend/src/features/todos/TodoRow.tsx), `draft` contient le titre en cours de modification. Annuler remet cette variable à `null`. Comme le composant n'a pas appelé `save`, le fichier sur disque reste intact.

Le bouton réutilisable [IconButton.tsx](../frontend/src/components/ui/IconButton.tsx) donne un nom accessible à chaque icône. Il peut servir pour modifier ou supprimer une tâche, sans connaître son identifiant.

**À essayer** — modifie uniquement la couleur `--green` dans [index.css](../frontend/src/styles/index.css). Tu verras le changement dans l'interface sans avoir à modifier le serveur ou le JSON.

[Suite · Suivre une requête](02-parcours.md)

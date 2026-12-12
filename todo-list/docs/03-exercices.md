# 3. Tester et modifier le programme

## Tester l'API à la main

Lance `make run` dans `todo-list/`, puis ouvre [Swagger UI](http://127.0.0.1:8010/docs). Déplie POST, clique sur « Try it out », saisis `{"title":"Lire le guide"}`, puis clique sur « Execute ». Copie le champ `id` de la réponse pour les actions suivantes.

| Opération | Méthode et chemin | Corps JSON | Statut attendu |
|---|---|---|---|
| Lire les tâches | `GET /api/v1/todos` | Aucun | 200 |
| Créer | `POST /api/v1/todos` | `{"title":"Lire le guide"}` | 201 |
| Renommer et cocher | `PUT /api/v1/todos/{id}` | `{"title":"Finir le guide","done":true}` | 200 |
| Supprimer | `DELETE /api/v1/todos/{id}` | Aucun | 204 |
| Supprimer le même identifiant une deuxième fois | `DELETE /api/v1/todos/{id}` | Aucun | 404 |
| Essayer un titre vide | `POST /api/v1/todos` | `{"title":"   "}` | 422 |

PUT remplace les valeurs. Envoie aussi `done` lors d'un renommage, sinon sa valeur par défaut sera `false`. L'interface transmet les deux champs. Les mêmes exemples sont disponibles dans [scripts/exemple.http](../scripts/exemple.http).

Les essais manuels modifient la liste locale. Pour travailler sur une autre liste, démarre le serveur avec `TODO_FILE=/tmp/mes-essais-todo.json make run`. Utilise un chemin absolu.

## Comprendre les tests automatiques

Depuis `todo-list/`, lance `make test`. Dans [test_todos.py](../backend/tests/test_todos.py), `tmp_path` fournit un dossier temporaire. La ligne `app.dependency_overrides[get_db] = lambda: db` fait utiliser ce dossier à toutes les routes pendant le test. La vérification du fichier écrit permet de détecter un serveur qui renverrait une réponse correcte sans enregistrer la tâche.

Pour tester l'interface, installe Chromium si nécessaire avec `(cd frontend && npx playwright install chromium)`, puis lance `make browser`. Le [scénario Playwright](../frontend/e2e/todos.spec.ts) utilise le port 8011, une liste temporaire, un rechargement de page et une vue mobile de 360 pixels.

## Trois exercices avec pistes de correction

**1. Compter les tâches restantes.** Dans `TodosPage.tsx`, ajoute sous le titre un paragraphe affichant `{tasks.length - completed}`. Avec les données initiales, le résultat attendu est 2. Vérifie que passer sur « Terminées » ne modifie pas ce compteur global.

**2. Afficher les nouvelles tâches à la fin.** Dans la fonction `create` du service Python, remplace `items.insert(0, task)` par `items.append(task)`. Ajoute deux tâches distinctes, recharge la page et vérifie leur ordre. Les routes HTTP restent identiques.

**3. Limiter le titre à 60 caractères.** Passe `max_length` à 60 dans le schéma Python et adapte `maxLength` dans les deux champs React. Teste les longueurs 60 et 61 avec Swagger. Travaille sur une liste temporaire, car le même schéma valide aussi les titres déjà enregistrés.

[Retour au guide](../README.md)

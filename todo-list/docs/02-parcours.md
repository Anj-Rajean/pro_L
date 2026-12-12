# 2. Suivre un clic de React au fichier JSON

Garde la page [Mes tâches](http://127.0.0.1:8010/) ouverte. Dans les outils de développement du navigateur, sélectionne l'onglet Réseau, puis le filtre Fetch/XHR. Écris « Vérifier le devis » et clique sur Ajouter.

```mermaid
sequenceDiagram
    participant R as React
    participant A as FastAPI
    participant S as Service Python
    participant F as todos.json
    R->>A: POST /api/v1/todos
    A->>A: Validation de TodoInput
    A->>S: create(db, data)
    S->>F: Lire, insérer, remplacer le fichier
    S-->>A: Tâche avec id
    A-->>R: 201 Created
    R->>A: GET /api/v1/todos
    A->>S: list_todos(db)
    S->>F: Lire la liste
    A-->>R: 200 OK et liste actualisée
```

## A. Le formulaire React

Dans [TodosPage.tsx](../frontend/src/features/todos/TodosPage.tsx), cherche `setTitle`. Le champ de saisie est lié à une variable React. Chaque frappe met à jour cette variable. Le serveur reçoit le titre uniquement lorsque le formulaire est envoyé.

```tsx
const [title, setTitle] = useState("");
```

`title` contient le texte actuel. `setTitle` demande à React de le modifier et de réafficher le composant. Dans `onSubmit`, `event.preventDefault()` empêche le navigateur de recharger la page. `title.trim()` élimine les espaces inutiles. Le formulaire appelle ensuite `change.mutate` avec l'action `add`.

## B. La requête HTTP

Dans [useTodos.ts](../frontend/src/features/todos/useTodos.ts), la fonction `write` traduit l'action en requête. Le nom `useTodos` désigne une fonction React qui rassemble la lecture et les modifications des tâches.

```ts
return api<Todo>("/todos", "POST", { title: change.title });
```

Le type `Todo` décrit la réponse attendue par TypeScript. La fonction [api](../frontend/src/lib/api.ts) ajoute le préfixe `/api/v1` et convertit l'objet JavaScript en texte JSON avec `JSON.stringify`. Le corps envoyé contient uniquement le titre.

```json
{"title":"Vérifier le devis"}
```

## C. La validation Python

Dans [router.py](../backend/app/todos/router.py), le décorateur `@router.post` associe la méthode HTTP à la fonction `create`. FastAPI prépare ses deux arguments.

- `data: TodoInput` vient du corps JSON. [Pydantic](../backend/app/todos/schemas.py) vérifie la longueur du titre et définit `done` à `False` si ce champ est absent.
- `db: Database` vient de `Depends(get_db)`. FastAPI fournit l'objet qui sait lire et écrire le fichier. En test, cette dépendance peut être remplacée.

Un titre vide renvoie une erreur 422 avant l'appel du service, y compris si quelqu'un contourne le formulaire.

## D. L'écriture sur disque

Dans [service.py](../backend/app/todos/service.py), cherche la fonction `create`.

```python
task = Todo(id=str(uuid4()), **data.model_dump())
with db.lock:
    items = db.read()
    items.insert(0, task)
    db.write(items)
return task
```

1. `uuid4()` crée un identifiant. Deux tâches portant le même titre restent distinctes.
2. `model_dump()` transforme les champs validés en dictionnaire Python. Les deux étoiles transmettent les clés comme arguments nommés à `Todo`.
3. `with db.lock` empêche deux écritures simultanées du même processus de partir de la même ancienne liste.
4. `insert(0, task)` place la nouvelle tâche en tête de liste.
5. [TodoFile.write](../backend/app/db/file.py) écrit dans un fichier temporaire du même dossier puis remplace le fichier final. Une lecture voit ainsi l'ancienne liste ou la nouvelle liste complète.

Voici un exemple d'objet enregistré. L'identifiant réel sera différent.

```json
{
  "id": "28ad32e0-b561-481d-a475-ef72436fd020",
  "title": "Vérifier le devis",
  "done": false
}
```

Le fichier contient un tableau de ces objets. S'il est absent, la lecture renvoie une liste vide. S'il est endommagé, le serveur répond 503 et préserve son contenu.

## E. Le retour à l'écran

FastAPI renvoie la tâche avec le statut 201. Dans `useTodos`, `invalidateQueries` marque la liste en cache comme périmée. La requête active la recharge avec GET. Dans `TodosPage`, `visible.map` crée une ligne [TodoRow](../frontend/src/features/todos/TodoRow.tsx) par tâche visible. L'attribut `key` utilise l'identifiant pour que React retrouve la bonne ligne après un ajout.

Coche maintenant la tâche. Le composant construit une copie avec `{ ...task, done: !task.done }`. Le signe `!` inverse le booléen. Le serveur reçoit un PUT avec le titre et le nouvel état. Le même identifiant est conservé.

[Suite · Tester et modifier le programme](03-exercices.md)

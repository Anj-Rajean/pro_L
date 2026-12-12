# Comprendre IOLTY avec une liste de tâches

Commence par ajouter « Vérifier le devis » dans [Mes tâches](http://127.0.0.1:8010/). Ouvre ensuite [data/todos.json](data/todos.json). La première ligne de la liste contient ta nouvelle tâche. Coche-la puis relis le fichier. La valeur de `done` passe de `false` à `true`, tandis que l'identifiant reste le même.

Cette application reprend l'organisation d'IOLTY à l'échelle d'une fonctionnalité. React affiche les tâches, FastAPI valide les demandes et un fichier JSON conserve les données. Tout le code de l'exemple se trouve dans ce dossier. Il fonctionne sans PostgreSQL, compte utilisateur, modèle IA ni service de messagerie.

## Démarrer

Depuis la racine d'IOLTY, dans l'environnement déjà installé, lance les commandes suivantes si le serveur est arrêté.

```bash
cd todo-list
make run
```

Ouvre ensuite [l'application](http://127.0.0.1:8010/) ou [la documentation interactive de l'API](http://127.0.0.1:8010/docs). Arrête le serveur avec Ctrl+C.

Pour une copie neuve, utilise Python 3.12, Node.js 24, npm et Make. Dans `todo-list/`, lance `make install` puis `make run`. La première commande prépare un environnement Python indépendant et installe les dépendances React. Si cet environnement est absent, le Makefile peut réutiliser celui du backend d'IOLTY.

Pour observer tes modifications en direct, arrête `make run`. Ouvre deux terminaux dans ce dossier. Lance `make api` dans le premier et `make web` dans le second. Ouvre alors [Vite sur le port 5188](http://localhost:5188/). Vite transmet les requêtes `/api` à FastAPI sur le port 8010.

## Parcours de lecture

1. [Retrouver les mêmes dossiers dans IOLTY](docs/01-architecture.md) explique à quoi sert chaque couche.
2. [Suivre un clic de React au JSON](docs/02-parcours.md) détaille le code avec un exemple réel.
3. [Tester et modifier le programme](docs/03-exercices.md) présente les requêtes HTTP, les erreurs et des exercices corrigés.

```text
todo-list/
├── frontend/
│   ├── src/
│   │   ├── main.tsx, App.tsx       Démarrage de React et cache
│   │   ├── routes/                 Page associée à une URL
│   │   ├── features/todos/         Liste, formulaire et actions
│   │   ├── components/ui/          Boutons réutilisables
│   │   ├── lib/                    Client HTTP
│   │   └── styles/                 Apparence et mobile
│   └── e2e/                        Test dans Chromium
├── backend/
│   ├── app/
│   │   ├── main.py                 Démarrage de FastAPI
│   │   ├── core/                   Chemins de configuration
│   │   ├── todos/                  Routes, validation et règles
│   │   └── db/                     Lecture et écriture du fichier
│   └── tests/                      Tests de l'API
├── data/todos.json                 Liste persistante
├── docs/                           Explications et exercices
├── scripts/exemple.http            Requêtes à essayer
└── Makefile                        Commandes de lancement et de test
```

## Limites du mini-projet

Cette version locale partage une liste entre tous les onglets. Toute personne ayant accès au serveur peut la modifier. Garde un seul processus Uvicorn et utilise des données de démonstration. Le fichier est livré avec trois exemples et les changements apparaissent dans Git. Pour repartir de zéro sans perdre tes données, sauvegarde le fichier avant de remplacer son contenu par `[]`.

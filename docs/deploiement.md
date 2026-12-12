# Déploiement

## Vue d'ensemble

```mermaid
flowchart LR
    I((Internet)) -- "443 HTTPS<br/>(certificat automatique)" --> C
    subgraph Hôte Docker
        C["web : Caddy<br/>interface + CSP"] -- "/api/* (réseau interne)" --> A["api : FastAPI<br/>utilisateur non privilégié"]
        A --> D[("db : PostgreSQL 16<br/>volume pgdata")]
        A --> U[("volume uploads")]
    end
    A -- "SMTP (TLS)" --> S["Fournisseur d'emails"]
```

Les deux images sont construites depuis le dépôt :

| Image | Fichier | Contenu |
|---|---|---|
| API | `backend/Dockerfile` | Python 3.12 slim, dépendances figées (`requirements.prod.lock`, sans outils de développement), utilisateur `iolty`, contrôle de santé `/api/v1/health`. Au démarrage : `alembic upgrade head`, puis le seed idempotent, puis uvicorn |
| Interface | `frontend/Dockerfile` | Build Vite (Node 22), puis Caddy 2 qui sert `dist/`, relaie `/api` et applique la CSP (`frontend/deploy/Caddyfile`) |

## E-mails de production avec Mailjet

Le fichier `docker-compose.prod.yml` configure le relais [SMTP de Mailjet](https://dev.mailjet.com/docs/smtp-relay/configuration) sur `in-v3.mailjet.com`, port 587 avec STARTTLS. Le profil local `full` conserve Mailpit.

1. Dans le compte Mailjet, [valider l’adresse ou le domaine d’envoi](https://documentation.mailjet.com/hc/en-us/articles/37251169295003--Quick-Start-with-Mailjet) puis récupérer la paire de clés dans les [paramètres SMTP et API](https://documentation.mailjet.com/hc/en-us/articles/360043229473-How-can-I-configure-my-SMTP-parameters).
2. Dans les secrets du déploiement ou le fichier `.env` à la racine du serveur, définir `MAILJET_API_KEY`, `MAILJET_SECRET_KEY` et `EMAIL_FROM` avec l'adresse vérifiée, par exemple `IOLTY <notifications@example.org>`. Les anciennes variables `SMTP_USER` et `SMTP_PASSWORD` du serveur sont remplacées par les deux clés. Vérifier aussi que `PUBLIC_URL` correspond à l’adresse HTTPS publique utilisée pour les liens de confirmation.
3. Depuis la racine du déploiement, valider la configuration sans afficher les secrets, puis recréer uniquement le service API avec PostgreSQL déjà démarré.

```bash
docker compose -f docker-compose.prod.yml config --quiet
docker compose -f docker-compose.prod.yml up -d --no-deps --wait api
```

Pour confirmer la livraison, utiliser « Mot de passe oublié » avec un compte de test maîtrisé. Vérifier la réception du message, son expéditeur et le domaine du lien. En cas d’échec, consulter les événements Mailjet et les journaux du service `api`. La réponse HTTP seule ne confirme pas la livraison, car l’envoi est effectué en arrière-plan.

## Prédiction IA dans l’image API

Construire l’image depuis la racine du dépôt avec `docker compose --profile full build api` ou `docker build -f backend/Dockerfile -t iolty-api:local .`.
Le fichier `backend/Dockerfile.dockerignore` limite le contexte au backend et aux six fichiers Joblib nécessaires.
L’image contient les modèles dans `/opt/models`, chemin défini par `ML_MODELS_DIR`. Aucun montage supplémentaire n’est nécessaire.

La construction exécute `python -m app.ai.check_models` sous le compte de l’application. Ce contrôle charge les modèles et vérifie une prédiction complète, y compris les matériaux. Pour le relancer sur l’image locale sans démarrer PostgreSQL, utiliser `docker run --rm --network none --entrypoint python iolty-api:local -m app.ai.check_models`.

Avec `docker-compose.prod.yml`, le serveur récupère l’image publiée sur GHCR. Une fois la nouvelle image API publiée par le workflow *Build and Publish IOLTY*, exécuter sur le serveur configuré, avec les mêmes paramètres de projet et d’environnement que lors du déploiement initial, les commandes suivantes.

```bash
docker compose -f docker-compose.prod.yml pull api
docker compose -f docker-compose.prod.yml up -d --no-deps --wait api
docker compose -f docker-compose.prod.yml exec -T api python -m app.ai.check_models
```

Le point d’accès `GET /api/v1/ai/catalog` indique la présence des fichiers. Confirmer le fonctionnement de bout en bout en lançant une estimation depuis la simulation publique, qui appelle `POST /api/v1/ai/simulation`.

## Essai local de la pile complète

```bash
cp .env.example .env                    # puis choisir POSTGRES_PASSWORD
cp backend/.env.example backend/.env    # puis générer JWT_SECRET et MFA_ENCRYPTION_KEY (commandes dans le fichier)
make stack                              # http://localhost:8080, emails visibles sur http://localhost:8025
docker compose exec -it api python -m app.cli create-admin --email admin@exemple.mg --first-name Prénom --last-name Nom
```

Le profil `full` de `docker-compose.yml` lance l'API en mode `production` : cookies `Secure`, documentation OpenAPI désactivée, HSTS. Les navigateurs acceptent les cookies `Secure` sur `http://localhost`, ce qui permet d'essayer la pile sans certificat.

## Mise en production

1. **Serveur** : une machine Linux avec Docker et un nom de domaine qui pointe vers elle, avec les ports 80 et 443 ouverts. Caddy obtient et renouvelle seul le certificat TLS.
2. **Configuration** : renseigner `backend/.env` (voir le tableau ci-dessous) et la racine `.env`, avec `SITE_ADDRESS=iolty.exemple.mg`, `PUBLIC_URL=https://iolty.exemple.mg` et `WEB_PORT`. En production, publier les ports 80 et 443 du service `web` plutôt que `127.0.0.1:8080`, et retirer Mailpit au profit d'un vrai serveur SMTP.
3. **Démarrage** : `docker compose --profile full up -d --build --wait`.
4. **Premier administrateur** : `docker compose exec -it api python -m app.cli create-admin …`. Le mot de passe est saisi au clavier, et la MFA sera exigée à la première connexion.
5. **Tâche planifiée** : `docker compose exec api python -m app.cli purge`, une fois par jour (cron de l'hôte).
6. **Sauvegardes** : `docker compose exec db pg_dump -U iolty iolty | gzip > iolty-$(date +%F).sql.gz`, plus le volume `uploads`. Stocker les sauvegardes chiffrées et hors du serveur, et tester régulièrement leur restauration.

### Variables d'environnement de l'API

| Variable | Obligatoire | Description |
|---|---|---|
| `ENVIRONMENT` | oui | `production` (impose `COOKIE_SECURE=true` et `EMAIL_BACKEND=smtp`) |
| `DATABASE_URL` | oui | `postgresql+psycopg://utilisateur:motdepasse@db:5432/iolty` |
| `JWT_SECRET` | oui | ≥ 32 octets aléatoires : `python -c "import secrets;print(secrets.token_urlsafe(48))"` |
| `MFA_ENCRYPTION_KEY` | oui | 32 octets en base64 URL : `python -c "import base64,os;print(base64.urlsafe_b64encode(os.urandom(32)).decode())"`. **À sauvegarder** : la perdre rend toutes les MFA inutilisables (il faudrait alors les réinitialiser) |
| `FRONTEND_URL` | oui | URL publique, utilisée dans les liens des emails |
| `COOKIE_SECURE` | oui | `true` |
| `TRUSTED_PROXIES` | oui derrière Caddy | Réseau du proxy, par exemple `["172.16.0.0/12"]` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_STARTTLS` ou `SMTP_USE_SSL`, `EMAIL_FROM` | oui | Serveur d'envoi |
| `CORS_ORIGINS` | non | Vide (`[]`) : même origine |
| `UPLOAD_DIR` | non | `/data/uploads` dans le conteneur |
| `ACCESS_TOKEN_MINUTES`, `REFRESH_TOKEN_DAYS`, `SESSION_IDLE_HOURS`… | non | Durées (valeurs par défaut sûres, bornées) |
| `RATE_LIMIT_ENABLED` | non | `true`. Ne le désactiver que pour les tests E2E locaux |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | non | Active « Continuer avec Google ». URI de redirection à déclarer chez Google : `<FRONTEND_URL>/api/v1/auth/google/callback`. Voir [authentification.md](authentification.md#connexion-avec-google) |

### Adresse publique de l'interface

`VITE_SITE_URL` (facultative, sans barre finale) est lue **à la construction** de l'interface : `VITE_SITE_URL=https://… npm run build`. Elle produit `sitemap.xml`, l'adresse canonique et l'image de partage (`public/images/partage.jpg`). Le domaine officiel n'étant pas choisi, elle n'a pas de valeur par défaut. `robots.txt` est toujours produit.

Les secrets ne doivent jamais être committés : `.env` est ignoré par git, et gitleaks le vérifie en CI.

## Mises à jour

```bash
git pull
docker compose --profile full up -d --build --wait   # les migrations s'appliquent au démarrage de l'API
```

Avant une mise à jour qui contient une migration, faire une sauvegarde de la base.

## Supervision

- `GET /api/v1/health` (contrôle de santé Docker).
- Journaux : `docker compose logs -f api web`. Les secrets y sont masqués automatiquement.
- Le journal d'audit (*Administration → Journal d'audit*) trace les actions des administrateurs et les événements de sécurité, comme la détection de rejeu d'un jeton ou les échecs MFA.

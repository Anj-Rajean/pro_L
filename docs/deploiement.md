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
    A -- "HTTPS" --> S["Fournisseur d'emails"]
```

Les deux images sont construites depuis le dépôt :

| Image | Fichier | Contenu |
|---|---|---|
| API | `backend/Dockerfile` | Python 3.12 slim, dépendances figées (`requirements.prod.lock`, sans outils de développement), utilisateur `iolty`, contrôle de santé `/api/v1/health`. Au démarrage : `alembic upgrade head`, puis le seed idempotent, puis uvicorn |
| Interface | `frontend/Dockerfile` | Build Vite (Node 22), puis Caddy 2 qui sert `dist/`, relaie `/api` et applique la CSP (`frontend/deploy/Caddyfile`) |

## E-mails de production avec SendPulse

Le service API utilise [SendPulse via OAuth](https://sendpulse.com/integrations/api). Le profil local `full` conserve Mailpit.

1. Valider l’expéditeur dans SendPulse. Dans **Paramètres > API > Client credentials**, copier le Client ID et le Client Secret.
2. Dans le fichier `.env` à la racine du serveur, renseigner `SENDPULSE_CLIENT_ID`, `SENDPULSE_CLIENT_SECRET`, `EMAIL_FROM` (ex. `IOLTY <notifications@example.org>`) et `PUBLIC_URL` (adresse HTTPS publique).
3. Après publication de l’image API contenant le backend SendPulse, depuis la racine du déploiement, valider la configuration sans afficher les secrets, puis recréer uniquement le service API avec PostgreSQL déjà démarré.

```bash
docker compose -f docker-compose.prod.yml config --quiet
docker compose -f docker-compose.prod.yml up -d --no-deps --wait api
```

Pour confirmer la livraison, utiliser « Mot de passe oublié » avec un compte de test maîtrisé. Vérifier la réception du message, son expéditeur et le domaine du lien. En cas d’échec, consulter les événements SendPulse et les journaux du service `api`. La réponse HTTP seule ne confirme pas la livraison, car l’envoi est effectué en arrière-plan.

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
| `ENVIRONMENT` | oui | `production` (impose `COOKIE_SECURE=true` et `EMAIL_BACKEND=sendpulse` ou `smtp`) |
| `DATABASE_URL` | oui | `postgresql+psycopg://utilisateur:motdepasse@db:5432/iolty` |
| `JWT_SECRET` | oui | ≥ 32 octets aléatoires : `python -c "import secrets;print(secrets.token_urlsafe(48))"` |
| `MFA_ENCRYPTION_KEY` | oui | 32 octets en base64 URL : `python -c "import base64,os;print(base64.urlsafe_b64encode(os.urandom(32)).decode())"`. **À sauvegarder** : la perdre rend toutes les MFA inutilisables (il faudrait alors les réinitialiser) |
| `FRONTEND_URL` | oui | URL publique, utilisée dans les liens des emails |
| `COOKIE_SECURE` | oui | `true` |
| `TRUSTED_PROXIES` | oui derrière Caddy | Réseau du proxy, par exemple `["172.16.0.0/12"]` |
| `SENDPULSE_CLIENT_ID`, `SENDPULSE_CLIENT_SECRET`, `EMAIL_FROM` | oui | Envoi via SendPulse |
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

## Recette des emails et de la configuration

[Aperçu de l’email de confirmation](email-confirmation-iolty.png). Le modèle commun produit un message HTML sans ressources externes et une version texte. Les liens d’action utilisent `FRONTEND_URL`.

- Avec `make api`, configurer le SMTP dans `backend/.env` en suivant [le fichier exemple](../backend/.env.example). Utiliser le port et le mode de chiffrement indiqués par le fournisseur. Une authentification nécessite le couple identifiant et mot de passe ainsi qu’un seul mode de chiffrement, STARTTLS ou TLS implicite. Redémarrer l’API après modification.
- Avec `make stack`, les messages restent dans Mailpit même si des identifiants externes existent dans le fichier local. Pour Playwright, utiliser les services de test dédiés. Si une API tourne déjà sur le port 8000, vérifier qu’elle utilise bien Mailpit avant de la réutiliser. Le lanceur définit les variables SMTP uniquement pour l’API qu’il démarre lui-même.
- Si le premier établissement de connexion SMTP est refusé ou expire, le backend réessaie une fois après une seconde. Il ne répète pas automatiquement une transmission déjà amorcée. Après une interruption prolongée, demander un nouveau lien depuis l’application.
- Le déploiement avec `docker-compose.prod.yml` utilise SendPulse. Les variables SMTP du poste de développement n’affectent pas ce service.

### Vérification sur une préproduction autorisée

1. Configurer une adresse HTTPS pour l’interface et des origines HTTPS explicites, ou `CORS_ORIGINS=[]` en origine unique. L’exception HTTP est limitée à la démonstration Docker avec Mailpit sur `http://localhost:8080`. Vérifier que les liens reçus pointent sur le domaine de recette.
2. Avec une boîte de recette dédiée, vérifier confirmation, réinitialisation et invitation, versions HTML et texte. Confirmer qu’un lien à usage unique est refusé après utilisation. Ne pas joindre les messages réels ou leurs liens aux rapports.
3. Vérifier dans le navigateur les attributs Secure, HttpOnly et SameSite du cookie de renouvellement, puis la déconnexion. Contrôler l’affichage au clavier et au lecteur d’écran. Le collecteur local ne mesure pas la délivrabilité du fournisseur.

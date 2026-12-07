# Documents juridiques : fonctionnement

Le module gère les conditions générales d'utilisation (CGU), la politique de confidentialité, les mentions légales et les licences tierces : versions, publication, acceptations et accords facultatifs.

**État à l'installation : les quatre documents sont en brouillon.** Rien n'est publié sans l'action d'un administrateur habilité.

## Publier les CGU

1. Se connecter avec un compte administrateur, puis ouvrir **Sécurité, Documents juridiques**.
2. Ouvrir la version 1.0 des conditions, relire le texte et l'aperçu.
3. Choisir une date d'entrée en vigueur, ou laisser le champ vide pour un effet immédiat.
4. Cliquer sur **Publier…**, confirmer la validation juridique, puis valider.

La publication est définitive : le texte ne se modifie plus. Comme la version 1.0 exige un accord, tous les comptes actifs reçoivent un email et doivent l'accepter, administrateurs compris.

## Essayer le parcours en local

`make parcours-cgu` démarre l'application sur http://127.0.0.1:5190, avec une base séparée (`iolty_parcours`) où les documents sont publiés. La base de développement n'est pas touchée : ses documents restent en brouillon.

- Les comptes (administrateur et client) sont dans `parcours.env.local`, ignoré par git ; leurs mots de passe sont aléatoires.
- Les emails arrivent dans Mailpit : http://localhost:8025.
- Les mentions légales et la politique de confidentialité y sont publiées en version 1.1, marquée « démonstration locale, sans valeur juridique ». Les informations manquantes y sont signalées, pas inventées.
- `make parcours-cgu ARGS=--reset` efface cette base de démonstration et repart de zéro, avec de nouveaux mots de passe.

## Règles

| Règle | Comportement |
|---|---|
| Aucune version publiée | L'inscription reste possible, sans case : on ne peut pas accepter un texte illisible. L'accord est demandé dès la publication. |
| Inscription (formulaire, invitation, Google) | La version exacte en vigueur doit être acceptée. Sans accord : 422. Version dépassée, inconnue ou en brouillon : 409 `terms_outdated`. |
| Version en vigueur | Dernière version publiée dont la date d'effet est atteinte. Elle est calculée à la lecture : une version programmée s'applique à l'heure dite, sans tâche de fond. |
| Nouvelle acceptation | Demandée si une version exigeant un accord est entrée en vigueur depuis la dernière acceptation. Une correction mineure ne redemande rien, et n'efface pas une demande restée sans réponse. |
| Refus | Le compte et les données sont conservés. La lecture, l'export, la suppression du compte, la sécurité et le contact restent ouverts. Les autres écritures répondent 403 `terms_acceptance_required`. |
| Publication | Refusée si la validation juridique n'est pas confirmée, si le texte a changé depuis la relecture, s'il contient « À COMPLÉTER », ou si le numéro n'est pas supérieur à celui en vigueur. Une date passée devient la date de publication. |
| Archivage | Réservé aux brouillons et aux versions programmées. La version en vigueur est archivée par la suivante. |
| Accord facultatif `AI_MODEL_IMPROVEMENT` | Désactivé par défaut et indépendant des CGU. Il exige une politique de confidentialité publiée. Il se retire à tout moment. |
| Entraînement du modèle d'estimation | Utilise les chantiers saisis ou importés, et ceux des clients ayant donné leur accord. Un retrait vaut pour les entraînements suivants ; un modèle déjà entraîné n'est pas recalculé. |

La fenêtre d'acceptation propose aussi **Continuer en consultation seule**. Ce troisième choix n'était pas dans la demande : sans lui, une personne qui refuse serait déconnectée et ne pourrait plus consulter ses documents.

## Base de données

Migration `39d4aecf7c29`, additive.

| Table | Contenu |
|---|---|
| `legal_documents` | Code, titre et type |
| `legal_document_versions` | Texte Markdown, empreinte SHA-256, statut, dates, résumé, accord exigé ou non |
| `user_legal_acceptances` | Utilisateur, version, date du serveur, origine, empreinte du texte accepté |
| `user_privacy_preferences` | Choix actuel par finalité (l'absence de ligne vaut refus) |
| `user_privacy_preference_history` | Toutes les décisions, avec la version de la politique affichée |

PostgreSQL garantit, même en cas d'erreur de l'application :

- une seule version publiée par document et par langue (index unique partiel) ;
- des versions publiées ni modifiables ni supprimables (déclencheur) ;
- des acceptations et un historique en ajout seul (déclencheurs).

La migration élargit aussi le format des codes de permission, pour admettre `legal.documents.read`.

À la suppression d'un compte, les choix actuels sont effacés. Les acceptations et l'historique restent attachés au compte anonymisé. Les deux figurent dans l'export des données.

## API

Préfixe `/api/v1`. Le détail des schémas est dans Swagger (`/docs`, en développement).

| Méthode et route | Accès |
|---|---|
| `GET /legal/documents` | Public |
| `GET /legal/documents/{code}/current` | Public |
| `GET /legal/documents/{code}/versions` | Public |
| `GET /legal/documents/{code}/versions/{version}` | Public |
| `GET /legal/documents/{code}/pdf?version=` | Public |
| `GET /users/me/legal/status` | Connecté |
| `GET /users/me/legal/acceptances` | `legal.acceptances.read_own` |
| `POST /users/me/legal/acceptances` | Connecté |
| `GET /users/me/privacy/preferences` | `privacy.preferences.read_own` |
| `PATCH /users/me/privacy/preferences` | `privacy.preferences.update_own` |
| `GET /admin/legal/documents` | `legal.documents.read` |
| `POST /admin/legal/documents` | `legal.documents.create` |
| `POST /admin/legal/documents/{id}/versions` | `legal.documents.create` |
| `GET /admin/legal/versions/{id}` | `legal.documents.read` |
| `PATCH /admin/legal/versions/{id}` | `legal.documents.update` |
| `POST /admin/legal/versions/{id}/publish` | `legal.documents.publish` |
| `POST /admin/legal/versions/{id}/archive` | `legal.documents.archive` |
| `GET /admin/legal/versions/{id}/acceptances` | `legal.acceptances.read_all` |
| `GET /admin/legal/statistics` | `legal.statistics.read` |

Codes des documents : `terms`, `privacy`, `notice`, `licenses`.

## Écrans

| Route | Écran |
|---|---|
| `/legal/:code` et `/legal/:code/versions/:version` | Document public : sommaire, ancres, PDF, impression, autres versions |
| `/contact` | Coordonnées |
| `/inscription`, `/invitation` | Case obligatoire, décochée, liée à la version affichée |
| `/compte/informations-legales` | Documents, accord facultatif, historique, version de l'application |
| `/admin/documents-juridiques` | Versions et statistiques |
| `/admin/documents-juridiques/:id` | Édition, aperçu, publication, archivage, liste des acceptations |

L'ancienne adresse `/conditions` redirige vers `/legal/terms`. Captures : dossier `captures/`.

## Sécurité

- Markdown restreint (titres, listes, gras, liens). Le HTML et les liens `javascript:`, `data:` ou `http:` sont refusés à l'enregistrement, et l'interface n'insère jamais de HTML.
- L'utilisateur et la date d'une acceptation viennent de la session et du serveur. Tout champ supplémentaire est refusé.
- Un verrou par document sérialise les publications et les acceptations.
- Les acceptations ne contiennent ni adresse IP ni appareil. Le journal d'audit les enregistre, comme pour toute action, et il est purgé après un an.

## Organisation du code

`backend/app/legal/` suit le découpage des autres paquets. `repository.py` et `permissions.py` n'ont pas été créés : les requêtes ne servent qu'au service, et les permissions sont toutes déclarées dans `rbac/catalog.py`. Dans `frontend/src/features/legal/`, les fichiers sont à plat, comme dans les autres modules.

## Informations à compléter par le responsable

| Document | Manque |
|---|---|
| Mentions légales | Nom ou raison sociale, forme juridique, adresse, NIF, STAT, RCS ; responsable de la publication ; hébergeur |
| Politique de confidentialité | Responsable du traitement ; base juridique par finalité ; hébergeur, service d'email et pays ; durée de conservation des projets, devis et acceptations ; délais de réponse ; autorité de contrôle et formalités de la loi n° 2014-038 |
| CGU | Validation juridique du texte |

## Modifications du texte fourni

Décidées par le responsable le 7 décembre 2026, pour que le texte corresponde à l'application :

1. **Article 8** : l'IA peut proposer un planning ; les étapes et les tâches sont créées après la validation de l'ingénieur.
2. **Article 11** : les taxes et les remises sont retirées, car les devis ne les gèrent pas.

## Limites

- Une seule langue est gérée dans l'interface (français), même si la table prévoit un champ `language`.
- Les emails partent en tâche de fond du serveur web. Pour plusieurs milliers de comptes, une file d'envoi serait nécessaire.
- Le PDF utilise les polices standard, limitées à l'alphabet latin.

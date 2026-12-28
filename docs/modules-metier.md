# Modules métier

Simulation, demandes et études techniques, devis, projets (planification, suivi, réception, clôture) et module de prédiction. Ce document décrit ce qui est implémenté et comment chaque règle de gestion du cahier des charges (`boky.docx`) est garantie.

## Parcours

```mermaid
sequenceDiagram
    actor V as Visiteur / Client
    actor A as Administrateur
    actor I as Ingénieur
    V->>V: Simulation (RG02), enregistrée si client
    V->>A: Demande de construction (RG03, RG04)
    A->>I: Affectation (RG05)
    I->>I: Étude technique, validation « faisable » (RG06)
    I->>V: Devis v1, v2… (RG07, RG08)
    V->>I: Accepter / refuser / réviser (RG09)
    Note over V,I: Acceptation → projet créé (RG10, RG11)
    I->>I: Étapes, tâches, sous-tâches, dépendances (RG12, RG13), matériaux (RG14)
    I->>I: Proposition de planning validée ou rejetée (RG15)
    I->>V: Avancement historisé, photos (RG16)
    V->>I: Réception des travaux
    I->>I: Clôture (RG17)
```

États d'une demande : `soumise → affectee → etude → faisable | non_faisable → devis → acceptee`, ou `annulee` (par le client, avec motif, tant qu'aucun devis n'est accepté).

États d'un projet : `planifie → en_cours ⇄ suspendu → termine → receptionne → cloture`. Un projet `termine` est figé ; l'ingénieur peut le rouvrir (`termine → en_cours`) tant que le client ne l'a pas réceptionné.

**Visite technique :** agenda de l’ingénieur affecté, à l’heure de Madagascar. Visites de deux heures du lundi au samedi, 8 h–12 h et 14 h–17 h, hors jours fériés du calendrier de l’application. Les départs proposés sont espacés de 30 minutes. Les conflits sont revérifiés à l’enregistrement sous verrou de l’ingénieur ; le client est prévenu par email.

Les rendez-vous occupés affichent le dossier, le client et le lieu. Un clic ouvre les coordonnées ; depuis un rendez-vous occupé, sélectionner un autre créneau puis confirmer prend trois clics. L’annulation suit aussi trois clics (rendez-vous, annulation, confirmation). La date, l’heure et le lieu restent visibles dans le dossier. L’ingénieur connecté accède à la fiche du client ; le client à celle de l’ingénieur affecté ; l’administrateur voit les deux. Cette règle s’applique aux listes, aux dossiers et aux rendez-vous de l’agenda.

L’étude est masquée avant l’heure prévue, et l’API refuse également toute saisie ou validation anticipée. La date est déduite du rendez-vous en heure de Madagascar. L’enregistrement du type de sol et des observations marque la visite comme terminée ; le rendez-vous ne peut alors plus être déplacé ou annulé. Le brouillon reste réservé à l’ingénieur et à l’administration, les conclusions validées sont visibles du client. La migration conserve le suivi des études antérieures.

Routes de consultation : `GET /demands/{id}/people/{client|engineer}` pour les participants autorisés ; `GET /demands/{id}/visit/availability?start=YYYY-MM-DD&days=7` réservé à l’ingénieur affecté. L’agenda est actualisé toutes les 30 secondes.

**Chemin critique :** calculé à la demande sur les durées saisies par l'ingénieur (jours ouvrés, du lundi au vendredi, hors jours fériés malgaches à date calculable ; les fêtes lunaires ne sont pas prises en compte). Un groupe n'a pas de durée propre. Le calcul ne modifie pas le planning et n'optimise pas la main-d'œuvre.

## Règles de gestion

| Règle | Garantie |
|---|---|
| RG02 Simulation pour tout visiteur ou client | `POST /simulations/estimate` public, limité à 60 appels par heure et par adresse IP ; aucun enregistrement. L'enregistrement exige `simulations.run`. |
| RG03 Seul un client authentifié soumet une demande | Permission `demands.create` (rôle Client uniquement). |
| RG04 Plusieurs demandes, avec ou sans simulation | `simulation_id` facultatif, contrôlé (la simulation doit appartenir au client). Garde-fou : 10 demandes ouvertes au maximum par client. |
| RG05 Ingénieur responsable | Contraintes `CHECK` : une demande au-delà de `soumise` a forcément un ingénieur, et une demande `soumise` n'en a pas. Seuls les comptes actifs de type Ingénieur sont affectables. |
| RG06 Étude validée et faisable avant devis | Validation refusée sans date de visite, type de sol et observations. Création de devis refusée si la demande n'est pas `faisable` ou `devis`. |
| RG07 Plusieurs versions, une seule acceptée | Unicité `(demande, version)` ; index unique partiel `uq_quotes_one_accepted` (un seul devis `accepte` par demande, garanti par la base même en cas de requêtes concurrentes). Un seul brouillon ou devis envoyé à la fois. |
| RG08 Montant = quantité × prix unitaire | Calculé par le serveur (arrondi au centime, `ROUND_HALF_UP`) ; `CHECK amount = round(quantity * unit_price, 2)` sur chaque ligne. L'interface affiche le même calcul en direct. |
| RG09 Accepter, refuser, réviser | `POST /quotes/{id}/respond` ; commentaire obligatoire pour une révision ; devis expiré non acceptable. |
| RG10 Travaux après acceptation | Le projet n'est créé que par l'acceptation (`create_from_quote`, dans la même transaction). |
| RG11 Un client, un ingénieur | Colonnes obligatoires `client_id` et `engineer_id` sur le projet, reprises de la demande. |
| RG12 Étapes et tâches | Tables `stages` et `tasks`. |
| RG13 Sous-tâches et dépendances sans cycle | `parent_id` (3 niveaux au plus) ; dépendances limitées au même projet ; contrôle sur un graphe qui réunit hiérarchie et dépendances : un cycle est refusé (409 `circular_dependency`). Une tâche ne progresse pas tant que ses préalables, ni ceux de ses parents, ne sont pas achevés. |
| RG14 Matériaux au projet ou aux tâches | Table `materials` (`task_id` facultatif), quantités prévue et utilisée, prix ; alerte si le coût utilisé dépasse le budget. |
| RG15 Prédictions de planning validées par l'ingénieur | La proposition est enregistrée `proposee` ; rien n'est appliqué tant que l'ingénieur ne la valide pas (`predictions.validate`). Il peut la valider sans l'appliquer, ou la rejeter avec une note. |
| RG16 Avancement 0–100 % historisé | `CHECK progress BETWEEN 0 AND 100` ; chaque saisie crée une ligne `progress_updates` (ancienne valeur, nouvelle valeur, auteur, observation). Le parent vaut la moyenne de ses sous-tâches ; l'étape et le projet, la moyenne de leurs tâches racines. |
| RG17 Clôture après achèvement et réception | « Terminer » exige 100 % ; la réception est validée par le client (`projects.receive`) ; `CHECK` : `closed_at` impossible sans `reception_validated_at`. |

Contrôle d'accès : une ressource invisible pour l'utilisateur renvoie **404** (pas de fuite d'existence). Le client ne voit que ses demandes, devis et projets ; l'ingénieur ceux qui lui sont affectés ; l'administrateur peut tout superviser avec `projects.read_all`. Les indicateurs `can_edit`, `can_manage`, `can_receive`, `can_close`… sont calculés par le serveur ; l'interface s'en sert pour afficher les actions, mais le serveur revérifie chaque appel.

## Estimation et prédiction

**V03 expérimentale** : sur `/simulation` et `/simulation/ia`, « Comparer avec V03 » affiche le budget (ML01), la durée en mois (ML02) et dix quantités (ML03). La comparaison ne modifie ni la simulation enregistrée, ni le devis, ni le bon de commande. Les contrôles documentaires restent trop limités pour remplacer la référence.

Dans **Projet → Travaux**, le formulaire d’estimation d’une étape (ML04) ou d’une tâche (ML05 et, si applicable, ML06) propose le choix du modèle. L’historique conserve les paramètres et l’empreinte des fichiers utilisés. Seule une estimation de tâche peut être appliquée, sur validation explicite. Les [exports V03](../models/v3_models/README.md) sont entraînés sur simulations ; les rendements de tâche reflètent un barème, pas des mesures sur chantier.

**Tâches couvertes** : ML05 connaît dix-neuf types de tâches (T01 à T19), V03 seulement les douze premiers. ML07 (`POST /ai/quantity`) propose la quantité d'une tâche pour tout le bâtiment avec une formule de métier recalée sur des devis malgaches (`app/ai/quantities.py`), son écart habituel et une fourchette. `GET /ai/catalog` publie par étape et tâche cet écart et les données à demander (`task_quantities`). Surface et niveaux viennent du projet ; une quantité déjà prévue dans une autre tâche (fouilles, béton, murs, enduit) est reprise. Il ne reste à saisir que l'inconnu, par exemple le nombre de portes ; une donnée manquante renvoie `incomplete_measurements`. Au-delà de 20 % d'écart, ou sans écart mesuré, l'interface ouvre d'abord les mesures du plan et l'estimation reste accessible.

**Calculé ou estimé** : l'interface l'écrit à côté de chaque proposition.

| Donnée | Origine |
|---|---|
| Prix, durées, quantités, coûts par poste, durée des étapes | Estimés (ML01, ML02, ML03, modèle relationnel, ML04) |
| Heures d'une tâche ; matériaux d'une tâche ; quantité d'une tâche | Estimées (ML05 ; ML06 ; ML07) |
| Quantité avec les mesures du plan ; durée avec le rendement de l'équipe | Calculées, sans modèle |
| Coûts des tâches et des matériaux par étape, bon de commande, effectif moyen | Calculés à partir de quantités ou de montants estimés |

**Métré et rendement saisis** : l'ingénieur peut remplacer ces deux prédictions par ses propres données, toujours facultatives.

- *Mesures du plan* (`measurements` de `POST /ai/quantity`) : la quantité devient un calcul géométrique, affiché avec sa formule et sans fourchette (`method: "metre"`). Les mesures demandées dépendent de la tâche et de l'étape ; elles sont définies dans `app/ai/takeoff.py` et publiées par `GET /ai/catalog` (`task_measurements`). Une saisie incomplète renvoie `incomplete_measurements`, une quantité nulle ou négative `invalid_measurements`. La plomberie (T11) et les appareils sanitaires (T16) se comptent directement. Seuls les ouvrages mesurés comptent, sans pertes. La formule n'est pas conservée avec la tâche.
- *Rendement de l'équipe* (`daily_output` de `POST /ai/task` et des estimations) : quantité faite par jour par toute l'équipe. Durée = quantité ÷ rendement ; heures = durée × ouvriers × heures par jour. ML05 n'est pas utilisé et n'est pas cité dans l'historique ; ML06 donne toujours les matériaux. L'interface oublie ce rendement si l'effectif ou le type de travaux change.

**Coût d'une tâche** : un calcul, pas un modèle. Les heures sont multipliées par le salaire journalier du référentiel, les matériaux par les prix régionaux du modèle relationnel. Un matériau sans prix connu est nommé et le total est dit partiel. L'application d'une estimation n'enregistre aucun prix.

**Prévision par étape** : `GET /projects/{id}/stage-forecast` rapproche par leur nom les quatorze étapes du modèle relationnel de celles du projet, études comprises. La lecture ne modifie rien. Elle est refusée sans région ou hors de 45 à 500 m² ; la réception reste sans prévision.

Les nouvelles simulations utilisent les modèles entraînés `ml_complet` (prix, durées, quantités), `ml02_v2` (coûts des matériaux) et le modèle relationnel (coûts par poste, durées et matériaux par étape). Elles ne reviennent jamais au calcul par règles : modèle indisponible → erreur 503 ; détails manquants ou projet hors domaine → erreur explicite. Les modèles sont entraînés sur des données synthétiques, avec leurs limites affichées dans l'estimation.

L'écran envoie les mêmes caractéristiques et `ai_parameters` à la prévisualisation et à l'enregistrement. Les détails, la version du modèle et le résultat sont conservés dans `predictions.resources`. Modification, duplication et nouvelle estimation reprennent ces détails. Renommer ne recalcule rien. Les anciennes simulations restent consultables ; une ancienne simulation sans détails IA doit être recréée depuis le formulaire pour être recalculée.

`POST /simulations/estimate` et `POST /simulations` attendent les caractéristiques et `ai_parameters` : `{ "details": { ...variables V2DetailsIn... }, "materiau_mur_principal": "brique_cuite", "type_toiture": "tole_bac_prelaquee" }`. Les précisions murs/toiture sont facultatives ; elles suivent sinon les correspondances explicites du formulaire. La région doit être renseignée.

**Planning proposé** : les durées des étapes et les quantités par étape viennent du modèle relationnel. Une tâche est créée par étape non nulle ; l'ingénieur peut ensuite la détailler. Le bouton « Proposer un planning » permet de vérifier les détails IA, y compris pour une demande créée sans simulation. L'API accepte `{ "ai_parameters": { ... } }` ; sans corps elle réutilise les paramètres de la simulation liée. La région de la demande est prioritaire. Le planning reste une proposition jusqu'à sa validation par l'ingénieur. Les dates, conversions d'unités, arrondis et effectifs moyens restent des calculs de gestion ; l'effectif utilise le référentiel de main-d'œuvre. Les prix unitaires du modèle relationnel suivent son barème régional, ce ne sont pas des prix d'achat réels.

Le Ridge entraînable de l'administration est conservé pour l'évaluation des chantiers de référence, mais n'intervient plus dans les simulations ou les propositions de planning. Son activation ne remplace pas les modèles du catalogue. Les données issues d'un chantier IOLTY restent soumises au consentement du client pour l'entraînement.

### Consommations réelles et dépassements

Dans **Ressources → Matériaux**, l'ingénieur renseigne la quantité prévue, la quantité utilisée cumulée et le prix unitaire. La saisie remplace le cumul ; elle n'ajoute pas une nouvelle sortie de stock. Par exemple, après 20 sacs puis 15 sacs utilisés, saisir 35 sacs consommés.

- Quantité utilisée supérieure à la quantité prévue : signalement sur la ligne et filtre des dépassements.
- Coût prévu = quantité prévue × prix unitaire ; coût utilisé = quantité utilisée × ce même prix.
- Total des coûts utilisés supérieur au budget du projet : alerte visible. Elle ne bloque pas la saisie et n'envoie pas automatiquement d'email.
- Un matériau déjà consommé ne peut pas être supprimé.

Limite actuelle : un seul prix par ligne, sans historique d'achats, ni prix prévu distinct du prix réel. Modifier le prix change donc les deux coûts. Le total concerne les matériaux et ne constitue pas un suivi complet des dépenses de main-d'œuvre, transport et autres frais. Il n'y a pas de circuit d'avenant automatique pour un dépassement.

### Emails

SMTP est intégré : vérification d'adresse, invitations, réinitialisation, sécurité et notifications métier selon les préférences. En développement, Mailpit reçoit les messages. En production, configurer `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `EMAIL_FROM` et le transport (`SMTP_STARTTLS=true` pour STARTTLS, ou `SMTP_USE_SSL=true` et `SMTP_STARTTLS=false` pour TLS implicite). Le compose conserve `SMTP_USER` comme alias de compatibilité. Une panne SMTP est journalisée ; aucun réessai persistant n'est prévu. L'intégration ne prouve pas la délivrabilité : un envoi réel avec le fournisseur configuré reste nécessaire.

## Données

| Table | Contenu |
|---|---|
| `references_couts` | Référentiel d'estimation (clé = code) |
| `simulations` | Simulations enregistrées par un client |
| `projets_reference` | Chantiers de référence (`saisie`, `import`, `projet`) |
| `modeles_prediction` | Modèles entraînés : paramètres et métriques (JSONB), un seul actif |
| `predictions` | Estimations de simulation et propositions de planning, avec leur statut de revue |
| `demandes_construction`, `evenements_demandes`, `etudes_techniques` | Demandes (référence `DEM-00001`), historique, étude (une par demande) |
| `services` | Catalogue des prestations (prix indicatifs) |
| `devis`, `lignes_devis` | Devis versionnés (`DEV-00001-V2`) et lignes |
| `projets`, `etapes_projet`, `taches`, `dependances_taches` | Projet (`PRJ-00001`), étapes, tâches et sous-tâches, dépendances |
| `mises_a_jour_avancement`, `photos_taches`, `materiaux` | Historique d'avancement, photos, matériaux |

| `affectations_main_oeuvre`, `estimations_projet`, `scenarios_planification` | Ressources, estimations et variantes du planning |
| `evenements_reception` | Historique de réception du chantier |
| `parametres_devis`, `predictions_devis`, `avenants_devis` | Paramètres, estimations et avenants des devis |
| `candidatures_demandes`, `affectations_demandes`, `scenarios_affectation` | Candidatures et affectations des ingénieurs |
| `parametres_mise_en_relation`, `messages_mise_en_relation`, `opportunites_favorites`, `signalements_opportunites` | Mise en relation et suivi des opportunités |

La [migration du schéma en français](base-de-donnees.md) conserve les données et les champs de l’API.

Photos de chantier : JPEG, PNG ou WebP de 8 Mo au plus. Le contenu est vérifié, l'image est ré-encodée en WebP (1 600 px au plus, métadonnées EXIF retirées) puis servie uniquement par une route authentifiée qui contrôle l'accès au projet. L'interface la télécharge avec le jeton et l'affiche via une URL `blob:`.

## Notifications

Les événements métier envoient un email au destinataire concerné, selon ses préférences (`/compte/notifications`) :

- affectation d'une demande ;
- étude validée ;
- devis transmis ou réponse du client ;
- projet créé ;
- changement d'état du chantier ;
- réception et clôture.

## Routes

Préfixe `/api/v1`. *Connecté* : jeton valide ; le résultat est ensuite filtré selon ce que l'utilisateur a le droit de voir.

| Méthode | Chemin | Rôle | Accès |
|---|---|---|---|
| `POST` | `/simulations/estimate` | Simuler sans enregistrer | Public (60/h par IP) |
| `GET` `POST` | `/simulations` | Mes simulations, enregistrer | `simulations.run` |
| `GET` `PUT` `DELETE` | `/simulations/{id}` | Une simulation ; renommer ou modifier (nouvelle estimation si les caractéristiques changent) | `simulations.run` |
| `POST` | `/simulations/{id}/estimate` | Relancer l'estimation | `simulations.run` |
| `GET` | `/demands` | Demandes visibles (filtre `status`) | Connecté |
| `POST` | `/demands` | Soumettre une demande | `demands.create` |
| `GET` | `/demands/engineers` | Ingénieurs affectables, charge et disponibilité | `demands.assign` |
| `GET` | `/demands/{id}` | Détail, historique, étude, devis | Connecté |
| `PUT` | `/demands/{id}` | Modifier avant prise en charge | `demands.create` |
| `POST` | `/demands/{id}/cancel` | Annuler (motif obligatoire) | Connecté (client propriétaire) |
| `POST` | `/demands/{id}/assign` | Affecter ou réaffecter un ingénieur | `demands.assign` |
| `PUT` | `/demands/{id}/visit` | Planifier, reporter ou annuler la visite | `studies.manage` |
| `PUT` | `/demands/{id}/study` | Enregistrer l'étude | `studies.manage` |
| `POST` | `/demands/{id}/study/validate` | Déclarer faisable ou non | `studies.manage` |
| `GET` | `/services` | Prestations actives | Connecté |
| `GET` `POST` | `/admin/services` | Catalogue complet, créer | `catalog.manage` |
| `PUT` | `/admin/services/{id}` | Modifier, archiver | `catalog.manage` |
| `GET` | `/quotes` | Devis visibles | Connecté |
| `POST` | `/demands/{id}/quotes` | Nouvelle version de devis | `quotes.manage_assigned` |
| `GET` | `/quotes/{id}` | Détail | Connecté |
| `GET` | `/quotes/{id}/pdf` | Export PDF généré par le serveur (même visibilité que le détail) | Connecté |
| `PUT` `DELETE` | `/quotes/{id}` | Modifier ou supprimer un brouillon | `quotes.manage_assigned` |
| `POST` | `/quotes/{id}/send` | Transmettre au client | `quotes.manage_assigned` |
| `POST` | `/quotes/{id}/respond` | Accepter, refuser, réviser | `quotes.respond` |
| `GET` | `/projects` | Projets visibles | Connecté |
| `GET` | `/projects/{id}` | Détail complet | Connecté |
| `PUT` | `/projects/{id}` | Nom, dates | `projects.manage_assigned` |
| `POST` | `/projects/{id}/transition` | Démarrer, suspendre, reprendre, terminer, rouvrir | `projects.manage_assigned` |
| `GET` | `/projects/{id}/critical-path` | Chemin critique | Connecté |
| `GET` | `/projects/{id}/history` | Historique du projet, du plus récent au plus ancien | Connecté |
| `POST` | `/projects/{id}/reception` | Valider la réception | `projects.receive` |
| `POST` | `/projects/{id}/close` | Clôturer | `projects.manage_assigned` |
| `POST` | `/projects/{id}/stages` | Ajouter une étape | `tasks.create` |
| `PUT` `DELETE` | `/projects/{id}/stages/{stage_id}` | Modifier, supprimer une étape | `tasks.create` |
| `POST` | `/projects/{id}/tasks` | Ajouter une tâche ou sous-tâche | `tasks.create` |
| `POST` | `/projects/{id}/planning/preview-dates` | Prévisualiser les dates ouvrées sans enregistrer | Ingénieur responsable avec `projects.read_assigned` |
| `PUT` | `/tasks/{id}` | Modifier une tâche | `tasks.update` |
| `DELETE` | `/tasks/{id}` | Supprimer une tâche | `tasks.create` |
| `PUT` | `/tasks/{id}/dependencies` | Définir les préalables | `tasks.update` |
| `POST` | `/tasks/{id}/progress` | Saisir l'avancement | `tasks.update` |
| `GET` | `/tasks/{id}/history` | Historique d'avancement | Connecté |
| `POST` | `/tasks/{id}/photos` | Ajouter une photo (60/h par utilisateur) | `tasks.update` |
| `GET` | `/projects/{id}/photos` | Liste des photos | Connecté |
| `GET` | `/projects/{id}/photos/{photo_id}/file` | Fichier d'une photo | Connecté |
| `DELETE` | `/projects/{id}/photos/{photo_id}` | Supprimer une photo | `tasks.update` |
| `POST` | `/projects/{id}/materials` | Ajouter un matériau | `projects.manage_assigned` |
| `PUT` `DELETE` | `/projects/{id}/materials/{material_id}` | Modifier, supprimer | `projects.manage_assigned` |
| `POST` | `/projects/{id}/planning/propose` | Proposer un planning | `tasks.create` |
| `POST` | `/projects/{id}/predictions/{prediction_id}/review` | Valider (et appliquer) ou rejeter | `predictions.validate` |
| `GET` `PUT` | `/admin/estimation/references` | Référentiel | `catalog.manage` |
| `GET` `POST` | `/admin/estimation/reference-projects` | Chantiers de référence | `catalog.manage` |
| `POST` | `/admin/estimation/reference-projects/import` | Import CSV | `catalog.manage` |
| `DELETE` | `/admin/estimation/reference-projects/{id}` | Supprimer | `catalog.manage` |
| `GET` | `/admin/estimation/models` | Modèles et métriques | `catalog.manage` |
| `POST` | `/admin/estimation/models/train` | Entraîner | `catalog.manage` |
| `POST` | `/admin/estimation/models/{id}/activate` | Activer une version | `catalog.manage` |
| `POST` | `/admin/estimation/models/deactivate` | Revenir aux règles | `catalog.manage` |

Ces lignes couvrent 65 opérations ; trois autres sont décrites dans l'espace de planification et trois dans les notifications. L'API compte 159 opérations au total : celles de la gestion des utilisateurs sont dans [api.md](api.md), et les 19 des documents juridiques dans [legal/IMPLEMENTATION.md](legal/IMPLEMENTATION.md#api).

## Écrans

| Chemin | Écran | Accès |
|---|---|---|
| `/simulation` | Simulation publique ; enregistrement pour le client | Public |
| `/espace` | Client : décisions attendues, puis projet principal (sinon parcours de la demande, sinon dernière simulation) et trois prochaines dates. Ingénieur : études et devis à traiter, puis chantiers, ceux en retard d’abord | Client ou ingénieur |
| `/simulations`, `/simulations/:id`, `/simulations/comparer` | Liste filtrée ; détail en cinq onglets, résumé imprimable ; comparaison de trois simulations au plus | `simulations.run` |
| `/demandes`, `/demandes/nouvelle`, `/demandes/:id`, `/demandes/:id/modifier` | Liste par statut, formulaire (pré-rempli depuis une simulation), détail en onglets : résumé (et affectation), caractéristiques, visite, étude, devis, historique | Client, ingénieur ou supervision |
| `/devis`, `/devis/:id` | Liste par statut ; éditeur de lignes avec catalogue et total en direct ; prestations par lot, réponse du client, écarts entre versions, échanges ; PDF | Client ou ingénieur |
| `/projets`, `/projets/:id` et ses pages `historique`, `planning`, `suivi`, `photos`, `materiaux`, `ouvriers`, `budget`, `documents`, `reception`, réparties en six rubriques | Liste par statut ; en-tête commun avec les transitions ; vue d'ensemble avec réglages et propositions de planning pour l'ingénieur | Client, ingénieur ou supervision |
| `/admin/estimation` | Référentiel, chantiers de référence (CSV), entraînement et activation des modèles | `catalog.manage` |
| `/admin/prestations` | Catalogue des prestations | `catalog.manage` |

## Notifications dans l'application

Chaque événement métier (affectation, visite, étude, devis, avancement, réception, clôture, annulation) crée une ligne dans la table `notifications`, **dans la même transaction** que l'action : une action refusée ne notifie personne. Une nouvelle demande prévient les comptes qui ont la permission `demands.assign`.

- Les préférences de *Mon compte › Notifications* ne règlent que les emails ; la cloche reçoit toujours l'événement.
- `GET /notifications` (pagination, `unread_only`), `POST /notifications/{id}/read`, `POST /notifications/read-all` : chacun n'accède qu'aux siennes (404 sinon).
- L'interface s'actualise chaque minute et au retour sur l'onglet. Elle s'arrête après 5 minutes sans activité, car chaque requête prolonge la session.
- Conservation : 90 jours (commande `purge`). Les notifications figurent dans l'export des données et sont effacées avec le compte.

## Espace client

Les règles d'affichage (parcours, décisions attendues, prochaines dates) sont dans `frontend/src/features/business/journey.ts`.

- **Projet principal** : celui que le client choisit, sinon le projet actif mis à jour le plus récemment. Le choix (un identifiant de projet) reste dans le navigateur.
- **Recherche** (bouton ou Ctrl+K) : filtre les listes que l'API accorde déjà à l'utilisateur ; aucune route ne lui est propre.
- **Budget** : estimation indicative, montant du devis accepté et matériaux restent séparés. L'application n'enregistre pas les paiements.
- **Lots d'un devis** : catégorie de la prestation du catalogue ; une ligne saisie à la main va dans « Autres prestations ».
- **Documents** : PDF des devis et planning en CSV, produits par l'application. Il n'y a pas de dépôt de fichiers.
- **Prédictions de planning** : réservées à l'ingénieur et à la supervision ; l'API ne les envoie pas au client.
- **Illustrations** : dessinées d'après les caractéristiques, et annoncées comme telles tant qu'un projet n'a pas de photo.

## Durées du planning proposé

À l'application d'une proposition, chaque durée est convertie en jours ouvrés (5 sur 7, un jour au minimum). Les dates suivent le même calendrier que le chemin critique (week-ends et jours fériés exclus) : les deux affichent donc les mêmes dates.

## Rubriques d'un projet

| Rubrique | Pages |
| --- | --- |
| Vue générale | Résumé, Journal |
| Planning | Planning |
| Suivi | Avancement, Photos |
| Ressources (masquée au client) | Matériaux, Main-d’œuvre |
| Finances (masquée au client) | Finances |
| Documents | Pièces du dossier, Réception |

Chaque page garde son adresse. **Mettre à jour l’avancement** ouvre directement la saisie depuis toutes les pages : l’ingénieur choisit la tâche, puis renseigne le constat. Les compteurs de la vue générale et du planning ouvrent la liste filtrée correspondante et ne comptent que les tâches élémentaires non archivées.

## Espace de planification

Dans **Projet → Planning** (`/projets/:id/planning`), les vues se répartissent en trois groupes. Sur mobile, le sélecteur **Vue** reprend ces groupes. Changer de vue conserve les filtres dans l’adresse.

| Groupe | Vues |
| --- | --- |
| Tâches | Tableau, Kanban |
| Dates | Gantt, Calendrier |
| Analyse | Vue d’ensemble, PERT, Estimations IA |

La vue **Estimations IA** regroupe les estimations des tâches et étapes et les propositions globales. Elle est réservée à l’ingénieur responsable et aux utilisateurs disposant de `projects.read_all`. Les propositions à examiner restent visibles dans le planning.

Le résumé permet de filtrer les **Échéances dépassées** et les tâches **Bloquées**. Une échéance est dépassée quand la fin prévue actuelle d’une tâche inachevée est passée. L’**écart sur la référence** compare le planning à celui figé au démarrage. **Outils** réunit l’optimisation et le recalcul des dates selon les droits de l’utilisateur. **Exporter**, près du compteur de résultats, tient compte des filtres pour le CSV. Dans cette rubrique, les paramètres du projet sont dans le menu **⋯** de l’en-tête et le devis accepté dans **Détails du projet et raccourcis**.

Dans le tableau, le **+** d’une étape ajoute une tâche principale. Le **+** d’une tâche ajoute une sous-tâche dans la même étape. Le formulaire reprend automatiquement le rattachement choisi. Pour le modifier ensuite, ouvrir la tâche puis **Modifier → Déplacer la tâche**.

L’ingénieur fixe l’ordre des étapes. Dans chaque groupe, les tâches sont classées par début prévu croissant. Les dates identiques conservent l’ordre des positions enregistrées et les tâches sans date viennent en dernier. Un parent reste au-dessus de ses sous-tâches et prend la date de début de la première. Le tri conserve les dates et les dépendances.

Le formulaire transmet `start_date` et `duration_days` pour prévisualiser le début ouvré et la fin incluse. Un début non ouvré est reporté au jour ouvré suivant. Une durée de zéro correspond à un jalon. Si le début ou la durée manque, la tâche peut être enregistrée sans fin calculée. À la création ou lors d’un changement de calendrier, le serveur refait le calcul si `end_date` est omis. Renommer une tâche conserve ses dates, sa nature, sa quantité cible et son unité.

| Action | Route | Règles |
| --- | --- | --- |
| Déplacer ou redimensionner | `PUT /tasks/{id}/schedule` | Début un jour ouvré ; sans date de fin, la durée est conservée ; refusé pour une tâche découpée ou terminée |
| Recalculer | `POST /projects/{id}/planning/recalculate` | Replace au plus tôt les tâches non commencées ; une tâche commencée garde ses dates ; rien n'est placé dans le passé pendant les travaux |
| Bloquer, débloquer | `PUT /tasks/{id}/blocked` | Motif obligatoire pour bloquer ; conservé dans l'historique ; l'avancement ne change pas |

- Le formulaire d’étape demande uniquement son nom. Le glisser-déposer change l’ordre d’affichage sans déplacer les tâches dans le temps. Les dépendances sont définies entre les tâches.
- Les étapes reprennent les dates extrêmes des tâches non archivées sans sous-tâches. Leur durée couvre les jours ouvrés de cette période, bornes incluses. Les travaux parallèles ne sont comptés qu’une fois. Une étape vide reste sans dates. Si une date manque, le tableau indique « Planning incomplet » et masque la durée et l’écart.
- L’avancement de chaque étape est pondéré par les durées prévues positives de ses tâches élémentaires. Les jalons n’ont aucun poids. Le suivi global conserve sa pondération de référence des travaux. La comparaison IA d’une étape reste indicative.
- L’écart de fin compare la dernière fin prévue à la dernière fin de référence des mêmes tâches, en jours ouvrés. Avant le démarrage, la durée et les dates de référence suivent ensemble le planning. Elles sont figées au démarrage des travaux. Une tâche ajoutée ensuite prend pour référence sa première période complète. Les alertes de blocage, de retard signalé et de dépassement d’échéance restent distinctes. Une tâche en retard peut conserver assez de marge pour ne pas retarder son étape.
- La duplication d’une étape reprend ses tâches actives, leur hiérarchie et leurs dépendances internes. La copie reste à planifier et ne reprend aucun relevé. La suppression exige confirmation et reste interdite en présence d’historique ou de liens à préserver.
- Une révision du calendrier compare les dates prévues avant et après modification. Une tâche commencée conserve son début. Sa fin peut être révisée à partir d’aujourd’hui. Les dates des tâches bloquées ou terminées sont verrouillées et celles des groupes dépendent des sous-tâches.
- Si une tâche finit plus tard, ses successeurs non commencés sont décalés uniquement s’ils ne commencent pas après la nouvelle fin. Une tâche commence au plus tôt le jour ouvré suivant la fin de son préalable, comme dans le recalcul et le chemin critique. Un jalon peut partager ce dernier jour et une durée fractionnaire en libère le reste. Un conflit avec un successeur déjà commencé ou bloqué annule toute la modification. Les branches indépendantes conservent leurs dates. Un raccourcissement laisse la marge disponible jusqu’au prochain recalcul explicite.
- **Échéance contractuelle** : date promise au client, fixée par le devis accepté puis par les avenants acceptés. Le planning ne la modifie jamais.
- **Fin prévisionnelle** : dernière fin des tâches actives quand elles sont toutes datées. Sur un planning incomplet, elle peut seulement être repoussée. L’écart avec l’échéance contractuelle est donné en jours calendaires et un dépassement est signalé.
- **Tâches archivées** : exclues du chemin critique, du recalcul, de la fin prévisionnelle, des regroupements et des jalons.
- **Chemin critique** : après le démarrage, une tâche commencée ou bloquée garde ses dates et rien d’inachevé n’est placé avant aujourd’hui. Une tâche achevée n’est plus critique.
- **Changement de fin prévisionnelle** : inscrit au journal avec l’ancienne et la nouvelle date, et annoncé au client dans l’application. Une annonce non lue est mise à jour au lieu d’être répétée.
- **Date du constat** : modifiable dans le passé, jamais dans le futur, ni avant le début des travaux ou le dernier relevé. Le journal garde aussi la date de saisie.
- **Alertes du client** : arrêts de travaux et retards signalés avec leur motif, puis dépassements d’échéance. Les contrôles techniques du planning restent réservés à l’ingénieur.
- **Démarrage et reprise** : le démarrage liste les tâches au planning incomplet. Après une suspension, le recalcul des dates est proposé et reste à confirmer.
- **Gantt** : orange pour le chemin critique, rouge pour une échéance dépassée, barre grise pour la référence figée au démarrage. Les week-ends et les jours fériés sont grisés.
- **Statut** : il découle de l'avancement. Déposer une carte du Kanban ouvre la saisie correspondante, sans valeur proposée vers « En cours ». Les tâches archivées y sont masquées par défaut.
- **Dates réelles** : date du constat de la première saisie au-dessus de 0 % et du passage à 100 %, d'après l'historique.
- **Marge libre** : retard possible sans décaler la tâche suivante. **Marge totale** : sans décaler la fin du projet. Toutes deux sont calculées ; le **repère personnel** de l’ingénieur est une note distincte qui ne modifie aucun calcul.
- **Priorité** : faible, normale, élevée ou urgente. Elle départage les solutions de durée et de pic identiques dans le mode durée.

### Optimiser le planning sous contraintes

Dans **Projet → Planning → Outils → Optimiser le planning**, l’ingénieur responsable doté de
`tasks.update` peut simuler plusieurs hypothèses. Le bouton **Modifier les réglages**
permet de réexaminer un scénario après une absence ou une saisie d’avancement.
L’écran demande la priorité et seulement les informations inconnues : effectif, frais en mode coût,
date de reprise d’un retard signalé. Le résultat annonce la date de fin et les tâches à
déplacer. Le Gantt replié montre les anciennes dates sous les propositions. La comparaison reste
consultable sur un dossier verrouillé.

| Action | Route | Effet |
| --- | --- | --- |
| Historique | `GET /projects/{id}/planning/scenarios` | Consulte les instantanés, objectifs, contraintes et décisions du chantier. |
| Simuler | `POST /projects/{id}/planning/scenarios` | Enregistre une solution réalisable sans déplacer les tâches. |
| Confirmer | `POST /projects/{id}/planning/scenarios/{scenario_id}/apply` | Vérifie le dossier sous verrou et met à jour les dates et la fin prévue en une transaction. |

Un scénario déjà appliqué, un changement du planning, des affectations, du coût des
matériaux ou du jour local impose une nouvelle simulation. La référence des tâches et
les modèles ML restent intacts. Les contraintes choisies appartiennent au scénario.
Le recalcul CPM classique reste indépendant.

- **Durées**. CP-SAT travaille sur les jours ouvrés du calendrier malgache existant.
  Les tâches élémentaires utilisent la durée validée, y compris une estimation ML05
  appliquée. Le reste à faire est arrondi au jour supérieur. Une tâche en cours garde
  son début et sa reprise peut attendre le retour de l’équipe. Le travail restant se
  déroule sans interruption en jours ouvrés. Un jalon ne consomme aucun effectif.
- **Précédences**. Les parents couvrent leurs sous-tâches. Un délai technique exprimé
  en jours ouvrés s’applique à tous les successeurs directs. Le chemin critique CPM
  inclut ces délais. Les contraintes de capacité peuvent encore allonger le chantier.
- **Équipe**. Seuls les besoins numériques validés des tâches élémentaires consomment la
  capacité du projet. Le planning appliqué fournit la capacité initiale. À défaut,
  l’ingénieur la saisit. Les coûts des affectations restent inclus dans les indicateurs.
- **Incidents**. Une date de reprise, un motif et éventuellement un matériau du chantier
  bornent le début ou la reprise d’une tâche. Les réductions temporaires d’effectif se
  cumulent sur les jours concernés. Le scénario conserve ces contraintes et les périodes
  de mobilisation. L’interface ne transmet que les retards ouverts dans le suivi ; les réductions d’effectif,
  dates verrouillées, délais techniques et date limite restent disponibles par l’API.
  Si la capacité bloque le planning, un second calcul de cinq secondes recherche un
  effectif suffisant en conservant toutes les autres contraintes.
- **Objectifs**. Par défaut, la durée minimale prime puis le pic d’effectif restant.
  Le mode ressources inverse cet ordre. Le coût additionne matériaux et main-d’œuvre
  chiffrés, frais par jour ouvré et mobilisation par personne au pic. Les quantités et
  tarifs enregistrés restent fixes. Sans frais variables, le mode coût est indisponible.
  Le retard est exprimé en jours calendaires par rapport à l’échéance contractuelle, à défaut à la fin de référence.
- **Limites**. Le calcul accepte 500 tâches actives sur vingt ans et cinq secondes de
  recherche CP-SAT. Une solution réalisable sans preuve d’optimalité est signalée.
  Les erreurs `planning_infeasible` et `planning_timeout` distinguent une incompatibilité
  prouvée d’une recherche sans résultat dans le délai.

### Affectations groupées

Dans **Administration → Mise en relation**, sélectionner les demandes soumises en recherche
assistée. Les critères de qualification et de spécialité sont facultatifs et filtrent les
libellés déclarés par les ingénieurs. Le moteur réutilise les profils actifs et vérifiés,
les régions et les pondérations du matching. Les invitations en attente non expirées
réduisent la capacité disponible pour la simulation. Une affectation supplémentaire
prime sur le cumul de tous les scores du lot.

Les routes GET et POST `/admin/matching/scenarios` consultent et créent les simulations.
POST `/admin/matching/scenarios/{scenario_id}/apply` revérifie les données sous verrou,
clôt le scénario et transmet les recommandations sélectionnées aux clients.
Une recommandation ne réserve aucune place. L’invitation par le client et la confirmation
par l’ingénieur restent nécessaires.

### Devis détaillé et cycle du projet (décembre 2026)

L’ingénieur prépare le devis en quatre vues : informations du dossier, prestations regroupées par lot,
conditions et montants, puis aperçu. Les coordonnées et le chantier sont préremplis et conservés dans
la version du devis. Une version envoyée est figée ; une révision crée une nouvelle version.
L’administrateur règle le taux de TVA proposé dans le catalogue des prestations. Le réglage initial
est vide : l’ingénieur doit choisir explicitement un taux avant transmission, y compris zéro.
Un changement de réglage ne modifie aucun devis existant.

La liste des devis affiche une ligne par devis : projet, montant et état. Seul un devis ou un avenant à
examiner par le client porte un bouton. Les états sans devis ne sont pas proposés dans les filtres ; le
PDF, la demande et le projet s’ouvrent depuis le devis.

Le devis transmis se lit comme un document, sur une seule colonne : prestations, total aligné sous les
montants, conditions, puis décision du client. Il n’y a pas de récapitulatif latéral. Les informations
du projet et l’historique des versions sont repliés à la fin. Dans l’éditeur, le total reste dans la
barre du bas ; la remise, la description, le lot et la prestation du catalogue d’une ligne sont dans
« Plus d’options ».

Les montants suivent cet ordre : somme des lignes HT arrondies au centime, remise en pourcentage ou
en ariary sur le HT, TVA sur le HT net, total TTC, acompte en pourcentage ou en ariary sur le TTC.
L’acompte est demandé ; il ne représente pas un paiement enregistré. L’aperçu et le PDF utilisent
les mêmes montants. Les anciens devis conservent leur total avec la mention « détail fiscal non
renseigné ». Le client peut accepter, refuser ou demander une révision ; ses remarques sont obligatoires
pour une révision. L’acceptation crée un seul projet, reprend le TTC et les dates proposées.

La page Projet s’ouvre en liste, avec recherche, filtres, dates et actions directes. Le dossier utilise
quatre rubriques permanentes : Résumé, Planning, Finances (Budget, Matériaux), Dossier (Documents,
Photographies, Historique). Réception apparaît au stade concerné. Sur mobile, un sélecteur remplace
la navigation latérale. Les liens directs existants restent valables.

Avant démarrage, l’ingénieur peut modifier le début prévu. Si des tâches sont déjà datées, il choisit
explicitement entre conserver leurs dates et décaler le planning. Le décalage utilise les jours ouvrés
du planning et conserve les écarts entre tâches ; les tâches sans dates restent sans dates. Après
le démarrage, la date de début est protégée. Les changements sont historisés et le client est averti.

Seul un administrateur disposant de `projects.cancel` peut annuler un projet non démarré, avec un
motif obligatoire. L’annulation est définitive : le projet devient consultable en lecture seule, avec
son devis, ses tâches et son historique conservés. Le client et l’ingénieur sont avertis.

Décisions UX : Gestalt regroupe finances et pièces du dossier ; Hick limite les choix simultanés aux
sous-rubriques actives ; Tesler préremplit les informations et propose le report ; Fitts donne une
place stable à l’action principale ; Jakob conserve liste, fil d’Ariane et navigation familière.

### Suivi et journal du chantier

Dans **Projet → Suivi**, choisir une date pour consulter les travaux en fin de journée à Madagascar. La courbe et le rapport PDF comparent le dernier relevé de chaque tâche au temps ouvré écoulé sur son calendrier de référence. L’écart est le réalisé moins le prévu, en points. Une valeur négative indique un retard sur la prévision. Le dépassement de la fin de référence est affiché séparément.

Le périmètre est celui des travaux actuels, sans tâches mères ni tâches archivées. Les totaux sont pondérés par les durées de référence positives. Une tâche sans durée reste visible individuellement. Si une tâche pondérée manque de dates, la prévision globale et l’écart sont indisponibles. Les rapports passés reconstituent les relevés avec le périmètre actuel. Ils ne figent pas les versions successives du projet.

- Pour la journée en cours, l’ingénieur ouvre **Relevé** et saisit un pourcentage ou une quantité de travaux. Il peut signaler un retard ou le résoudre par une observation sans changer le pourcentage. La fin des travaux lève automatiquement le retard signalé.
- **Bloquer** suspend la saisie de la tâche jusqu’au déblocage explicite. Le journal conserve les motifs et les observations de reprise. Une simulation de planning ne constitue pas un signalement.
- **Journal** regroupe les événements par journée. Les filtres de date, de tâche et de type se combinent. Les photos se rattachent à la tâche et au jour du dépôt. Le client consulte le suivi et télécharge son rapport en lecture seule.
- La planification conserve les effectifs et les quantités et prix prévus. L’interface ne demande ni affectation individuelle ni consommation de matériaux. Les données historiques restent conservées.

Les routes GET `/projects/{project_id}/progress-report` et `/projects/{project_id}/progress-report/pdf` acceptent le paramètre facultatif `day=AAAA-MM-JJ`. Le signalement passe par `POST /tasks/{task_id}/progress` avec `delay` à vrai pour l’ouverture, à faux pour la résolution et omis pour un relevé ordinaire.

### Préremplissage de l’optimisation

À l’ouverture de **Travaux → Outils → Optimiser le planning**, l’effectif du chantier est repris et affiché ; « Modifier l’effectif » permet de le changer. S’il est inconnu, le formulaire propose celui du dernier scénario, puis celui d’une estimation validée ou le besoin maximal d’une tâche restante. Ce dernier chiffre est une suggestion à vérifier.

La priorité et les frais viennent du dernier scénario appliqué ou, à défaut, du dernier calcul. « Modifier les réglages » repart d’un scénario choisi. Les autres contraintes d’un ancien scénario (absences, dates verrouillées, délais techniques, date limite) ne sont pas reprises.

Un retard ouvert dans **Suivi** est pris en compte avec son motif et sa date de reprise. La date peut venir d’un calcul antérieur du même signalement. Si elle est inconnue, c’est la seule information demandée. Les tâches bloquées restent figées. La résolution d’un retard invalide les propositions antérieures, même à pourcentage inchangé.

### Tableau et formulaires du planning

Le tableau ne montre que ce qui sort de l’ordinaire : une priorité n’apparaît que si elle n’est pas « Normale », un écart que s’il n’est pas nul. Les matériaux d’une tâche se consultent dans sa fiche.

Le formulaire d’une tâche affiche le nom, la durée et l’effectif prévu. Le début est proposé d’après le projet et les tâches préalables ; les dates calculées sont affichées avant l’enregistrement. **Plus d’options** regroupe les tâches préalables, le début, le mode de calcul du calendrier, la quantité, la priorité, le responsable, le repère personnel, la description et le déplacement de la tâche. Les valeurs repliées sont conservées, et une erreur dans l’une d’elles rouvre la section.

La saisie d’avancement propose la date du jour ; **Modifier la date** permet de saisir un constat antérieur.

### Signaler un retard sur une tâche

Dans **Projet → Travaux → Tableau**, le menu **⋯** de chaque étape regroupe **Modifier**, **Dupliquer** et **Supprimer**. Le bouton **+** ajoute une tâche.

Sur un projet planifié ou en cours, le menu **⋯** d’une tâche permet aussi de signaler ou résoudre un retard. L’ingénieur précise le motif et, si elle est connue, la date de reprise. Pour une tâche découpée, il peut choisir une ou toutes ses sous-tâches admissibles. Les jalons et les tâches archivées, bloquées, achevées ou validées sont exclus.

La route `POST /projects/{project_id}/stages/{stage_id}/delay` enregistre ensemble les signalements des tâches sélectionnées. Le client les retrouve dans le journal. **Enregistrer et optimiser** ouvre ensuite la simulation avec le motif et la date de reprise renseignés. Seule la validation d’un scénario déplace les dates.

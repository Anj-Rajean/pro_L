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

**Visite technique :** l'ingénieur affecté planifie, reporte ou annule le rendez-vous. Deux visites du même ingénieur à moins de 2 heures sont refusées ; le client est prévenu par email.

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

L’aperçu public `POST /ai/simulation` utilise les modèles expérimentaux du dossier `models/ml_complet`, la région et les détails de construction. L’enregistrement par `POST /simulations` recalcule une estimation avec les caractéristiques du dossier. Les résultats peuvent donc différer.

**Calcul par règles du dossier.** Le coût dépend de la surface, du tarif au m² du type de construction, de la toiture, de la finition, des niveaux et du nombre de pièces. La région ne participe pas à ce calcul. Ce calcul donne aussi la durée, la main-d'œuvre et les quantités de matériaux (ciment, briques, sable, gravier, fer, tôle…). Toutes les valeurs viennent du **référentiel** (`cost_references`), modifiable par l'administrateur (`/admin/estimation`).

> Les valeurs initiales sont des **ordres de grandeur de démonstration**, pas des prix du marché vérifiés. Elles doivent être ajustées avant toute utilisation réelle. Le seed ne les crée que si elles manquent et ne réécrit jamais une valeur modifiée.

**Modèle appris** (facultatif) : régression ridge écrite en Python pur (aucune dépendance numérique), entraînée sur les chantiers de référence. Ces chantiers sont saisis, importés par CSV (import tout ou rien, erreurs listées par ligne) ou ajoutés automatiquement à la clôture d'un projet. Un chantier issu d'un projet IOLTY ne sert à l'entraînement que si son client a donné, et n'a pas retiré, l'accord facultatif « Améliorer les modèles d'estimation ». L'entraînement exige au moins 15 chantiers. Le modèle est évalué par validation croisée (5 blocs, ou 3 en dessous de 25 chantiers) **contre le calcul par règles** (MAE, MAPE, R²). Si elle est demandée, l’activation automatique exige une MAPE du coût strictement meilleure et une MAPE de durée au moins aussi bonne que celles des règles. Les anciennes versions conservent leur statut. Les projets supprimés sont écartés des futurs entraînements, comme ceux dont le consentement est retiré. Les versions déjà entraînées ne sont pas recalculées. Le montant collecté à la clôture est le budget issu du devis accepté, à distinguer des dépenses réelles. À l'usage, si le coût au m² prédit sort de l'intervalle 0,3 à 3 fois celui du calcul par règles, ou si la durée sort de 0,5 à 60 mois, le calcul par règles est utilisé à la place. L'administrateur peut activer une autre version ou revenir aux règles.

**Planning proposé** : à partir des caractéristiques et de la durée estimée, un gabarit d'étapes (installation, fondations, élévation, toiture, second œuvre, finitions…) répartit les jours ouvrés, les effectifs et les matériaux par tâche, avec leurs dépendances. Il n'est appliqué au projet (étapes, tâches datées, dépendances, matériaux) qu'après validation par l'ingénieur (RG15).

Chaque estimation enregistrée indique sa méthode (`regles` ou `modele` avec sa version), d'éventuels avertissements de cohérence et la mention « estimation indicative, non contractuelle ».

## Données

| Table | Contenu |
|---|---|
| `cost_references` | Référentiel d'estimation (clé = code) |
| `simulations` | Simulations enregistrées par un client |
| `reference_projects` | Chantiers de référence (`saisie`, `import`, `projet`) |
| `prediction_models` | Modèles entraînés : paramètres et métriques (JSONB), un seul actif |
| `predictions` | Estimations de simulation et propositions de planning, avec leur statut de revue |
| `construction_requests`, `request_events`, `technical_studies` | Demandes (référence `DEM-00001`), historique, étude (une par demande) |
| `services` | Catalogue des prestations (prix indicatifs) |
| `quotes`, `quote_lines` | Devis versionnés (`DEV-00001-V2`) et lignes |
| `projects`, `stages`, `tasks`, `task_dependencies` | Projet (`PRJ-00001`), étapes, tâches et sous-tâches, dépendances |
| `progress_updates`, `task_photos`, `materials` | Historique d'avancement, photos, matériaux |

Migration : `backend/alembic/versions/20261206_c7fe9407ce72_modules_metier.py` (création de tables et d'index uniquement).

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
| `/espace` | Client : compteurs, projet principal, décisions attendues, parcours, prochaines dates, activité. Ingénieur : accès aux modules | Client ou ingénieur |
| `/simulations`, `/simulations/:id`, `/simulations/comparer` | Liste filtrée ; détail en cinq onglets, résumé imprimable ; comparaison de trois simulations au plus | `simulations.run` |
| `/demandes`, `/demandes/nouvelle`, `/demandes/:id`, `/demandes/:id/modifier` | Liste par statut, formulaire (pré-rempli depuis une simulation), détail en onglets : résumé (et affectation), caractéristiques, visite, étude, devis, historique | Client, ingénieur ou supervision |
| `/devis`, `/devis/:id` | Liste par statut ; éditeur de lignes avec catalogue et total en direct ; prestations par lot, réponse du client, écarts entre versions, échanges ; PDF | Client ou ingénieur |
| `/projets`, `/projets/:id` et ses onglets `planning`, `budget`, `materiaux`, `photos`, `documents`, `historique`, `reception` | Liste par statut ; en-tête commun avec les transitions ; vue d'ensemble avec réglages et propositions de planning pour l'ingénieur | Client, ingénieur ou supervision |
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

## Espace de planification

Onglet `/projets/:id/planning` : vue d'ensemble, tableau, Gantt, calendrier, Kanban et PERT. Toutes les vues lisent le même détail de projet et ouvrent les mêmes fenêtres de saisie. Les filtres sont dans l'adresse et restent actifs d'une vue à l'autre. Le client et l'administrateur consultent sans modifier.

| Action | Route | Règles |
| --- | --- | --- |
| Déplacer ou redimensionner | `PUT /tasks/{id}/schedule` | Début un jour ouvré ; sans date de fin, la durée est conservée ; refusé pour une tâche découpée ou terminée |
| Recalculer | `POST /projects/{id}/planning/recalculate` | Replace au plus tôt les tâches non commencées ; une tâche commencée garde ses dates ; rien n'est placé dans le passé pendant les travaux |
| Bloquer, débloquer | `PUT /tasks/{id}/blocked` | Motif obligatoire pour bloquer ; conservé dans l'historique ; l'avancement ne change pas |

- **Déplacer une tâche ne décale pas les suivantes** : un chevauchement apparaît dans les points d'attention du projet, et le recalcul les replace.
- **Statut** : il découle de l'avancement. Déposer une carte du Kanban ouvre la saisie correspondante.
- **Dates réelles** : première saisie au-dessus de 0 % et passage à 100 %, d'après l'historique.
- **Marge libre** : retard possible sans décaler la tâche suivante. **Marge totale** : sans décaler la fin du projet.
- **Priorité** : faible, normale, élevée ou urgente. Elle sert à filtrer et à repérer ; elle ne change pas le calcul des dates.

# IOLTY en français

## Caractéristiques de la construction

La classe `Caracteristiques` (`CharacteristicsColumns` dans le code) regroupe sept attributs communs aux simulations, aux demandes et aux chantiers de référence. Les six premiers alimentent le calcul décrit au tableau 16. La région est enregistrée séparément du calcul.

| Colonne | Attribut du modèle logique | Libellé à afficher | Valeurs |
|---|---|---|---|
| surface | surface | Surface habitable (m²) | 9 à 2 000 |
| levels | niveaux | Nombre de niveaux | 1 à 5 |
| rooms | pieces | Nombre de pièces | 1 à 40 |
| construction_type | typeConstruction | Type de construction | Maçonnerie en briques, béton armé, bois ou construction mixte |
| roof_type | typeToiture | Type de toiture | Tôle, tuiles ou dalle |
| finish_level | finition | Niveau de finition | Économique, standard ou haut standing |
| region | region | Région | Facultative, 60 caractères au maximum |
| cost | cout | Coût estimé | Ariary |
| duration_months | duree | Durée estimée | Mois |
| resources | ressources | Ressources | Effectifs et matériaux |

## Vérification du mémoire

Dans le PDF de Nancy, la section 5.1 présente le dictionnaire au tableau 26, page 39. Les rubriques suivent la forme `actionAudit`. Dans IOLTY, le tableau 14 de la section 5.1 reprend cette convention et distingue les entités. Par exemple, `quotes.status` devient `statutDevis` dans le dictionnaire et `Devis (… statut …)` dans la section 5.6.

Les 136 titres des niveaux 1 à 4 figurent dans la table des matières finale. Le sommaire initial est limité aux deux premiers niveaux. Les deux inventaires de niveau 5 restent dans le corps du texte. Nancy consacre son chapitre 6 à la conception détaillée. IOLTY place les diagrammes de conception au chapitre 5 et réserve le chapitre 6 à la prédiction. Le chapitre 2 d’IOLTY ne contient aucun texte entre son titre et le chapitre 3. Ajouter une présentation factuelle de l’établissement d’accueil avant dépôt.

Dans Word ou WPS, actualiser les champs du document, choisir la mise à jour complète du sommaire, des listes et de la table des matières, puis contrôler les pages dans le PDF exporté. Conserver le résumé anglais comme dans le modèle de Nancy.

## Tables du modèle logique

| PostgreSQL | Nom français proposé |
|---|---|
| `users` | `Utilisateur` |
| `roles` | `Role` |
| `permissions` | `Permission` |
| `role_permissions` | `RolePermission` |
| `client_profiles` | `Client` |
| `engineer_profiles` | `Ingenieur` |
| `user_invitations` | `Invitation` |
| `notification_preferences` | `Preference` |
| `notifications` | `Notification` |
| `simulations` | `Simulation` |
| `predictions` | `Prediction` |
| `prediction_models` | `Modele` |
| `reference_projects` | `ChantierReference` |
| `cost_references` | `Tarif` |
| `construction_requests` | `Demande` |
| `request_events` | `HistoriqueDemande` |
| `technical_studies` | `EtudeTechnique` |
| `services` | `Prestation` |
| `quotes` | `Devis` |
| `quote_lines` | `DetailDevis` |
| `projects` | `Projet` |
| `project_stages` | `Etape` |
| `tasks` | `Tache` |
| `task_dependencies` | `Dependance` |
| `progress_updates` | `Avancement` |
| `task_photos` | `Photo` |
| `materials` | `Materiau` |

## Tables techniques et juridiques

| PostgreSQL | Nom français proposé |
|---|---|
| `audit_logs` | `Journal` |
| `user_sessions` | `Session` |
| `refresh_tokens` | `JetonRenouvellement` |
| `password_reset_tokens` | `JetonReinitialisation` |
| `email_verification_tokens` | `JetonVerification` |
| `login_attempts` | `TentativeConnexion` |
| `rate_limit_events` | `LimitationAcces` |
| `known_devices` | `Appareil` |
| `user_identities` | `Identite` |
| `oauth_login_tickets` | `TicketConnexion` |
| `legal_documents` | `Document` |
| `legal_document_versions` | `VersionDocument` |
| `user_legal_acceptances` | `Acceptation` |
| `user_privacy_preferences` | `Confidentialite` |
| `user_privacy_preference_history` | `HistoriqueConfidentialite` |
| `user_mfa` | `DoubleAuthentification` |
| `mfa_recovery_codes` | `CodeSecours` |
| `mfa_challenges` | `Verification` |
| `security_policy` | `RegleSecurite` |

La table de suivi des migrations `alembic_version` est gérée par Alembic. Le fichier CSV joint détaille les 245 rubriques du tableau 14. Les colonnes communes `created_at` et `updated_at` deviennent `dateCreation` et `dateModification`.

## Franciser toute l’application

1. Dans `frontend/src/lib`, centraliser les libellés français. Dans `frontend/src/features` et `components`, les appliquer aux menus, formulaires, tableaux, graphiques, messages de chargement, erreurs, textes alternatifs et libellés accessibles. Afficher « Béton armé » pour `beton_arme` et envoyer le code initial à l’API.
2. Dans `backend/app`, traduire les messages de validation, les notifications, les courriels, les devis PDF et les intitulés des exports. Conserver les codes d’erreur et les clés JSON. Pour les imports CSV, accepter les en-têtes français via une correspondance avec les noms attendus dans `estimation/service.py`.
3. Déclarer la langue française dans le HTML. Formater les nombres avec `Intl.NumberFormat('fr-FR')`, afficher les montants en ariary et les dates avec `Intl.DateTimeFormat('fr-FR', {timeZone: 'Indian/Antananarivo'})`. Conserver les dates UTC en base.
4. Vérifier les parcours visiteur, client, ingénieur et administrateur, y compris les erreurs, les courriels et les PDF. Comparer les résultats de simulation avant et après traduction avec les mêmes valeurs.
5. Pour le mémoire, harmoniser les libellés des diagrammes dans leurs fichiers sources, puis réinsérer les figures. Garder les noms réels dans les extraits de code, les chemins et les captures PostgreSQL.
6. Si les noms physiques doivent aussi changer, préparer une migration Alembic réversible sur une copie de la base, adapter les modèles SQLAlchemy et les requêtes SQL, puis tester les relations, les volumes de données et le retour arrière. Cette opération est facultative pour une interface française.


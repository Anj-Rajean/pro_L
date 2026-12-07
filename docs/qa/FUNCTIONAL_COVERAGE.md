# Couverture fonctionnelle

État au 7 décembre 2026, branche `feature/modules-metier`. `FIXED` : une anomalie a été trouvée, corrigée et retestée. Les fonctions `NOT_IMPLEMENTED` ont été constatées absentes de la liste des routes OpenAPI et des tables PostgreSQL ; elles figurent dans la mission, pas toutes dans `boky.docx`.

| Statut | Nombre |
|---|---|
| BLOCKED | 2 |
| FIXED | 18 |
| NOT_APPLICABLE | 1 |
| NOT_IMPLEMENTED | 15 |
| PASSED | 25 |
| **Total** | 61 |

| ID | Module | Acteur | Fonctionnalité | Écran | Endpoint | Tables | Tests | Tests manquants | Statut | Anomalies |
|---|---|---|---|---|---|---|---|---|---|---|
| F01 | Utilisateurs | Visiteur | Inscription et vérification de l’email | /inscription | POST /auth/register, /auth/verify-email | users, email_verification_tokens | test_auth_flow, auth.spec | — | PASSED | — |
| F02 | Utilisateurs | Tous | Connexion, déconnexion, renouvellement et révocation des sessions | /connexion | /auth/login, /refresh, /logout(-all) | user_sessions, refresh_tokens | test_auth_flow, test_critical_refusals, auth.spec | — | FIXED | BUG-14 |
| F03 | Utilisateurs | Tous | Mot de passe oublié, changement | /mot-de-passe-oublie | /auth/forgot-password, /reset-password, /change-password | password_reset_tokens | test_auth_flow, auth.spec | — | PASSED | — |
| F04 | Utilisateurs | Tous | MFA TOTP, codes de récupération, obligation par rôle | /compte/securite | /auth/mfa/* | user_mfa, mfa_recovery_codes, mfa_challenges | test_mfa, test_critical_refusals, mfa-admin.spec | — | PASSED | — |
| F05 | Utilisateurs | Tous | Connexion Google (échange réel avec Google) | /connexion | /auth/google/* | user_identities | test_google (échange simulé) | Échange avec les serveurs de Google : identifiants OAuth absents | BLOCKED | — |
| F06 | Utilisateurs | Tous | Profil, photo, email, préférences | /compte/* | /users/me* | users, client_profiles, engineer_profiles | test_profile, auth.spec | — | PASSED | — |
| F07 | Utilisateurs | Tous | Export et suppression de ses données | /compte/donnees | /users/me/export, /delete | users | test_privacy, privacy.spec | — | PASSED | — |
| F08 | Utilisateurs | Admin | Invitations, comptes, rôles, permissions, politique de sécurité | /admin/* | /admin/users, /invitations, /roles, /security-policy | users, roles, user_invitations | test_admin*, mfa-admin.spec | — | PASSED | — |
| F09 | Utilisateurs | Admin | Journal d’audit | /admin/audit | GET /admin/audit-logs | audit_logs | test_admin, mfa-admin.spec | — | FIXED | BUG-19 |
| F10 | Utilisateurs | Admin | Protection du dernier administrateur | /admin/utilisateurs | /admin/users/{id}/suspend | users | test_last_admin_protection | — | PASSED | — |
| F11 | Simulation | Visiteur | Estimation publique par règles, sans enregistrement | /simulation | POST /simulations/estimate | cost_references | test_simulation, test_qa_scenarios (6 maisons), business.spec | — | PASSED | — |
| F12 | Simulation | Client | Enregistrer, relire, supprimer, réutiliser dans une demande | /simulations | /simulations | simulations, predictions | test_simulation, business.spec | — | PASSED | — |
| F13 | Simulation | Client | Comparer plusieurs simulations | — | — | — | — | — | NOT_IMPLEMENTED | — |
| F14 | Simulation | Visiteur | Terrain, nature du sol, pente, type de fondation dans la simulation | — | — | — | — | — | NOT_IMPLEMENTED | — |
| F15 | Demandes | Client | Créer (avec ou sans simulation), modifier avant affectation, annuler | /demandes/* | /demands | construction_requests, request_events | test_workflow, business.spec | — | PASSED | — |
| F16 | Demandes | Client | Brouillon, documents et photos joints à la demande | — | — | — | — | — | NOT_IMPLEMENTED | — |
| F17 | Demandes | Client | Choisir l’ingénieur ou proposer une date de visite | — | — | — | — | — | NOT_IMPLEMENTED | — |
| F18 | Demandes | Admin | Affecter ou réaffecter un ingénieur | /demandes/:id | POST /demands/{id}/assign | construction_requests | test_rg05_assignment, business.spec | — | PASSED | — |
| F19 | Demandes | Ingénieur | Accepter, refuser ou demander des informations | — | — | — | — | — | NOT_IMPLEMENTED | — |
| F20 | Visites | Ingénieur | Planifier, reporter, annuler ; conflit à moins de 2 h ; email au client | /demandes/:id | PUT /demands/{id}/visit | construction_requests.visit_planned_at | test_planning_visit, qa.measure, business.spec | — | PASSED | ajouté pendant la mission |
| F21 | Visites | Ingénieur | Photos de la visite, calendrier des visites | — | — | — | — | — | NOT_IMPLEMENTED | — |
| F22 | Études | Ingénieur | Saisir, compléter puis valider une étude (faisable ou non) | /demandes/:id | /demands/{id}/study* | technical_studies | test_rg06_study_flow, test_qa_multi_projects, business.spec | — | PASSED | — |
| F23 | Études | Ingénieur | Devis interdit si non faisable | /demandes/:id | POST /demands/{id}/quotes | quotes | test_qa_multi_projects (P07) | — | PASSED | — |
| F24 | Études | Ingénieur | Documents joints à l’étude | — | — | — | — | — | NOT_IMPLEMENTED | — |
| F25 | Devis | Admin | Catalogue des prestations (catégorie, unité, prix, archivage) | /admin/prestations | /admin/services | services | test_catalog_admin_and_read | — | PASSED | — |
| F26 | Devis | Ingénieur | Lignes, quantités décimales, arrondi au centime, total | /devis/:id | PUT /quotes/{id} | quotes, quote_lines | test_qa_scenarios (50 lignes), amounts.test, business.spec | — | FIXED | BUG-15 |
| F27 | Devis | Tous | PDF du devis | /devis/:id | GET /quotes/{id}/pdf | quotes | test_quote_pdf, business.spec | — | PASSED | — |
| F28 | Devis | Client | Accepter, refuser, faire réviser ; trois versions ; devis expiré | /devis/:id | POST /quotes/{id}/respond | quotes, request_events | test_qa_scenarios, test_bug01, qa.measure | — | FIXED | BUG-01 |
| F29 | Devis | Tous | Liste des devis | /devis | GET /quotes | quotes | test_load_safety | — | FIXED | BUG-12 |
| F30 | Devis | Ingénieur | Lots, remises et taxes | — | — | — | — | — | NOT_IMPLEMENTED | — |
| F31 | Projets | Ingénieur | Création par l’acceptation du devis, budget repris | /projets/:id | (POST /quotes/{id}/respond) | projects | test_workflow, qa.seed, business.spec | — | PASSED | — |
| F32 | Projets | Ingénieur | Démarrer, suspendre, reprendre, terminer, rouvrir | /projets/:id | POST /projects/{id}/transition | projects | test_workflow, test_planning_visit, business.spec | — | FIXED | BUG-02, BUG-08 |
| F33 | Projets | Ingénieur | Étapes : créer, renommer, ordonner, supprimer | /projets/:id | /projects/{id}/stages | project_stages | test_stage_ordering_and_deletion, business.spec | — | FIXED | BUG-06 |
| F34 | Projets | Ingénieur | Tâches et sous-tâches sur 3 niveaux | /projets/:id | /projects/{id}/tasks, /tasks/{id} | tasks | test_subtask_rules, test_qa_scenarios (100 tâches), business.spec | — | FIXED | BUG-05, BUG-07 |
| F35 | Projets | Ingénieur | Dépendances sans cycle | /projets/:id | PUT /tasks/{id}/dependencies | task_dependencies | test_bug03, test_bug04, test_cpm, qa.measure | — | FIXED | BUG-03, BUG-04 |
| F36 | Projets | Tous | Chemin critique (CPM) et diagramme de Gantt | /projets/:id | GET /projects/{id}/critical-path | tasks, task_dependencies | test_cpm, test_planning_visit, business.spec | — | PASSED | ajouté pendant la mission |
| F37 | Projets | Ingénieur | Catégorie, quantité, unité, dimensions, priorité d’une tâche | — | — | — | — | — | NOT_IMPLEMENTED | — |
| F38 | Projets | Tous | Vue calendrier ; zoom, filtres et recherche dans le planning | — | — | — | — | — | NOT_IMPLEMENTED | — |
| F39 | Projets | Ingénieur | Projet de plus de 500 tâches | /projets/:id | POST /projects/{id}/tasks | tasks | algorithme seul testé à 1 000 tâches | Limite voulue de 500 tâches par projet | NOT_APPLICABLE | — |
| F40 | Matériaux | Ingénieur | Matériaux du projet ou d’une tâche, prévu, utilisé, coûts, dépassement | /projets/:id | /projects/{id}/materials | materials | test_workflow, test_qa_multi_projects (P13), qa.seed | — | PASSED | — |
| F41 | Matériaux | Admin | Catalogue de matériaux de référence | — | — | — | — | — | NOT_IMPLEMENTED | — |
| F42 | Matériaux | Ingénieur | Coûts agrégés par étape | — | — | — | — | — | NOT_IMPLEMENTED | — |
| F43 | Suivi | Ingénieur | Avancement 0–100 % historisé (auteur, date, anciens et nouveaux états) | /projets/:id | /tasks/{id}/progress, /history | progress_updates | test_rg12_rg13_rg16, test_reopen_and_status_history, business.spec | — | FIXED | BUG-20, BUG-21 |
| F44 | Suivi | Tous | Avancement des groupes, des étapes et du projet | /projets/:id | GET /projects/{id} | tasks, project_stages, projects | test_bug10, qa.seed | — | FIXED | BUG-10 |
| F45 | Suivi | Tous | Photos de chantier privées | /projets/:id | /tasks/{id}/photos, /projects/{id}/photos | task_photos | test_photos, test_bug06, qa.seed (300) | — | FIXED | BUG-06 |
| F46 | Réception | Client | Réception puis clôture, refus dans le désordre | /projets/:id | /projects/{id}/reception, /close | projects, reference_projects | test_rg12_rg13_rg16, test_bug08, business.spec | — | FIXED | BUG-08 |
| F47 | Réception | Client | Réserves et levée des réserves | — | — | — | — | — | NOT_IMPLEMENTED | — |
| F48 | Notifications | Tous | Emails métier et de sécurité, préférences | /compte/notifications | /users/me/notification-preferences | notification_preferences | test_workflow, test_planning_visit, *.spec (Mailpit) | — | PASSED | — |
| F49 | Notifications | Tous | Centre de notifications dans l’application (lu, non lu, compteur) | — | — | — | — | — | NOT_IMPLEMENTED | — |
| F50 | Tableaux de bord | Admin | Comptes, sessions, MFA, inscriptions, connexions | /admin | GET /admin/users/statistics | users, user_sessions, login_attempts | qa.verify, test_bug16 | — | FIXED | BUG-16, BUG-18 |
| F51 | Tableaux de bord | Client, ingénieur | Listes comparées à PostgreSQL | /espace, /demandes, /devis, /projets | /simulations, /demands, /quotes, /projects | — | qa.verify (150 comparaisons) | — | PASSED | — |
| F52 | Tableaux de bord | Tous | Indicateurs métier agrégés (tâches critiques, échéances, projets par statut) | — | — | — | — | — | NOT_IMPLEMENTED | — |
| F53 | Prédiction | Admin | Régression ridge facultative : entraîner, activer, revenir aux règles | /admin/estimation | /admin/estimation/models* | prediction_models | test_simulation (données de test) | — | PASSED | — |
| F54 | Prédiction | Tous | Repli sur les règles si le modèle est absent, incompatible ou aberrant | /simulation | POST /simulations/estimate | prediction_models | test_qa_scenarios (5 cas) | — | FIXED | BUG-17 |
| F55 | Prédiction | Ingénieur | Proposition de planning validée ou rejetée | /projets/:id | /planning/propose, /predictions/{id}/review | predictions | test_rg15_planning_prediction, business.spec (rejet) | — | PASSED | décision attendue, voir FINAL_REPORT |
| F56 | Prédiction | Tous | ML01 à ML06 : inférence avec de vrais modèles | — | — | — | — | Aucun modèle entraîné n’est livré | BLOCKED | — |
| F57 | Transverse | Tous | Autorisations côté serveur | — | 109 opérations protégées | — | test_permissions_matrix (464 vérifications) | — | PASSED | — |
| F58 | Transverse | Tous | Pannes : PostgreSQL, SMTP, API | — | — | — | test_bug13, reports/resilience.txt | — | FIXED | BUG-13 |
| F59 | Transverse | Tous | Charge et accès simultanés | — | — | — | qa.measure, test_bug11 | Paliers 250 et 500, endurance de 60 min | FIXED | BUG-11 |
| F60 | Transverse | Tous | Menu commun, animations GSAP, affichage de 320 à 1920 px | toutes | — | — | top-nav.test, responsive.spec, reports/audit-visuel.txt | — | PASSED | — |
| F61 | Transverse | Tous | Dates du jour à Madagascar | toutes | — | — | test_bug09 | — | FIXED | BUG-09 |

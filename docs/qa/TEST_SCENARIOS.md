# Scénarios de test

Le statut porte sur la partie qui existe dans l'application ; ce qui manque est écrit dans la note. Preuves : fichiers de `backend/tests`, `frontend/e2e` (`*.spec`), outils `backend/qa` et fichiers de `docs/qa/reports`.

| Statut | Nombre |
|---|---|
| BLOCKED | 2 |
| FIXED | 16 |
| NOT_IMPLEMENTED | 2 |
| NOT_TESTED | 1 |
| PASSED | 21 |
| **Total** | 42 |

| N° | Scénario | Statut | Preuve | Note |
|---|---|---|---|---|
| 1 | Administration initiale | PASSED | test_admin*, test_last_admin_protection, mfa-admin.spec |  |
| 2 | Inscription des clients | PASSED | test_auth_flow, test_mass_assignment_on_registration, auth.spec |  |
| 3 | Authentification | PASSED | test_auth_flow, test_security, test_critical_refusals |  |
| 4 | MFA | PASSED | test_mfa, test_critical_refusals, mfa-admin.spec |  |
| 5 | Profils | PASSED | test_profile, auth.spec |  |
| 6 | Simulation par des visiteurs | PASSED | test_qa_scenarios (6 maisons), test_simulation | Comparaison, terrain, sol et pente : NOT_IMPLEMENTED |
| 7 | Création des demandes | PASSED | test_workflow::TestDemands, business.spec | Brouillon, documents, photos, choix de l’ingénieur : NOT_IMPLEMENTED |
| 8 | Traitement des demandes | PASSED | test_workflow, test_admin_assignments | Accepter, refuser, demander des informations : NOT_IMPLEMENTED (l’administrateur affecte) |
| 9 | Visites techniques | FIXED | test_planning_visit, business.spec, qa.measure | Fonction absente au départ, ajoutée. Photos et calendrier : NOT_IMPLEMENTED |
| 10 | Projet faisable | PASSED | test_rg06_study_flow, business.spec | Documents joints : NOT_IMPLEMENTED |
| 11 | Projet non faisable | PASSED | test_qa_multi_projects (P07) | Devis refusé (409) |
| 12 | Étude incomplète | PASSED | test_rg06_study_flow |  |
| 13 | Catalogue des prestations | PASSED | test_catalog_admin_and_read |  |
| 14 | Devis complet de 50 lignes | FIXED | test_scenario_14_fifty_lines ; 82 devis QA : API = PostgreSQL = PDF | BUG-15. Lots, remises, taxes : NOT_IMPLEMENTED |
| 15 | Trois versions et décision | FIXED | test_scenario_15_three_versions, qa.measure | BUG-01. La version 1 passe à « remplacé » à l’envoi de la suivante ; la décision reste dans l’historique |
| 16 | Initialisation du projet | PASSED | test_rg07_rg10_acceptance_creates_project, test_suspend_resume |  |
| 17 | Étapes | FIXED | test_stage_ordering_and_deletion | Durée propre à une étape : NOT_IMPLEMENTED (calculée à partir des tâches) |
| 18 | Création intensive de tâches | PASSED | test_scenario_18_hundred_tasks | Catégories, dimensions, priorité : NOT_IMPLEMENTED |
| 19 | Sous-tâches | FIXED | test_subtask_rules, test_bug05, test_bug07 | BUG-05, BUG-07 |
| 20 | Dépendances | FIXED | test_bug03, test_bug04, test_workflow, qa.measure | BUG-03, BUG-04 |
| 21 | Algorithme CPM | FIXED | test_cpm, test_planning_visit | Fonction absente au départ, ajoutée. Cas de référence : 19 jours, A→B→C→E, marge de D = 4. Jours fériés lunaires exclus |
| 22 | Visualisation du planning | PASSED | reports/audit-visuel.txt, business.spec | Gantt et arborescence vérifiés. Calendrier, zoom, filtres : NOT_IMPLEMENTED |
| 23 | Catalogue des matériaux | NOT_IMPLEMENTED | — |  |
| 24 | Matériaux du projet | PASSED | test_workflow, qa.seed |  |
| 25 | Matériaux des tâches | PASSED | test_qa_multi_projects (P13), qa.seed (1 500) | Agrégation par étape : NOT_IMPLEMENTED |
| 26 | 180 jours de chantier | PASSED | qa.seed, reports/seed.json | Horloge contrôlée ; 8 contrôles SQL, 0 anomalie |
| 27 | Historique d’avancement | FIXED | test_reopen_and_status_history, test_bug07 | BUG-07, BUG-20, BUG-21 |
| 28 | Photographies | FIXED | test_photos, test_bug06, qa.seed (300 photos) | BUG-06 |
| 29 | Avancement global | FIXED | test_bug10, qa.seed | BUG-10. Moyenne simple des tâches élémentaires, sans pondération par la durée |
| 30 | Réception avec réserves | NOT_IMPLEMENTED | — | Réception avec note seulement |
| 31 | Réception invalide | FIXED | test_rg12_rg13_rg16_full_execution, test_bug02 | BUG-02 |
| 32 | Notifications | PASSED | test_workflow, test_planning_visit, *.spec (Mailpit) | Emails vérifiés. Centre de notifications : NOT_IMPLEMENTED |
| 33 | Tableaux de bord | FIXED | qa.verify, reports/tableaux-de-bord.txt | 156 comparaisons, 0 écart. BUG-16 |
| 34 | Six modèles ML01–ML06 | BLOCKED | — | Aucun modèle réel |
| 35 | Tâche reconnue | BLOCKED | — | Aucun modèle de tâche ; seule la durée saisie et validée alimente le CPM |
| 36 | Tâche personnalisée | PASSED | test_qa_multi_projects (P11, P12), test_planning_visit | Durée manuelle utilisée par le CPM |
| 37 | Modèles indisponibles | FIXED | test_scenario_37_* (5 cas) | BUG-17. Délai excessif : sans objet, le calcul est local |
| 38 | Charge progressive | FIXED | qa.measure, reports/mesures-*.json | BUG-11. 10 à 200 utilisateurs, 15 s par palier ; 250, 500 et endurance : NOT_TESTED |
| 39 | Performance frontend | NOT_TESTED | taille des fichiers mesurée seulement | Lighthouse et k6 absents ; mémoire et fuites non mesurées |
| 40 | Optimisation PostgreSQL | FIXED | test_load_safety, reports/explain-analyze.txt | BUG-12 |
| 41 | Défaillances techniques | FIXED | test_bug13, reports/resilience.txt, tests frontend | BUG-13, BUG-14 |
| 42 | Persistance, sauvegarde, restauration | PASSED | reports/resilience.txt | Empreintes identiques après restauration |

## Scénario global multiutilisateur (P01 à P15)

Un seul test, `test_qa_multi_projects.py`, fait vivre ces situations ensemble avec 3 clients, 3 ingénieurs et 1 administrateur, puis vérifie que chacun ne voit que ses projets (404 pour les autres). P15 est mesuré à part, sur de vraies connexions parallèles (`qa.measure`).

| Projet | Situation | Statut |
|---|---|---|
| P01 | Terminé et clôturé | PASSED |
| P02 | En cours | PASSED |
| P03 | En retard | PASSED |
| P04 | Suspendu | PASSED |
| P05 | Devis en attente | PASSED |
| P06 | Devis en révision | PASSED |
| P07 | Étude non faisable | PASSED |
| P08 | Demande refusée | NOT_IMPLEMENTED |
| P09 | Visite reportée | PASSED |
| P10 | Avec réserves | NOT_IMPLEMENTED |
| P11 | Tâches personnalisées | PASSED |
| P12 | Sans modèle IA | PASSED |
| P13 | Dépassement de matériaux | PASSED |
| P14 | Plusieurs chemins critiques | PASSED |
| P15 | Modifications simultanées | PASSED |

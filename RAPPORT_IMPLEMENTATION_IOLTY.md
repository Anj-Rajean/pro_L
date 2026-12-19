# Vérification des interfaces IOLTY

Référence Git e8c2a11. Sources utilisées pour la comparaison — cahier maître §§ 1–40, prompt.txt et IOLTY-revue-de-conception.pdf déjà étudiés dans l’audit initial, graphe local Graphify et routes React. Cette passe porte sur les interfaces. Les captures n’attestent pas d’un cycle d’écriture complet.

| Section | Exigence | État initial | Correction apportée | Fichiers modifiés | Vérification | État final |
|---|---|---|---|---|---|---|
| 2–3 | Navigation du dossier | Menu vertical à groupes | Huit onglets horizontaux, raccourcis G, documents conservés | ProjectLayout, GlobalSearch | Chromium ingénieur | Corrigé |
| 4–5 | Simulation et hypothèses | Résultat sous la saisie, ancien résultat avancé conservé | Deux colonnes sur grand écran, réinitialisation et invalidation du calcul | SimulationPage, AiProjectPage | Catalogue HTTP 200, deux largeurs, tests | Partiellement réalisé |
| 6–8 | Demande, visite, étude | Action peu visible, dialogues centrés | Action mise en évidence, panneaux latéraux, grille adaptée | DemandDetailPage, VisitSection, StudySection | Demande existante ouverte, édition non rejouée dans Chromium | Partiellement réalisé |
| 9–12 | Devis sur une page, IA et PDF | Éditeur par lots, totaux en bas | Récapitulatif latéral sur grand écran, empilé sur mobile | QuoteEditor | Devis accepté en lecture, tests de brouillon et PDF | Partiellement réalisé |
| 13 | Projet unique après acceptation | Transaction existante | Aucune modification serveur | Aucun | Tests de concurrence devis | Déjà conforme |
| 14–16 | Hiérarchie, progression, IA, calendrier | Tableau existant, pas de semaine dédiée | Indicateurs, repli global, sous-tâche, case ouvrant la confirmation, durées comparées, panneau, semaine | PlanningPage, PlanningToolbar, TableView, TaskSheet, TaskDialogs, CalendarView, planning.test | Tests de repli et bascule, captures liste, mois et Gantt | Partiellement réalisé |
| 17–19 | Suivi commun | Données partagées, peu de liens directs | Compteurs des tâches, affectations et réserves, accès au détail | ProjectOverviewPage, ProjectLayout | Chromium | Corrigé |
| 20–22 | Ressources et finances | Affectations accessibles par tâche | Rubrique Ouvriers, édition matériau latérale, TTC initial en présence d’avenants | WorkersPage, MaterialsPage, BudgetPage, routes/pages.ts, routes/router.tsx | GET projet et écrans chargés, réemploi de TaskLabor et de /tasks/{id}/labor | Partiellement réalisé |
| 23–25 | Journal, photos et raccourcis | Chronologie et galerie existantes | Titre, grille à partir de 480 px, tâches dans Ctrl/Cmd+K, N et / dans le planning, Ctrl+S formulaire de tâche | HistoryPage, PhotosPage, GlobalSearch, ProjectLayout | Navigation Chromium, tests frontend | Partiellement réalisé |
| 26–33 | Réserves, remise, clôture | Sections regroupées | Compteurs par état et liste des prérequis, rendez-vous et remise toujours distincts | ReceptionPage | Projet en travaux, tests API séparés | Partiellement réalisé |
| 34–37 | Persistance et droits | API FastAPI et PostgreSQL | Aucun changement de schéma, aucune nouvelle permission. Données des ouvriers réservées aux rôles internes. | WorkersPage et routes | Tests sur PostgreSQL de test initialisé par migrations | Partiellement réalisé |

Les fichiers d’écran sont sous frontend/src/features. Le détail exact figure dans le diff depuis e8c2a11.

## Vérifications

- Chromium local sur 127.0.0.1 port 5198 avec API réelle. 18 vues à 390 et 1 440 px, sans dépassement de largeur du document. Captures locales /tmp/iolty-*.png hors Git. Les prises de vue ont accompagné les corrections et précèdent le dernier ajout de la semaine. Les tableaux peuvent défiler dans leur conteneur.
- Routes publiques /simulation et /simulation/ia. Compte de développement ingénieur avec MFA pour /demandes, /demandes/:id, /devis, /devis/:id, /projets et /projets/:id avec planning, gantt, calendrier, materiaux, ouvriers, budget, historique, photos, reception et documents.
- npm --prefix frontend test -- --maxWorkers=3 a réussi avec 392 tests sur 40 fichiers après un premier dépassement de délai du test devis sous charge. npm --prefix frontend run build a réussi avec TypeScript et Vite. ESLint et git diff --check réussis.
- make test-back interrompu à 70 % (signal 15). Reprise des fichiers QA à workflow, 148 réussites. Une autre passe ciblée sur réception, permissions, planning, estimations, IA v2, affectation et visites a réussi avec 67 tests. Aucune couverture globale déduite de ces exécutions. Aucun cycle de retour arrière Alembic exécuté.

## Limites

Le projet consulté était en travaux. Les saisies de visite, l’édition du devis, le rendez-vous, la remise effective et la clôture n’ont pas été réalisés sur ce dossier. Les scénarios 1 à 30 ne sont donc pas tous validés de bout en bout. Les écrans client et administrateur n’ont pas été capturés.

Restent partiels le filtre par responsable individuel (seul l’ingénieur du projet est indiqué), les conflits et périodes des ouvriers, les notes manuelles, la gestion fine des contrôles et photos de réserves, les sept rubriques distinctes de réception, les rendez-vous dans le calendrier et les raccourcis hors planning. Le secours public par règles reste absent conformément au contrat du dépôt imposant model_unavailable. Les tâches et devis manuels restent disponibles. Aucun changement des modèles ni des données d’entraînement.

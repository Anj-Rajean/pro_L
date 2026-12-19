# Corrections du parcours de construction

Travail du 19 décembre 2026 sur `feature/modules-metier`, sans commit ni migration sur les données de développement ou de production. Les modifications locales de mise en relation ont été conservées.

Sources : `../processed/prompt.txt`, `../processed/IOLTY-corrections-et-tests.md` et `../processed/IOLTY-revue-de-conception.pdf`. Les corrections priment sur les propositions contradictoires du prompt. Les fonctions P2 du prompt ne font pas partie du MVP.

## Écarts et changements

| Domaine | État constaté et correction | Fichiers principaux |
| --- | --- | --- |
| Dossier | Demande, visite et étude existaient avant le projet. Le projet reste créé à l’accord, sans migration des identifiants historiques. | `app/construction/`, `app/quotes/service.py` |
| Devis | Ajout des lots ordonnés, lignes libres, remises par ligne, conditions, sauvegarde automatique, retrait explicite, nouvelles versions et avenants. Arithmétique décimale côté serveur et calcul entier côté navigateur. TVA explicitement configurée, aucun taux supposé. | `app/quotes/`, `features/quotes/`, [détail](devis-corrections.md) |
| Accord | Verrouillage de la demande et du devis ; répétition du même accord idempotente ; création du projet et de ses six étapes dans une seule transaction. | `app/quotes/service.py`, `app/projects/service.py`, `tests/test_quote_concurrency.py` |
| Prédictions | Propositions conservées, valeurs retenues distinctes, reprise des informations connues, relance avec comparaison et saisie manuelle. Les modèles indisponibles restent signalés, sans estimation inventée. | `app/projects/estimates.py`, `features/planning/ProjectEstimates.tsx`, `features/quotes/QuoteSuggestions.tsx` |
| Travaux | Pondération des feuilles par la durée de référence, exclusion des études préalables et de la réception, état « À planifier », validation individuelle pour terminer, quantités mesurées indépendantes du pourcentage. Archivage motivé des tâches liées. | `app/projects/service.py`, `models.py`, `schemas.py`, `features/planning/` |
| Ressources | Affectations, qualifications, coûts prévus/réels et référence de justificatif des ouvriers. Matériaux conservés sans gestion de stock. Coûts et données individuelles masqués au client. | `app/projects/service.py`, `features/planning/TaskLabor.tsx`, `features/projects/BudgetPage.tsx` |
| Données réelles | Suppression de la création automatique d’une référence d’apprentissage à partir du budget contractuel lors de la clôture. Export limité aux relevés de quantité vérifiés et sourcés, partition stable par projet. | `app/projects/service.py::observations` |
| Réception | Nouveau journal versionné : réserves, corrections et vérifications, contrôles, dossier, annexe PDF, rendez-vous/report/absence, remise réelle et rectification justifiée. | `app/projects/handover.py`, `models.py`, `router.py` |
| Décisions et PV | Confirmation des éléments reçus et accord sur le dossier séparés. Une contestation documentaire conserve le fait de remise. Nouvelle version après correction ; contrôle serveur et PV final unique ; reprise après échec PDF sans nouvel accord sur la même version. | `app/projects/handover.py`, `features/projects/ReceptionPage.tsx` |
| Après clôture | Réclamation liée au projet dans le journal immuable ; renvoi distinct de la notification ; PV conservé. Les emails partent après la transaction. | `app/projects/handover.py`, `app/notifications/email.py` |
| Navigation | Cinq entrées de suivi, raccourcis G/T, G/R et G/M neutralisés dans les champs et dialogues, liens vers les travaux bloquants, interface mobile. | `features/projects/ProjectLayout.tsx`, `ReceptionPage.tsx` |

Les chemins Python sont relatifs à `backend/` et les chemins d’interface à `frontend/src/`.

## Droits

L’ingénieur affecté prépare et contrôle ; le client propriétaire confirme la remise et accepte la version. L’administration ne peut effectuer ces décisions à leur place. Les téléchargements vérifient l’appartenance au projet et les permissions ; un document d’un autre client répond 404. Les notes internes de rendez-vous ne sont pas envoyées au client. Les routes ajoutées figurent dans `test_permissions_matrix.py`.

## Migrations et historique

Trois révisions suivent les migrations locales de mise en relation :

1. `e101abcd0001` : devis, remises, prédictions de chiffrage et avenants.
2. `e101abcd0002` : périmètre, référence de planning, relevés et main-d’œuvre.
3. `e101abcd0003` : état de réception, événements et pièces versionnées ; index unique du PV final par projet/version.

Avant une installation réelle, sauvegarder la base et les fichiers, puis tester la restauration sur une instance isolée. Exécuter `alembic upgrade head` depuis `backend/` avec l’environnement de la cible. Le cycle montée → retour à base → remontée et la concordance ORM ont été vérifiés sur PostgreSQL temporaire.

Le retour par `alembic downgrade d43bcf096a21` supprime les nouvelles colonnes et les journaux de réception. Il n’est approprié que sans nouvelles écritures métier à conserver. Après utilisation des nouvelles fonctions, restaurer la sauvegarde préalable dans une instance isolée et réconcilier les écritures avant bascule. La migration des devis refuse les états contractuels impossibles à représenter dans l’ancien schéma.

Contrôle manuel des dossiers historiques :

- Les références initiales des tâches déjà démarrées reprennent le planning connu à la migration ; cela ne reconstitue pas un planning d’origine perdu.
- Aucun travail ancien n’est déclaré vérifié automatiquement. Les anciennes étapes de réception ou études doivent être classées explicitement.
- Les anciens projets « réceptionnés » sans dossier versionné ne sont pas clôturés automatiquement. Vérifier leurs pièces et établir une procédure de reprise avant déploiement.
- Les projets déjà clôturés ne reçoivent pas un PV fabriqué rétroactivement. Les anciennes références d’apprentissage doivent être contrôlées avant réutilisation.
- Les anciens devis sans TVA ou ventilation HT fiable doivent être contrôlés avant avenant.

## Preuves de vérification

Les tests backend utilisent exclusivement une base PostgreSQL temporaire ; les modèles présents ont été exécutés. Le premier passage complet comportait 498 réussites et deux échecs : scénario d’accord répétable à actualiser et construction incorrecte de l’URL du test de migration avec un socket Unix. Les reprises ciblées ont ensuite corrigé ces deux points ; le test de migration a aussi permis d’aligner l’index du PV entre ORM et migration.

Le frontend a passé ses 387 tests sur 40 fichiers, avec deux workers pour éviter la saturation de la machine. Les contrôles supplémentaires après les dernières modifications sont consignés en fin de document.

Parcours Chromium réels sur base temporaire et ports dédiés :

- devis saisi à 4 300 000 Ar HT, sauvegardé, rechargé, affiché à 390 px, transmis, téléchargé et accepté ; avenant accepté à 4 450 000 Ar HT ;
- réception à 390 px : dossier, rendez-vous, remise réelle, deux confirmations décochées, PV final téléchargé, réclamation et absence de navigation parasite lors de la saisie de G/R.

Ces parcours ciblés ne remplacent pas toute la suite Playwright multi-navigateurs.

| N° | Vérification exécutée | Résultat / limite |
| --- | --- | --- |
| 01 | `test_ai.py`, simulations publiques | Calcul public vérifié. Comptage exact après deux simulations : non exécuté. |
| 02 | Tests de mise en relation, réaffectation et conservation de visite | Désistement confirmé avant visite, exactement comme décrit : non exécuté. |
| 03 | `test_workflow.py` — `test_rg06_study_flow` | Étude et refus vérifiés ; pas de création prématurée de projet. |
| 04 | `test_quote_contract.py`, `quotes.test.tsx`, Chromium | 4 300 000 Ar HT, PDF et sauvegarde vérifiés. |
| 05 | `test_revise_then_withdraw`, `test_expired_quote`, `test_qa_scenarios.py::test_scenario_15_three_versions` | Anciennes versions/refus/retrait et répétition de l’accord vérifiés. |
| 06 | `test_quote_concurrency.py::test_concurrent_agreement` | Deux connexions réelles ; un projet, un accord et six étapes. |
| 07 | `test_quote_concurrency.py::test_incomplete_project_rolls_back` | Échec injecté pendant l’initialisation, annulation puis reprise. |
| 08 | `test_contract_discount_pdf_and_amendment`, Chromium | Initial conservé, avenant effectif après accord seulement. |
| 09 | `test_project_estimates.py::test_apply_preserves_actuals_prices_and_deduplicates`, tests suggestions de devis | Mesures/prix préservés et relance 36 → choix 40 → proposition 38. Scénario complet avec 43 L : non exécuté tel quel. |
| 10 | `test_ai.py::test_modele_absent_503`, tests de modèles et `ai.test.tsx` | Indisponibilité et entrées invalides signalées, mode manuel conservé. |
| 11 | `test_work_progress.py::test_weighted_leaves_and_reception`, `planning.test.tsx` | 40 %, sans double comptage du parent ni changement des poids après report. |
| 12 | `test_quantity_is_not_inferred_and_validation_is_explicit` | Pas de quantité inventée ; 135/180 = 75 %, dépassement conservé. |
| 13 | `test_no_scope_and_dependencies`, `test_no_bypass` | Périmètre vide et absence de validation bloquent la réception. Cas exact d’arrondi : non exécuté séparément. |
| 14 | `test_weighted_leaves_and_reception` | Réception exclue du taux ; fin des travaux après validation. |
| 15 | `test_cpm.py`, `test_planning_visit.py` | Parallélisme, groupes et cycles vérifiés. Exemple exact 3/5 jours : non exécuté séparément. |
| 16 | `test_labor_receipts_and_verified_export` | Une affectation et 30 000 Ar après ajout du justificatif. |
| 17 | `test_handover.py::test_reserve_reopened` | Corrigée → ouverte → corrigée → vérifiée ; accord bloqué avant vérification. |
| 18 | `test_rescheduled_absence_preserves_history` | Report, confirmation et absence conservés ; aucune remise inventée. |
| 19 | `test_dispute_and_final_pdf` | Remise et confirmation conservées après correction de pièce, nouvelle version exigée. |
| 20 | `test_reserve_reopened` | Défaut après remise ; fait de remise conservé, nouvelle vérification obligatoire. |
| 21 | `test_dispute_and_final_pdf` | Échec PDF puis deux relances, un PV et une clôture, accord conservé. |
| 22 | `test_reopened_reserve_invalidates_failed_finalization` | Réouverture avant relance : accord invalidé. Course pendant le rendu PDF : non exécutée ; mutations sérialisées par verrou projet. |
| 23 | `test_documents_private_and_stale_command`, matrice des permissions, tests main-d’œuvre | Documents étrangers 404, coûts internes absents des réponses client. |
| 24 | `test_email_retry_does_not_rewrite_final_pdf` | Panne SMTP simulée, renvoi séparé et réclamation sans réécriture du PV. |
| 25 | `test_labor_receipts_and_verified_export` | Uniquement quantités vérifiées et sourcées, partition par chantier. Export de durées mesurées : non implémenté. |
| 26 | Chromium mobile, tests planning | Saisie G/R sans navigation et filtres testés. Retour exact à une réserve avec position de défilement : non exécuté. |

## Limites et décisions à valider

- Le bilan est une attestation explicite de vérification avec pièces, pas un moteur comptable ou de stock.
- Le justificatif de main-d’œuvre est une référence ; la pièce jointe et son contrôle comptable ne sont pas ajoutés ici.
- Les preuves de réserves sont textuelles dans le journal. Un workflow de dépôt de fichiers par ouvrier n’est pas prévu par les rôles actuels.
- Les réclamations sont des événements liés au projet ; pas de module SAV avec attribution et résolution autonome.
- L’export couvre les quantités. Il ne fabrique pas de durées réelles à partir des prévisions ou du prix contractuel.
- Le renvoi des notifications est manuel et respecte les préférences. Il n’introduit pas de file SMTP persistante ni de rappel programmé.
- L’annexe PDF est facultative, validée par format et taille puis servie en téléchargement privé. Elle n’est pas analysée par un antivirus.
- Confirmer la règle fiscale unique des avenants et la procédure des dossiers historiquement réceptionnés avant un déploiement.
- Les seuils de couverture et la totalité des E2E multi-navigateurs n’ont pas été recalculés dans cette intervention.

## Graphify

Le [rapport Graphify](../graphify-out/GRAPH_REPORT.md), le graphe JSON et la visualisation HTML incluent le code et l’analyse sémantique des trois consignes. Les anciens documents du dépôt ne sont pas tous analysés sémantiquement. Les compteurs réels de jetons ne sont pas disponibles. Les liens extraits servent à naviguer dans le code ; ils ne constituent pas des preuves d’exécution des tests.

## Contrôles finaux

- Backend : 500 tests du passage complet validés après reprise des deux échecs, plus quatre tests de réception ajoutés et exécutés. Les reprises comprennent la matrice des permissions, la génération du PV et la panne SMTP. Il ne s’agit pas d’un nouveau passage complet unique de 504 tests.
- Frontend : 387 tests réussis ; 43 tests ciblés planning/projets/IA repassés après les derniers changements.
- Alembic : cycle complet et comparaison ORM réussis après alignement de l’index du PV.
- Ruff, mypy, ESLint, TypeScript et compilation Vite : réussis.
- `git diff --check` : réussi. Aucun commit créé.

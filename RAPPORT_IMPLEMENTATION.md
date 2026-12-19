# Rapport d’audit et d’implémentation IOLTY

## Périmètre et méthode

L’audit couvre `prompt.txt` (4 503 lignes) et `IOLTY-revue-de-conception.pdf` (6 pages, extrait dans un fichier temporaire pour lecture). Le graphe Graphify existant a été interrogé puis actualisé : 7 550 nœuds, 30 554 relations et 188 communautés. Les nœuds centraux confirment les dépendances autour de `api`, `User`, `Notifier`, `PlanningPage`, `ReceptionPage`, des devis et des services de demandes. Les deux documents racine ont été lus intégralement ; le graphe structurel a servi à recouper leurs exigences avec les dépendances réelles.

Le commit de référence avant l’audit est `6b0c57e` (`chore: point de départ avant audit IOLTY`). Les modifications antérieures ont été conservées.

## État initial et corrections

| Exigence | État initial | Implémentation actuelle | État |
|---|---|---|---|
| Simulation publique sans création de demande | Présente | Route publique et sauvegarde explicite séparées | Complet |
| Trois modes de mise en relation | Partiel | Direct, annonce et assisté, avec candidatures, favoris, discussions, expiration et administration | Complet |
| Vérification et capacité des ingénieurs | Partiel | Profil public, vérification, disponibilité, capacité et filtrage serveur | Complet |
| Devis sans ML, lignes libres et lots | Partiel | Lots ordonnés, unités libres, remises, conditions, PDF et arithmétique décimale | Complet |
| Versions, retrait et acceptation concurrente | Partiel | Versions immuables, retrait explicite, verrouillage et création idempotente d’un seul projet | Complet |
| Avenants | Manquant | Proposition, décision client, recalcul contractuel et audit | Complet |
| Six étapes et correspondance devis-planning | Partiel | Six étapes, lignes copiées, tâches techniques modifiables et prestations sans correspondance conservées | Complet |
| Planning, CPM et trois vues | Présent mais incohérent | Même identifiant de tâche, dépendances sans cycle, liste/Gantt/calendrier, recalcul explicite | Complet |
| Avancement pondéré | Incorrect | Feuilles de travaux uniquement, durées de référence, parents non comptés deux fois, réception exclue | Corrigé |
| Données réelles ML | Incorrect | Relevés vérifiés et sourcés seulement ; simulations et prédictions exclues | Corrigé |
| Ressources et coûts internes | Partiel | Main-d’œuvre, coûts prévus/réels, justificatifs et confidentialité client | Complet |
| Réception et remise | Manquant/ambigu | Réserves, rendez-vous, remise effective, confirmation séparée, versions du dossier, PV final et clôture | Complet |
| Contestation après remise | Incorrect | Date et preuves conservées, nouvelle version et clôture suspendue | Corrigé |
| Notification après échec SMTP | Partiel | Échec isolé, renvoi manuel, clôture et PV inchangés | Complet |
| Permissions et IDOR | Partiel | Contrôles objet côté service, 404 sur ressource invisible, matrice OpenAPI mise à jour | Complet |
| Migrations et retour arrière | Manquant pour les nouveaux domaines | Trois révisions Alembic, downgrade valide et cycle upgrade/downgrade testé | Complet |
| Simulation classique simplifiée | Trop riche et dupliquée | Réutilise le catalogue, les champs, choix et validations avancés ; neuf champs essentiels visibles | Complet |
| Passage classique → avancée | Manquant | Query string validée, valeurs conservées à l’ouverture de `/simulation/ia` | Complet |
| Modèles ML indisponibles | À préserver | Les routes ML renvoient `503 model_unavailable`, sans valeur inventée ; les formulaires gardent leurs saisies | Conforme |

## Simulation classique

`/simulation` affiche uniquement : surface habitable, niveaux, chambres, salles d’eau/WC, standing, région, situation du terrain, matériau des murs et toiture. Les autres variables sont remplies depuis `v2_defaults`, exposées dans la simulation avancée et transmises au même endpoint `/ai/project`. Le composant `V2Field` et les sections `V2FieldSection` sont partagés avec `/simulation/ia`; aucune seconde liste de choix ou règle de validation n’a été introduite.

Le lien « Saisir toutes les variables du modèle » sérialise les valeurs validées dans l’URL. Les conversions vers l’ancien contrat `/simulations` restent centralisées dans `classicSimulationInput`, sans changer les modèles ML ni les données d’entraînement.

## Parcours métier vérifié

```text
simulation → demande → affectation → visite/étude → devis → accord client
→ projet + six étapes → planning/suivi → contrôles/réserves
→ rendez-vous → remise réelle → confirmation des éléments
→ accord sur le dossier → PV final → clôture → réclamation liée
```

Les décisions commerciales et de réception sont réalisées par le rôle autorisé côté backend. Le projet n’est créé qu’à l’acceptation du devis initial. La date de fin des travaux, le créneau, la date réelle de remise, la confirmation de remise et l’acceptation du dossier sont stockés séparément.

## Base, API et fichiers principaux

Les migrations ajoutées sont `20261219_e101abcd0001_quote_contract.py`, `20261219_e101abcd0002_work_progress.py` et `20261219_e101abcd0003_handover.py`. Les domaines principaux sont `backend/app/construction/`, `backend/app/quotes/`, `backend/app/projects/`, `backend/app/ai/` et `frontend/src/features/{demands,quotes,planning,projects,simulation,ai}/`.

La réception expose le journal et les documents sous `/projects/{id}/handover`, ainsi que les routes existantes de réception et clôture. Les nouvelles routes de mise en relation sont enregistrées dans la matrice de permissions. Les schémas d’entrée restent stricts et les transactions sont possédées par les services.

## Vérifications

- Frontend : 40 fichiers, 387 tests réussis ; les tests ciblés simulation/IA couvrent 26 cas.
- Backend : `make test-back` réussit avec 504 tests, 93,71 % de couverture globale et 97 % pour auth/MFA (seuils respectés).
- Migrations : cycle `upgrade head → downgrade base → upgrade head` et comparaison ORM réussis précédemment sur PostgreSQL temporaire.
- Qualité : Ruff, mypy, ESLint, TypeScript/Vite et `git diff --check` exécutés sur les changements précédents et les modules touchés.
- Parcours réel Chromium : devis, avenant, réception mobile, remise, deux confirmations séparées, PV final et réclamation validés sur bases temporaires.

## Limites et décisions restantes

Les rappels programmés et l’intégration calendrier avancée sont des améliorations P1 et ne sont pas nécessaires au MVP. Les signatures électroniques avancées, garanties et interventions SAV sont explicitement P2 et restent hors périmètre. L’export ML couvre les observations de quantités vérifiées ; la durée réelle ML02/ML04 et le coût réel ML01 nécessitent encore un schéma métier validé avant export. Les dossiers historiques réceptionnés sans journal versionné doivent être contrôlés manuellement avant déploiement.

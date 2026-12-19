# Audit initial de la mise en relation

État : examen statique initial, le 17 décembre 2026. Ce document ne constitue ni
un audit exhaustif ni une validation par exécution des tests. Les trois nouveaux
modes ne sont pas encore implémentés.

## Éléments réutilisables

| Domaine | Source | Comportement constaté |
|---|---|---|
| Demandes | `backend/app/construction/models.py`, `schemas.py`, `service.py` | Création, modification avant affectation, annulation, historique et visibilité par propriétaire/responsable |
| Affectation | `construction/service.py::assign` | Affectation administrative immédiate, verrou de ligne sur la demande |
| Visites | `construction/visits.py`, `service.py::plan_visit` | Agenda, contrôle des chevauchements, verrou sur l’ingénieur, notifications |
| Études | `construction/service.py::save_study`, `validate_study` | Visite préalable, validation de faisabilité, étude unique par demande |
| Devis | `backend/app/quotes/service.py` | Étude favorable exigée avant devis ; acceptation liée à la conversion en projet |
| Notifications | `backend/app/notifications/business.py` | Notification en base dans la transaction ; email suivant les préférences |
| Interface | `frontend/src/features/demands/` | Liste, détail avec onglets, visite, étude, devis et historique |
| Simulation | `NewDemandPage.tsx` | Reprise des caractéristiques et lien vers la simulation propriétaire |
| Autorisations | `backend/tests/test_permissions_matrix.py` | Matrice déclarative des routes protégées existantes |

## Écarts identifiés

1. Aucun mode de mise en relation dans `ConstructionRequest`. Aucun modèle de
   candidature ou d’historique des propositions dans le module construction.
2. `assign()` confirme immédiatement la responsabilité et notifie la prise en
   charge ; aucune acceptation explicite de l’ingénieur.
3. La réaffectation est permise en état `etude` et remplace `study.engineer_id`.
   Elle efface aussi les dates de visite. Ce comportement est incompatible avec
   la conservation de l’auteur et des engagements demandée par RB16.
4. `EngineerProfile` possède spécialité, qualification, expérience, disponibilité
   et présentation, mais aucun état de vérification professionnelle, zone
   d’intervention ou capacité. L’activation du compte ne prouve pas cette vérification.
5. L’annuaire administratif filtre le rôle et l’activation, sans exclure les
   indisponibles. Sa réponse comporte email et téléphone : elle ne doit pas
   devenir la réponse d’un annuaire public.
6. `RequestSummaryOut` contient les coordonnées client via `PersonOut`, et le
   détail contient l’adresse précise. Créer une projection spécifique aux
   opportunités plutôt que rendre ces réponses accessibles aux candidats.
7. `set_status()` historise mais ne valide pas une table de transitions.
8. La liste est limitée à 500 résultats, sans pagination côté serveur.
9. Le formulaire est continu, sans choix de mode ni récapitulatif ; il reprend
   déjà les simulations. Conserver cette reprise et les composants existants.
10. Les contraintes SQL imposent un responsable hors `soumise`/`annulee` et
    l’interdisent pour `soumise`. Les états avant confirmation nécessitent une
    migration cohérente de ces contraintes.

## Architecture proposée à implémenter

Conserver le domaine `construction`, les routes `/api/v1/demands`, les permissions
existantes et les statuts aval. Ajouter des services dédiés aux propositions,
candidatures et recommandations sans importer les routeurs dans les services.

Séparer le responsable confirmé (`engineer_id`) de la proposition en attente.
Créer une table de propositions historiques avec index unique partiel sur la
demande pour les états en attente ou acceptés, et une table de candidatures
avec unicité `(request_id, engineer_id)`. Sérialiser sélection, réponse,
expiration et changement de mode par verrou sur la demande. L’acceptation seule
renseigne le responsable et ouvre la prospection.

Préserver les affectations existantes comme héritage confirmé identifié par la
migration, sans inventer une acceptation explicite passée. Ne pas modifier les
études ou devis historiques lors de cette reprise.

Ajouter une vérification professionnelle administrée et une projection publique
du profil. Calculer les recommandations sans table persistante initialement ;
renormaliser les poids sur les seules données disponibles. Ne déduire ni zone
d’intervention ni évaluation à partir d’une donnée absente.

Les annonces doivent disposer d’une projection sans identité, coordonnées,
adresse précise ni documents privés du client. Les notifications des candidats
doivent pointer vers cette projection autorisée.

## Vérifications requises avant livraison

- Migrations aller/retour et reprise de données existantes.
- Tests PostgreSQL : sélections concurrentes, double acceptation, expiration,
  refus avec réouverture, changement de mode, unicité des candidatures.
- Tests des permissions et de confidentialité pour chaque nouveau endpoint.
- Tests de non-régression visite → étude → devis → conversion unique.
- Tests frontend du stepper, conservation des saisies et erreurs serveur ; E2E
  des trois modes avec confirmation explicite de l’ingénieur.
- Configuration de publication, modération, favoris, assistance administrative,
  statistiques et expiration automatique à couvrir dans l’implémentation.

Le fichier joint s’arrête après le début de la section 17 « Sécurité et
permissions ». Aucune exigence supplémentaire au-delà de ce texte n’a été reçue.

## Mise en œuvre

La refonte des trois modes est désormais implémentée. Voir
[mise-en-relation.md](mise-en-relation.md) pour les parcours, la confidentialité,
les transitions, la configuration, les migrations et les tests. Les observations
ci-dessus décrivent l’état initial ayant motivé ces changements.

# Mise en relation des demandes de construction

Les modes `direct`, `open` et `assisted` partagent la même confirmation. Une demande
reste `soumise`, sans `engineer_id`, pendant les candidatures et invitations. Seule
l’acceptation de l’ingénieur renseigne le responsable, la date de prise en charge et
le statut `affectee`. Le parcours visite → étude → devis → projet conserve ses règles.

Le formulaire client progresse par informations, mode, configuration et récapitulatif.
Le choix direct permet de sélectionner un professionnel avant la soumission, ou
ultérieurement dans le dossier. La publication ouvre les candidatures ; la sélection
client suspend l’annonce jusqu’à confirmation. La recherche assistée présente cinq
profils au maximum et laisse le choix au client. L’administration peut recommander
un ingénieur avec l’ancienne route `/demands/{id}/assign` ; cette route n’affecte plus
immédiatement le dossier.

## Accès et confidentialité

- `/ingenieurs` : annuaire des professionnels actifs, vérifiés et disponibles.
- `/opportunites` : annonces, favoris, candidatures et invitations de l’ingénieur.
- Détail de demande : choix du mode, recommandations, comparaison des candidatures,
  invitations et échanges privés avec chaque candidat.
- `/admin/mise-en-relation` : configuration, statistiques, signalements et modération.
- Fiche administrateur d’un utilisateur : vérification professionnelle indépendante
  de l’activation du compte, de la validation de l’email et de la MFA.
- Profil professionnel : disponibilité, région d’intervention et capacité.

L’opportunité expose une projection limitée : référence, titre, ville, région et
caractéristiques générales. Elle ne contient ni coordonnées, ni adresse exacte, ni
identité du client, ni description privée, ni documents, ni données financières.
Une invitation permet de consulter son titre et sa ville et d’échanger des précisions ;
elle ne donne pas accès au dossier. Un autre client ou un autre ingénieur reçoit 404.
Les candidatures et échanges sont inclus dans la portabilité des données ; les contenus
personnels rédigés par un compte sont effacés lors de son anonymisation.

## Éligibilité et classement

Un professionnel doit être actif, de rôle ingénieur, vérifié, disponible et sous sa
capacité. Une région d’intervention renseignée exclut les projets d’une autre région.
La charge comprend les demandes ouvertes et les projets planifiés, en cours ou suspendus.
Les qualifications et numéros d’inscription modifiés nécessitent une nouvelle vérification.

Le classement est déterministe : proximité 25 %, expérience 20 %, disponibilité 20 %,
compatibilité technique 15 %, évaluations 10 %, charge 10 %. L’administration configure
les poids, dont la somme doit valoir 1. L’expérience est plafonnée à quinze ans ; la
charge utilise la capacité déclarée. La région constitue la seule donnée géographique
structurée disponible. Les avis et la compatibilité technique ne sont pas inventés à
partir d’une spécialité libre : ils sont exclus, et les poids restants renormalisés.
Les critères présents et absents accompagnent le score. Ce score n’est pas une probabilité
de réussite du chantier.

## États, expiration et concurrence

Une candidature est `pending`, `selected`, `confirmed`, `rejected` ou `withdrawn`.
Une proposition est `pending`, `accepted`, `declined`, `expired`, `cancelled` ou `legacy`.
Les autres candidatures ne sont rejetées qu’après confirmation. Un refus ou une
expiration rouvre l’annonce et conserve les autres candidatures. Un changement de mode
clôt les propositions et les candidatures incompatibles sans les supprimer.

Les invitations expirent après 72 heures par défaut, délai configurable de 1 à 720 heures.
Leur expiration est constatée lors de leur consultation/réponse et lors de la lecture
des opportunités. `POST /api/v1/admin/matching/expire` permet aussi un traitement périodique
par un ordonnanceur d’exploitation. Chaque passage traite jusqu’à 100 demandes, avec
`SKIP LOCKED` ; répéter les passages si nécessaire.

Les transitions verrouillent la demande avec `SELECT FOR UPDATE`. La confirmation
verrouille aussi l’ingénieur, comme les modifications de capacité : deux demandes
confirmées simultanément ne peuvent pas dépasser cette capacité. PostgreSQL impose
une candidature unique par ingénieur et demande et une seule proposition active par
demande. Les réponses répétées à une invitation clôturée sont refusées ; l’envoi répété
de la même invitation en attente et l’ajout aux favoris sont idempotents.

Une demande confirmée ne peut plus changer de mode ou être réaffectée par la route
historique. Les visites, auteurs d’études et devis ne sont jamais réécrits à cette occasion.
Les règles d’annulation existantes restent applicables.

## Modération et configuration

La publication conforme est automatique par défaut. L’administrateur peut imposer une
revue préalable via `automatic_publication`. Les doublons exacts d’annonces ouvertes d’un
même client sont refusés. Les ingénieurs peuvent signaler une annonce ; le signalement
est unique par ingénieur et annonce, notifie l’administration et apparaît dans sa file.
Un retrait clôt les propositions en attente ; une décision de modération résout les
signalements associés. Les changements de configuration et de vérification sont audités.

Les statistiques sont calculées depuis les données : volumes par mode, demandes ouvertes,
taux et délai de prise en charge, candidatures moyennes, invitations sans réponse,
acceptations et conversion en projet.

## Migration et validation

Appliquer `make migrate`. Les affectations anciennes sont importées comme `legacy`,
sans fabriquer de consentement ni modifier les auteurs. Les profils existants passent
en vérification professionnelle `pending` pour les **nouvelles** mises en relation ;
leurs dossiers déjà attribués restent accessibles selon les permissions antérieures.
Aucun compte n’est automatiquement déclaré professionnel vérifié.

Tests dédiés : `backend/tests/test_matching.py`, `test_matching_concurrency.py`, matrice
des permissions et tests du parcours métier ; `frontend/src/features/demands/matching.test.tsx`
et `demands.test.tsx`. Les E2E métier ont été adaptés au choix client et à la confirmation.
Les tests de concurrence utilisent deux connexions PostgreSQL réelles.

Les limites de l’existant restent visibles : absence d’avis/portfolio publics structurés,
absence de distances géographiques, aucun transfert automatique d’un dossier technique
confirmé vers un autre auteur. Aucun quatrième modèle ML n’a été ajouté.

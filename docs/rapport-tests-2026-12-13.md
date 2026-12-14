# IOLTY — Rapport de tests du 13 décembre 2026

## Suivi des corrections

La campagne initiale est conservée ci-dessous pour comparaison. Après correction, les tests officiels de simulation et de Gantt passent dans Chromium. Le parcours ingénieur crée un compte sur invitation si aucun compte de recette n’est fourni. Les tests d’interface utilisent deux processus et les trois cas de comparaison des matériaux vérifient les écarts positifs, négatifs et nuls.

- Sur un écran de 390 × 850 px, le titre de la première étape apparaît à 536 px du haut au lieu de 899 px. [Avant](parcours-390x850.png) et [après](parcours-390x850-corrige.png).
- Le simulateur précise que le montant global est calculé au mètre carré. Le total des matériaux est une prédiction distincte des montants par phase. Le détail des achats constitue une autre estimation. Aucun des montants de matériaux ne doit être ajouté au budget global.
- Le [modèle d’email](email-confirmation-iolty.png) reprend la palette de l’application et distingue les messages de compte, de sécurité, de suivi et les documents juridiques. La [procédure de recette](deploiement.md#recette-des-emails-et-de-la-configuration) couvre aussi les vérifications qui nécessitent un fournisseur externe.
- Les tests locaux incluent 366 succès Vitest et 146 succès backend ciblés. Une nouvelle exécution de 55 tests d’infrastructure et unitaires, en partie communs à la sélection précédente, a validé les derniers changements Docker et SendPulse. Les contrôles de format, le typage, Bandit et le build de production passent.

### Navigation après correction

Les 41 scénarios Chromium passent en plusieurs exécutions, dont les deux scénarios d’affichage repris après interruption du processus et les neuf scénarios de CGU lancés sur une base jetable. Cinq scénarios ciblés passent également sur Firefox et cinq sur WebKit. Ils concernent la simulation, le compte client avec vérification email, le Gantt et les deux tailles du parcours mobile. WebKit a nécessité une copie temporaire du navigateur avec les bibliothèques Ubuntu libavif16 et libgav1-1. Aucun paquet système n’a été installé.

Un avertissement React sur une clé dupliquée est apparu dans le premier journal Vite. Il ne s’est pas reproduit lors des vérifications ciblées des deux simulateurs. Son origine reste à confirmer. Aucune livraison externe d’email, vérification d’une instance de préproduction ou validation manuelle au lecteur d’écran n’a été effectuée.

## Bilan initial

Le parcours métier complet passe dans Chromium, de la première simulation à la réception et à la clôture, avec intervention du client, de l’administrateur et de l’ingénieur. Les scénarios de compte, de récupération par email, de MFA, d’export et de suppression passent. Les trois échecs de la suite navigateur restent à corriger dans les tests officiels. Les reprises ciblées permettent de distinguer les anciens libellés et les problèmes de synchronisation d’un blocage du parcours utilisateur.

| Suite | Résultat |
| --- | --- |
| Backend PostgreSQL | 452 sur 452 |
| Frontend Vitest | 361 sur 363, puis 363 sur 363 avec deux processus |
| Préparation des données ML | 70 sur 70 |
| Chromium, suite initiale | 26 réussis, 3 échecs, 10 ignorés sur 39 |
| CGU sur base isolée | 9 sur 9, initialement ignorés. Publication, acceptation, refus, historique, consentement IA et droits d’accès |
| IA ingénieur | Dernier scénario ignoré repris avec une invitation et un compte temporaire, réussi |
| Reprises des trois échecs | Simulation avancée, simulation standard avec assertions adaptées à la vue actuelle et planning après défilement réussis |

**Ordre recommandé** — Actualiser les trois tests navigateur et relancer la suite sans adaptation temporaire. Améliorer ensuite la visibilité du parcours mobile et l’explication des montants. Avant livraison, valider la configuration de préproduction et les autres navigateurs.

## Périmètre

Tests locaux sur la version de travail comprenant la nouvelle section `/#parcours`. PostgreSQL dédié aux tests API, instance PostgreSQL temporaire distincte pour Chromium, API FastAPI, Vite et Mailpit. Les courriels du navigateur ont été capturés en local. Aucun test de délivrabilité externe. Les scénarios complémentaires ont été adaptés dans une copie temporaire. Les fichiers de l’application et de la suite officielle sont inchangés pendant cette campagne.

## Constats et actions proposées

### Tests du simulateur à actualiser — priorité haute pour la validation des versions

- [Scénario avancé](../frontend/e2e/ai.spec.ts#L9). Sur `/simulation`, le test attend 60 secondes un lien intitulé « Saisir toutes les variables du modèle ». Le lien s’appelle « Simulation avancée ». Après remplacement du libellé dans une copie du test, la navigation, les estimations de référence et le cas du sol rocheux passent.
- [Simulation standard](../frontend/e2e/ai.spec.ts#L41). Le scénario choisit une saison alors que l’utilisateur sélectionne un mois. Le [catalogue](../backend/app/ai/v2_catalog.py#L80) en déduit la saison. Le test attend ensuite deux tableaux et un nombre d’ouvriers. La vue actuelle présente une liste de matériaux et une équipe en personnes. Tester les deux vues séparément, en gardant les assertions détaillées sur le bon de commande dans la vue avancée. Conserver le contrôle du mois, du résultat et de l’absence d’appel à l’ancien calcul dans la vue standard.

### Compréhension du budget — priorité moyenne

Essai sur 120 m², deux niveaux, Analamanga, janvier, autres valeurs proposées conservées. La page affiche 208 200 000 Ar et 216 jours. Les matériaux du gros œuvre et du second œuvre représentent 51 752 000 + 39 817 000 = 91 569 000 Ar. Le détail des achats affiche 92 815 000 Ar, soit 1 246 000 Ar de plus. L’écran explique que les estimations sont indépendantes. Cet écart ne prouve pas une erreur de calcul. Afficher la différence et indiquer explicitement quelle valeur entre dans le budget total pour éviter un double comptage. Vérifier cet affichage avec un écart positif, nul et négatif.

### Stabilité des tests et qualité du code

- Le premier lancement de `make test-front` donne 361 succès et deux échecs de recherche d’éléments, dans la confirmation de l’adresse et la liste filtrée des utilisateurs. Avec `cd frontend && node_modules/.bin/vitest run --coverage --maxWorkers=2`, les 363 tests passent. La concurrence est une hypothèse. Répéter ces deux tests avec plusieurs niveaux de charge et attendre explicitement la fin des requêtes simulées.
- Ruff, ESLint, mypy et TypeScript passent. `make lint` échoue au contrôle Prettier sur `ConstructionJourney.tsx`, `JourneyScene.tsx` et `journey.css` dans `frontend/src/features/landing/components/`. Formater ces trois fichiers avant intégration.
- Le serveur Vite existant a empêché un premier lancement sur un autre port. Cette tentative est exclue du bilan. La campagne retenue utilise une copie séparée. Prévoir dans le lanceur un contrôle de disponibilité de l’interface et de l’API avant toute ouverture du navigateur.

### Parcours mobile — priorité moyenne

En ouvrant directement `/#parcours` dans Chromium, hauteur 850 px, animations réduites, le titre de l’étape sélectionnée reste sous le bord inférieur de l’écran. Les boutons changent bien l’étape et la scène. Un défilement manuel est nécessaire pour lire le texte. [Capture à 390 × 850](parcours-390x850.png).

| Largeur de la fenêtre | Position verticale mesurée du premier titre |
| --- | --- |
| 360 px | 852 px |
| 390 px | 899 px |
| 430 px | 969 px |
| 768 px | 1 073 px |
| 1 024 px | 212 px |

Dans [ConstructionJourney](../frontend/src/features/landing/components/ConstructionJourney.tsx), placer le nom et le titre actifs juste au-dessus de l’illustration sur petit écran ou limiter la hauteur de l’illustration. Vérifier que les huit titres restent visibles après sélection, sans déplacement du focus ni animation forcée. Aucun débordement horizontal de la section observé aux largeurs du tableau. Le SVG respecte la préférence de réduction de mouvement.

## Contrôles de sécurité défensifs

Les 23 tests de [test_security.py](../backend/tests/test_security.py) passent. Ils sont inclus dans le total API. Les suites complémentaires sur la MFA, les refus d’actions critiques et les permissions passent également.

| Contrôle | Résultat sur la configuration de test |
| --- | --- |
| Authentification et sessions | Refus des jetons expirés ou altérés et des jetons de renouvellement révoqués |
| Autorisations | Accès à l’administration refusé au client, séparation des profils et contrôle des permissions |
| Double authentification | Contrôles du second facteur, de l’expiration et de la suspension du compte validés |
| Entrées et navigateur | Cas de régression sur les entrées SQL et HTML, les protections CSRF, les origines et les en-têtes validés |
| Confidentialité | Tests de masquage dans les journaux et réponses validés. Dans le scénario client, un autre compte ne peut pas consulter les ressources du dossier |
| Limitation de débit | Cas de l’inscription et de la récupération de compte validés dans pytest. Limitation désactivée pour les scénarios Playwright de création de comptes |

### Contrôles à ajouter avant mise en production

1. Vérifier sur une préproduction isolée la configuration effective HTTPS, les cookies de session et les origines autorisées derrière le proxy.
2. Automatiser un contrôle des dépendances et des secrets à chaque livraison. Limiter la conservation des traces navigateur et des courriels de test aux personnes habilitées.
3. Vérifier le parcours des courriels avec des comptes de recette, notamment les erreurs SMTP, la reprise après indisponibilité et l’invalidation des anciens liens.
4. Exécuter les mêmes scénarios sur Firefox et WebKit. Compléter les contrôles automatiques par une vérification au clavier et avec lecteur d’écran.

Cette campagne porte sur les régressions locales. Elle ne certifie ni le déploiement de production, ni la résistance sous charge réelle, ni la précision des estimations sur des chantiers réels.

## Diagnostic complémentaire du planning

Dans [landing.spec.ts](../frontend/e2e/landing.spec.ts#L62), ouvrir les vues du planning, revenir au Gantt et rechercher « Enduits ». La barre est détectée mais le clic expire après une minute. Sur un écran de 720 px de haut, son bord supérieur est à 814 px et sa largeur affichée est nulle, l’animation étant en pause. Après défilement du diagramme au centre de l’écran, sa largeur atteint 156 px et le test passe, y compris le détail et la réinitialisation. Faire défiler le conteneur avant le clic et attendre que la barre soit visible. Pour le produit, garder une cible interactive de taille stable et animer seulement le remplissage.

## Reproduction et lecture des résultats

- API avec `make test-back` sur une base de test distincte. Couverture globale de 95,95 % et couverture agrégée de 97 % pour authentification, MFA et contrôle d’accès par rôle.
- Interface avec `make test-front` puis la relance à deux processus. Couverture des instructions de 84,52 % et des branches de 76,30 %.
- Données avec `make ml-test`. Les tests de préparation des données ne mesurent pas l’erreur de prédiction sur des chantiers réels.
- Chromium via Playwright sur serveur local et base éphémère avec migrations et données de référence. Les scénarios de publication des CGU s’exécutent séparément avec `E2E_LEGAL=1` uniquement sur cette base jetable. Le scénario IA ingénieur a été repris avec un compte de test créé sur invitation, MFA activée. Les reprises ciblées ne sont pas additionnées aux succès de la suite officielle.

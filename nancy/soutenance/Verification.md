# Vérifications de la version de soutenance

Campagne du 13 décembre 2026 sur la base Git `ccade7d` avec les fichiers de la branche de soutenance. Les modifications locales préexistantes et étrangères au correctif ont été écartées des copies d’essai. Les résultats du chapitre 9 restent ceux des campagnes historiques indiquées dans le mémoire.

| Périmètre | Résultat | Conditions |
|---|---|---|
| Serveur | 465 tests réussis | Python 3.12, PostgreSQL 16 local temporaire, migrations Alembic et modèles du dépôt |
| Interface | 365 tests réussis dans 38 fichiers | Vitest avec deux processus |
| Compilation de production | Réussie | TypeScript et Vite |
| Analyse statique du serveur | Réussie | Ruff, formatage et mypy sur les 109 fichiers de l’application |

La campagne du serveur a été interrompue pendant un fichier de scénarios. Les 29 fichiers terminés regroupent 353 tests réussis. Les sept autres fichiers, dont celui interrompu repris depuis le début, ont donné 112 succès. Aucun test partiel n’a été additionné. La couverture globale n’a pas été recalculée sur ces deux exécutions.

## Cas qui peuvent être montrés au jury

- **Tarifs initiaux.** Le cas de 120 m² donne 108 000 000 Ar, 5 mois, 14 personnes et 384 sacs de ciment. Le test utilise les valeurs initiales du code et ne modifie aucun tarif de la base.
- **Devis en concurrence.** Une connexion accepte un devis et l’autre reçoit un conflit. Le test du service vérifie le projet, le budget et l’événement créés. Le test SQL vérifie le rejet direct du second devis accepté par l’index.
- **Chemin critique.** Les trois cas rendent respectivement 9, 10 et 12 jours. Le troisième ajoute une dépendance manuelle pour représenter une seule équipe.
- **Visites.** Le test vérifie que les instants demandés et restitués sont égaux, y compris si PostgreSQL indique un autre décalage horaire.
- **Activation automatique.** La diminution de la MAPE du coût et la non-dégradation de celle de la durée sont toutes deux requises. La perte d’une métrique empêche de recommander la version. La confirmation d’une activation manuelle reste possible.
- **Consentement.** Sur 40 références saisies, une référence client et une référence orpheline, le contrôle compte 40, 41 puis 40 observations utilisables avant accord, après accord et après retrait.

## Contrôle du parcours public

Le site compilé a été ouvert dans Chromium avec une API FastAPI locale et une base PostgreSQL temporaire. À 1 340 × 920 puis à 390 × 844, la saisie de 120 m² sur deux niveaux a produit un aperçu expérimental. Sur mobile, ouvrir au préalable la section « Construction ». L’affichage des détails de calcul et l’absence de débordement horizontal ont été contrôlés. La simulation avancée préremplie a aussi renvoyé un résultat sur mobile.

Ce contrôle ciblé ne couvre pas tous les parcours authentifiés ni les autres navigateurs. Aucun nouvel essai de charge ou de terrain n’a été réalisé. Le protocole de la section 9.4 est une proposition. Le seuil de deux heures, les tarifs et la précision locale restent à valider.

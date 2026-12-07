# Rapport de test

Exécutions du 7 décembre 2026, sur la machine de développement.

| Suite | Environnement | Résultat |
|---|---|---|
| Backend complet (pytest) | PostgreSQL 16, base `iolty_test` | 347 réussis, 96 % de couverture (`legal/service.py` 98 %) |
| Frontend complet (Vitest) | jsdom, réseau simulé par MSW | 268 réussis, 89,1 % des instructions (`features/legal` 93 %) |
| Playwright, Chromium | Pile Docker jetable, images de production | 23 réussis |
| Playwright, Firefox | Pile Docker jetable, images de production | 23 réussis |
| Playwright, WebKit | API locale, interface compilée, base jetable | 23 réussis |
| Accessibilité (axe, WCAG 2.2 AA et bonnes pratiques) | 44 écrans : clair et sombre, 390 et 1440 px, données en partie simulées | Une seule règle signalée, voir plus bas |
| Migration | Application, annulation, réapplication, `alembic check` | Réussi |
| `ruff`, `mypy`, `eslint`, `prettier`, `tsc` | | Sans erreur |
| `bandit`, `pip-audit`, `npm audit` | | Aucune alerte |

WebKit refuse les cookies `Secure` en HTTP : il ne peut pas utiliser la pile Docker locale.

## Scénarios Playwright

`frontend/e2e/legal.spec.ts` couvre les dix scénarios demandés en neuf tests : un de préparation, et deux qui regroupent les scénarios 4 et 5, puis 7 et 8. Ces tests publient des documents. Ils sont ignorés sans `E2E_LEGAL=1`, pour ne jamais publier les CGU dans la base de développement.

## Anomalies trouvées et corrigées

| Anomalie | Correction | Contrôle |
|---|---|---|
| La contrainte SQL des permissions refusait les codes à trois segments | Contrainte élargie dans la migration | Seed et suite backend |
| Les fichiers Markdown n'étaient pas déclarés dans le paquet Python : le seed aurait échoué dans l'image Docker | `package-data` ajouté dans `pyproject.toml` | Démarrage de l'image sur une base vide |
| Un chantier de client servait à l'entraînement sans accord | Filtre sur l'accord actuel du client | `test_training_uses_only_consenting_projects` |
| Une page ouverte depuis le pied de page s'affichait au milieu, dans toute l'application | `ScrollRestoration` à la racine des routes | Scénario 1 |
| L'article actif sortait du sommaire latéral | Le sommaire suit la lecture | Scénario 1 |
| Pluriel fautif et colonnes aux noms presque identiques dans l'administration | Libellés réécrits | Tests Vitest |

## Tests existants modifiés

La règle a changé : l'accord se vérifie par rapport à une version publiée.

- `test_units.py` : le refus d'une case décochée n'est plus dans le schéma. Il est testé dans `test_auth_flow.py` et `test_legal.py`.
- `test_auth_flow.py` : ce refus a son propre test, avec une version publiée.
- `test_google.py` : le test de création publie d'abord une version ; ses assertions sont inchangées.
- `auth.spec.ts` : le message de la case est vérifié dans `legal.spec.ts`.
- Tests frontend de l'inscription, de l'invitation, de Google et du pied de page : nouveau libellé, identifiant de version et adresses.

## Point non corrigé

axe signale `label-content-name-mismatch` sur le bouton du profil, présent avant ce module. Les initiales affichées sont décoratives et déjà masquées aux lecteurs d'écran ; le nom du bouton est « Menu du profil ».

## Non testé

- Échange avec les vrais serveurs de Google (échange simulé).
- Envoi d'emails par un vrai fournisseur (Mailpit seulement).
- Lecteur d'écran réel.

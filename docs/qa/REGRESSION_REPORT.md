# Non-régression

| Suite | Avant | Après |
|---|---|---|
| Backend (pytest, PostgreSQL réel) | 253 réussis, 95,2 % | **312 réussis, 0 échec, 96 %** |
| Frontend (Vitest) | 231 réussis, 89,3 % des instructions | **243 réussis, 0 échec, 88,7 %** |
| Playwright, Chromium | 14 réussis | **14 réussis** sur la pile Docker finale |
| Playwright, Firefox | non exécuté | **14 réussis** sur la pile Docker |
| Playwright, WebKit | non exécuté | **14 réussis** sur l'API de développement |

Firefox et WebKit ont été exécutés avant les corrections BUG-16 et BUG-17, qui ne touchent que le backend. WebKit a demandé une bibliothèque système absente (`libavif16`), utilisée depuis un dossier temporaire sans l'installer.

| Couverture | Objectif | Mesure |
|---|---:|---:|
| Backend global | 90 % | 96 % |
| Authentification et MFA | 95 % | 95,9 % |
| Devis (calculs financiers) | 95 % | 96,0 % |
| CPM (`cpm.py`) | 95 % | 100 % |
| Frontend global | 80 % | 88,7 % des instructions |

Ruff, mypy, ESLint, Prettier, TypeScript et la construction sont sans erreur.

**Attentes de tests modifiées volontairement :** le lien « Fonctionnalités » mène à `/#fonctionnalites` (il fonctionne depuis toutes les pages) et `test_workflow.py` utilise la date de Madagascar. Aucun test n'a été supprimé pour faire passer la suite.

**Installation propre :** copie vierge du dépôt, `make install`, `make dev`, 40 tests, construction et démarrage de l'API réussis. Si `POSTGRES_PASSWORD` est déjà exportée dans le terminal, Docker Compose la préfère au fichier `.env` et la connexion échoue : c'est arrivé au premier essai.

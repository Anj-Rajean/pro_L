# Rapport final — module de gestion des utilisateurs IOLTY

Date du rapport : 6 décembre 2026. Branche : `feature/gestion-utilisateurs`.

Tous les chiffres ci-dessous proviennent d'exécutions réelles sur le poste de développement : PostgreSQL 16 dans Docker, Python 3.12, Node 22. Ce qui n'a pas pu être exécuté est indiqué comme tel.

## 1. Ce qui a été livré

### Fonctionnalités

| Domaine | Livré |
|---|---|
| Inscription | Client uniquement, email normalisé, règles de mot de passe, acceptation des CGU, vérification par email (24 h, renvoi possible), réponse non énumérante |
| Connexion | Vérification du statut, adresse vérifiée exigée, message générique, limitation par IP et verrouillage par compte, redirection selon le rôle ou vers la page demandée, historique des connexions, alerte en cas de nouvel appareil |
| Sessions | Jeton d'accès en mémoire (15 min) ; cookie de renouvellement HttpOnly `SameSite=Strict` avec rotation et détection de rejeu ; CSRF ; liste des appareils ; fermeture d'une session, des autres ou de toutes |
| Mot de passe | Oubli et réinitialisation (30 min, usage unique, toutes les sessions fermées) ; changement (mot de passe actuel requis, autres sessions fermées) ; notifications |
| MFA TOTP | Activation avec réauthentification, QR code et clé manuelle ; obligatoire par rôle avec enrôlement à la connexion ; défi de 5 min et 5 essais ; anti-rejeu ; 10 codes de récupération affichés une fois ; régénération ; désactivation (mot de passe + code) ; réinitialisation par un administrateur avec procédure tracée |
| Profil | Identité, téléphone malgache (E.164), adresse client (22 régions), photo (validée et ré-encodée), changement d'adresse email confirmé par lien, profil professionnel de l'ingénieur et disponibilité, préférences de notification |
| Administration | Tableau de bord (statistiques et graphiques accessibles) ; recherche, filtres et tri des comptes ; fiche détaillée sans aucun secret ; modification, suspension, réactivation, désactivation logique ; changement de rôle (mot de passe exigé) ; révocation de sessions ; réinitialisation MFA ; invitations (envoi, renvoi, révocation) ; rôles personnalisés ; matrice des permissions modifiable avec verrous ; journal d'audit filtrable ; politique de sécurité |
| Exploitation | Seed idempotent ; `make create-admin` (mot de passe saisi au clavier, aucun compte par défaut) ; `make demo` (refusé en production, mots de passe aléatoires) ; `make purge` (tentatives et sessions 90 j, audit 1 an) |

### Interface

- **31 routes**, chacune avec ses états de chargement, d'erreur et de liste vide ; voir [design-system.md](design-system.md#écrans).
- Design inspiré des Apple HIG, en thème clair et sombre, avec la police système de l'appareil (aucune police propriétaire distribuée).
- Accessibilité visée WCAG 2.2 AA : contrastes mesurés tous ≥ 4,6:1, navigation complète au clavier, ESLint jsx-a11y sans erreur.
- Mise en page vérifiée par Playwright à 390, 768, 1440 et 1920 px, sans défilement horizontal.

### Livrables techniques

- API : 61 routes documentées dans OpenAPI et dans [api.md](api.md).
- Images Docker de l'API et de l'interface. Caddy applique une CSP stricte (aucun script ni style en ligne).
- Makefile et CI GitHub Actions : 5 tâches, 32 étapes.
- Documentation : README, plus 10 documents dans `docs/` avec 12 diagrammes Mermaid (flux, séquences, classes, modèle relationnel).

## 2. Résultats vérifiés

| Vérification | Résultat |
|---|---|
| Tests backend (pytest, PostgreSQL réel) | **160 réussis, 0 échec** |
| Couverture backend | **96,2 %** (seuil de 90 % imposé) ; auth + MFA + RBAC **95,4 %** (seuil de 95 % imposé) ; `cli.py` inclus |
| Tests frontend (Vitest, RTL, MSW) | **140 réussis, 0 échec** |
| Couverture frontend | **92,5 %** des instructions (seuil de 80 %) ; composants critiques : `components/ui` 97,7 %, `features/auth` 93,1 %, `lib` 95,3 %, `routes/guards` 95,7 % (seuil de 90 %) |
| E2E Playwright, serveurs de développement | **22 réussis** (11 parcours × Chromium et Firefox) |
| E2E Playwright, images Docker de production (Caddy, CSP, cookies `Secure`) | **22 réussis** (Chromium et Firefox) |
| Ruff, mypy strict, ESLint, Prettier, `tsc` strict | 0 erreur |
| Bandit | 0 problème (5 378 lignes analysées) |
| pip-audit (dépendances d'exécution), npm audit | 0 vulnérabilité connue |
| Migrations Alembic | Montée et descente répétées sans erreur sur une base vide |
| `make ci` (reproduction locale de la CI hors E2E) | Réussi |

## 3. Défauts trouvés par les tests et corrigés

| Défaut | Correction |
|---|---|
| Un code OTP collé avec une espace (« 123 456 ») était tronqué | Le champ ne limite plus la longueur brute ; il filtre les chiffres |
| Après la MFA, la page redirigeait vers la connexion, car le défi était déjà consommé | La redirection est centralisée : la garde des pages visiteurs lit la destination donnée par le contexte d'authentification |
| La redirection après connexion n'était pas filtrée | `safeInternalPath` refuse les URL externes, `//…` et `/\…` |
| Un PNG à l'en-tête valide mais corrompu provoquait une erreur 500 | Erreur 422 « Le fichier n'est pas une image valide. » |
| Dans le conteneur, le dossier des photos n'était pas inscriptible (chemin hérité de `.env`) | `UPLOAD_DIR=/data/uploads` imposé par Docker Compose |
| Ordre instable de l'historique de connexion (même horodatage PostgreSQL dans une transaction) | Horodatage applicatif et tri départagé par identifiant |
| Les journaux de l'application étaient désactivés lorsque les migrations s'exécutaient dans le même processus | `fileConfig(..., disable_existing_loggers=False)` |
| Plusieurs boutons « Modifier » et « Supprimer » portaient le même nom accessible | Noms distincts (« Modifier le rôle Chef de chantier ») |
| `cli.py` était exclu de la couverture | Exclusion supprimée ; la commande est testée |

Aucune assertion n'a été affaiblie : chaque test qui a échoué a conduit à corriger le code, ou à corriger le test quand c'était le test qui supposait mal le comportement attendu. Dans ce dernier cas, la raison est expliquée en commentaire.

## 4. Limites et points non vérifiés

- **WebKit (Safari)** : les tests E2E n'ont pas pu être exécutés localement, faute de la bibliothèque `libavif16` sur le poste. Pour l'installer : `sudo apt-get install libavif16` ou `sudo npx playwright install-deps webkit`. La CI les prévoit.
- **CI GitHub Actions** : le workflow est écrit et ses étapes ont été reproduites localement avec `make ci`, mais il **n'a pas encore été exécuté sur GitHub**, car le dépôt n'a pas été poussé. gitleaks n'est pas installé localement et ne s'exécute que dans la CI.
- **Diagrammes Mermaid** : la syntaxe a été relue, mais les diagrammes **n'ont pas été rendus par un outil de validation**. Le téléchargement de `mermaid-cli` n'a pas été autorisé sur le poste. GitHub les affichera ; une erreur de syntaxe y serait visible immédiatement.
- **OWASP ZAP** : non disponible, donc pas d'analyse dynamique. Les attaques courantes sont couvertes par `tests/test_security.py`.
- **Skill « Apple Design »** : absent de l'environnement ; les principes publics des HIG ont été appliqués directement.
- **Accessibilité** : vérifiée par l'analyse statique, les tests par rôles et les contrastes calculés. Aucun audit avec un lecteur d'écran réel (NVDA, VoiceOver) n'a été fait ; c'est recommandé avant la soutenance.
- **Ajouts ultérieurs** : les modules métier, la connexion Google, l'export et l'anonymisation des données personnelles ont été réalisés ensuite (voir les sections suivantes).

## 5. Avant la soutenance

1. Pousser la branche et vérifier que la CI GitHub est entièrement verte, y compris gitleaks et WebKit.
2. Sur la machine de démonstration : `make stack`, puis `make create-admin` et `make demo` (noter les mots de passe affichés).
3. Préparer une application TOTP (Google Authenticator, Aegis…) pour les comptes ingénieur et administrateur, et conserver leurs codes de récupération.
4. Faire un passage avec un lecteur d'écran sur les écrans de connexion et d'administration.

---

# Addendum — modules métier

Date : 6 décembre 2026. Branche : `feature/modules-metier` (au-dessus de `feature/gestion-utilisateurs`). Détail fonctionnel et règles de gestion : [modules-metier.md](modules-metier.md).

## Livré

- **Simulation** (RG02) : publique et enregistrable par le client. Estimation par règles à partir d'un référentiel modifiable, ou par un modèle de régression entraîné. Le résultat donne le coût, la durée, la main-d'œuvre et les matériaux, avec des avertissements de cohérence.
- **Demandes et études** (RG03–RG06) : dépôt depuis une simulation ou non, modification puis annulation motivée. Affectation d'un ingénieur, selon sa charge et sa disponibilité. Étude technique, validée faisable ou non faisable.
- **Devis** (RG07–RG10) : versions successives et catalogue de prestations. Montants calculés par le serveur. Transmission au client, qui accepte, refuse ou demande une révision. Gestion de l'expiration et impression. L'acceptation crée le projet.
- **Projets** (RG11–RG17) :
  - étapes, tâches et sous-tâches ;
  - dépendances sans cycle ;
  - avancement historisé et calculé en cascade ;
  - photos protégées et matériaux, avec une alerte de dépassement du budget ;
  - transitions d'état, réception par le client, clôture.
- **Prédiction** (RG15) : proposition de planning, validée ou rejetée par l'ingénieur avant toute application. L'administrateur peut entraîner, comparer et activer des modèles.
- **Interface** : 13 nouvelles routes (simulation, demandes, devis, projets, administration de l'estimation et des prestations), avec des menus et un espace d'accueil qui s'adaptent aux permissions.
- **API** : 59 nouvelles opérations (120 au total). Une migration additive : 18 tables, 21 index.

## Résultats vérifiés

| Vérification | Résultat |
|---|---|
| Backend | 211 tests réussis, couverture 95,0 % |
| Frontend | 183 tests réussis, couverture 89,3 % des instructions et 91,2 % des lignes, seuils respectés |
| E2E Chromium | 13 parcours réussis, dont le parcours métier complet du client à la clôture |
| E2E Firefox | Les 2 parcours métier réussis |
| `make ci` | Réussi : Ruff, mypy, ESLint, Prettier, `tsc`, Bandit, pip-audit, npm audit, tests, build |
| Migration | Montée, descente, remontée et `alembic check` sans écart (base jetable), puis appliquée à la base de développement |

## Défauts trouvés et corrigés pendant les tests

- Une sous-tâche pouvait progresser alors qu'une dépendance de sa tâche parente n'était pas achevée. Les dépendances sont désormais vérifiées sur toute l'ascendance.
- Le bouton « Clôturer » pouvait s'afficher pour le client. Un indicateur `can_close` est maintenant calculé par le serveur, et des tests le vérifient.
- Les sections des pages métier n'avaient pas de marge intérieure : le contenu touchait le bord des cartes, ce que la capture E2E du devis a révélé. Une option `padded` a été ajoutée au composant de section.
- Bandit signalait des `assert` dans le code applicatif. Ils ont été remplacés par des vérifications explicites, qui restent actives avec `python -O`.
- Le test frontend existant des sessions comportait une condition de course, visible seulement sous charge. Il attend désormais le dialogue au lieu de le lire immédiatement.

## Limites

- **Valeurs de démonstration** : le référentiel de coûts, les prix des prestations et les ratios de matériaux sont des ordres de grandeur. Ils n'ont pas été validés auprès de professionnels malgaches et doivent être ajustés avant tout usage réel.
- **Modèle de prédiction** : sa qualité dépend des chantiers de référence fournis. Aucun jeu de données réel n'a été vérifié dans le cadre de ce travail. Le système n'active un modèle que s'il bat le calcul par règles en validation croisée.
- **Non relancés après les modules métier** : les autres fichiers E2E sur Firefox, les E2E sur la pile Docker (Caddy et CSP stricte) et WebKit (dépendances système absentes sur le poste).
- **Connexion Google** : testée avec des réponses de Google simulées, pas avec de vrais identifiants. À essayer après avoir créé les identifiants OAuth (voir [deploiement.md](deploiement.md)).

## Export PDF, connexion Google et données personnelles

- **PDF des devis** (`GET /quotes/{id}/pdf`) : généré par le serveur avec ReportLab (licence BSD, polices standard Helvetica), mêmes droits d'accès que le détail du devis.
- **Connexion Google** (facultative) : OpenID Connect avec PKCE et nonce, jeton d'identité vérifié avec les clés publiques de Google, ticket à usage unique ; la MFA n'est jamais contournée.
- **Données personnelles** : export JSON sans aucun secret ; suppression du compte par anonymisation, refusée tant qu'un dossier est en cours ; effacement par un administrateur sur un compte désactivé.

| Vérification | Résultat |
|---|---|
| Backend | 249 tests réussis, couverture 95,2 % |
| Frontend | 206 tests réussis, 89,5 % des instructions et 91,3 % des lignes |
| E2E | 14 parcours réussis sur Chromium et sur Firefox, dont le téléchargement du PDF et la suppression de compte |
| `make ci` | Réussi |
| Migration | Additive (2 tables, 1 colonne, 1 contrainte), appliquée à la base de développement |

Défaut trouvé par les tests E2E : après la suppression du compte, la garde des pages protégées redirigeait vers la connexion avant l'affichage de la confirmation. La page publique « Compte supprimé » est maintenant ouverte par un chargement complet, qui vide aussi la mémoire du navigateur.

# Sécurité

## Principes

- **Moindre privilège**. Chaque route exige une permission précise, et un utilisateur n'agit que sur ses propres données. Voir [permissions.md](permissions.md).
- **Aucun secret consultable**. Ni l'API ni l'interface d'administration n'exposent un mot de passe, un secret MFA, un code de récupération ou un jeton. Seules leurs empreintes ou leurs versions chiffrées sont stockées.
- **Aucun secret dans le code**. La configuration vient de l'environnement (`backend/.env.example` et `.env.example` ne contiennent que des valeurs factices). L'application refuse de démarrer si `JWT_SECRET` fait moins de 32 octets ou si `MFA_ENCRYPTION_KEY` n'est pas une clé de 32 octets. En production, `COOKIE_SECURE=false` et un envoi d'emails autre que SMTP sont refusés.
- **Aucun compte ni mot de passe par défaut**. Voir [base-de-donnees.md](base-de-donnees.md#seed-et-comptes).

## Correspondance avec l'OWASP Top 10 (2021)

| Risque | Mesures |
|---|---|
| A01 Contrôle d'accès défaillant | RBAC vérifié côté serveur sur chaque route ; routes `/users/me` sans identifiant (pas d'IDOR) ; garde-fous contre l'élévation de privilèges et la perte du dernier administrateur ; actions sensibles interdites sur son propre compte |
| A02 Défaillances cryptographiques | Argon2id ; JWT HS256 avec secret ≥ 32 octets, `iss`/`exp` vérifiés sans tolérance ; AES-256-GCM pour les secrets TOTP (identifiant utilisateur en donnée associée) ; jetons aléatoires de 256 bits stockés en SHA-256 ; HSTS en production |
| A03 Injection | Requêtes SQLAlchemy paramétrées ; échappement de `%` et `_` dans la recherche ; schémas Pydantic stricts ; noms validés par expression régulière (lettres, espaces, apostrophes, traits d'union) ; React échappe tout le contenu affiché (aucun `dangerouslySetInnerHTML`) |
| A04 Conception non sécurisée | Réponses identiques à l'inscription et au mot de passe oublié (pas d'énumération) ; jetons à usage unique et de courte durée ; réauthentification avant les actions sensibles |
| A05 Mauvaise configuration | En-têtes de sécurité ; CSP stricte ; documentation OpenAPI désactivée en production ; erreurs génériques sans trace technique ; conteneur non privilégié |
| A06 Composants vulnérables | `pip-audit` et `npm audit` en CI ; dépendances figées (`requirements.prod.lock`, `package-lock.json`) |
| A07 Identification et authentification | Politique de mot de passe ; verrouillage progressif ; MFA TOTP (obligatoire pour ingénieurs et administrateurs) ; rotation des jetons de renouvellement avec détection de rejeu ; sessions révocables ; alerte de connexion depuis un nouvel appareil |
| A08 Intégrité des logiciels et des données | Lockfiles ; images construites en CI ; vérification de signature des JWT ; Bandit et gitleaks en CI |
| A09 Journalisation et surveillance | Journal d'audit des actions sensibles et des événements de sécurité (rejeu, échecs MFA) ; historique des connexions ; masquage automatique des secrets dans les journaux |
| A10 SSRF | L'API n'effectue aucune requête sortante choisie par l'utilisateur (seulement le SMTP configuré) |

## Limitation de débit et verrouillage

Les compteurs sont persistés dans PostgreSQL (fenêtre glissante), ce qui les rend fiables même avec plusieurs processus. Une réponse 429 indique le délai d'attente dans `Retry-After`.

| Action | Limite |
|---|---|
| Inscription | 5 par heure et par IP |
| Connexion | 30 par 15 min et par IP ; **verrouillage du compte** après 5 échecs en 15 min (valeurs de la politique) |
| Renvoi du lien de vérification | 3 par heure et par adresse, 10 par heure et par IP |
| Mot de passe oublié | 3 par heure et par adresse, 10 par heure et par IP |
| Réinitialisation du mot de passe | 10 par heure et par IP |
| Réauthentification (MFA, rôle…) | 5 par 15 min et par utilisateur |
| Changement de photo | 20 par heure et par utilisateur |
| Défi MFA | 5 essais, puis le défi est invalidé |

Les adresses email sont normalisées (minuscules, espaces retirés) avant comptage : changer la casse ne contourne pas la limite. `X-Forwarded-For` n'est pris en compte que s'il provient d'un proxy listé dans `TRUSTED_PROXIES` (adresses ou réseaux CIDR). Sinon, un client ne peut pas usurper une autre IP.

## Navigateur

| Mesure | Détail |
|---|---|
| Stockage des jetons | Jeton d'accès en mémoire uniquement ; renouvellement par cookie HttpOnly, Secure, `SameSite=Strict`, limité au chemin `/api/v1/auth` ; règle ESLint interdisant `localStorage` |
| CSRF | Double soumission (cookie `iolty_csrf` et en-tête `X-CSRF-Token`, comparaison en temps constant) sur les routes qui s'appuient sur le cookie ; les autres exigent l'en-tête `Authorization` |
| Liens par email | Jeton dans le fragment `#token=` (jamais transmis au serveur, ni dans les journaux du proxy), effacé de l'adresse dès sa lecture |
| Redirection après connexion | Uniquement vers un chemin interne (`safeInternalPath` refuse `//`, `/\`, les URL absolues et les pages de connexion) |
| CSP de l'interface (Caddy) | `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'` |
| CSP de l'API | `default-src 'none'; frame-ancestors 'none'; sandbox` |
| Autres en-têtes | `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin`, `Cache-Control: no-store` sur les routes d'authentification et de compte, HSTS en production |
| CORS | Désactivé par défaut (même origine) ; si configuré, liste explicite d'origines, sans caractère générique |

## Fichiers téléversés (photo de profil)

- 2 Mo au maximum (et 5 Mo au maximum pour toute requête). Seuls JPEG, PNG et WebP sont acceptés, **d'après le contenu réel** et non d'après l'extension ou le type déclaré.
- Protection contre les bombes de décompression (16 mégapixels au maximum). Les images corrompues ou tronquées sont refusées avec une erreur 422.
- L'image est **ré-encodée** en WebP 512×512, ce qui supprime les métadonnées EXIF et tout contenu caché. Le fichier est stocké sous un nom aléatoire, hors de la racine web, et servi avec `nosniff` et la CSP `sandbox`.
- Les tests vérifient qu'un script PHP, une page HTML, un exécutable, un GIF ou un SVG renommé en `.png` est refusé, de même qu'une tentative de traversée de répertoire sur la route de lecture.

## Données personnelles

- **Export** (`GET /users/me/export`) : fichier JSON de toutes les données du compte (profil, sessions, historique de connexion, simulations, demandes, devis transmis, projets, activité). Les colonnes `password_hash`, `token_hash`, `secret_encrypted` et `code_hash` sont exclues quelle que soit la table ; un test vérifie qu'aucune n'apparaît. Limité à 5 exports par heure, journalisé.
- **Suppression** : mot de passe et saisie de « SUPPRIMER » exigés ; anonymisation irréversible décrite dans [base-de-donnees.md](base-de-donnees.md#règles-dintégrité). Un email de confirmation est envoyé à l'ancienne adresse.
- Un administrateur n'efface les données qu'après avoir désactivé le compte, avec son propre mot de passe ; l'action est journalisée sans donnée personnelle.

### Documents juridiques et consentements

Le texte des documents est un Markdown restreint : le serveur refuse le HTML et les liens autres que `https`, `mailto`, `tel` ou internes, et l'interface construit des éléments React sans jamais insérer de HTML. Les acceptations n'enregistrent ni adresse IP ni appareil ; seul le journal d'audit, purgé après un an, les contient. Voir [legal/IMPLEMENTATION.md](legal/IMPLEMENTATION.md).

## Journalisation

- Un filtre (`core/logging.py`) masque les valeurs associées à `password`, `token`, `secret`, `code`, `authorization` et `cookie`.
- Les détails du journal d'audit passent par une liste d'exclusion : aucune clé contenant `password`, `secret`, `token`, `code`, `hash` ou `otp` n'est enregistrée.
- Les erreurs inattendues renvoient un message générique ; la trace technique reste dans les journaux du serveur.
- Le mode console d'envoi d'emails ne journalise que le destinataire et le sujet, jamais le corps du message, qui contient les liens à jeton.

## Tests de sécurité

`backend/tests/test_security.py` (22 tests) couvre :

- les JWT expirés ou altérés, les en-têtes d'authentification absents ou malformés, la réutilisation d'un jeton de renouvellement révoqué ;
- l'accès d'un client ou d'un ingénieur aux routes d'administration, ainsi que l'accès au profil ou à la session d'un autre utilisateur ;
- l'affectation de masse à l'inscription (`role_id`, `status`…) ;
- l'injection SQL, les charges XSS, l'absence de jeton CSRF et le contournement de la MFA ;
- le contournement de la limitation de débit (casse de l'adresse, `X-Forwarded-For` usurpé) ;
- l'absence de secrets dans les réponses et les journaux, les en-têtes de sécurité, une configuration CORS restrictive, les corps de requête trop volumineux et les erreurs génériques.

`tests/test_admin.py` et `tests/test_admin_edges.py` couvrent l'élévation de privilèges et la protection du dernier administrateur. Côté interface, les tests vérifient le refus des redirections externes et la purge des jetons de lien.

Ces tests s'exécutent uniquement sur la base de test locale ou dans la CI. **Aucun test offensif ne doit viser un environnement de production.**

## Signaler une vulnérabilité

Contactez directement l'équipe du projet ; ne publiez pas de ticket public avant la correction.

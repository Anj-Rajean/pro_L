# Authentification et sessions

## Jetons et cookies

| Élément | Où | Durée | Contenu et protection |
|---|---|---|---|
| Jeton d'accès (JWT HS256) | Mémoire JavaScript uniquement | 15 min | `sub` (utilisateur), `sid` (session), `typ=access`, `iss`, `iat`, `exp` ; vérifié à chaque requête, ainsi que l'état de la session et du compte |
| Jeton de renouvellement | Cookie `iolty_refresh` : HttpOnly, Secure, `SameSite=Strict`, `Path=/api/v1/auth` | 7 jours (inactivité max. 72 h) | Valeur aléatoire ; seule son empreinte SHA-256 est en base (`refresh_tokens`) ; **rotation à chaque usage** |
| Jeton CSRF | Cookie `iolty_csrf` (lisible), renvoyé dans l'en-tête `X-CSRF-Token` | Durée de la session | Double soumission, exigée pour `/auth/refresh` et `/auth/logout` |
| Liens reçus par email | Fragment d'URL `#token=…` | 24 h (vérification), 30 min (réinitialisation), 72 h (invitation) | Usage unique, empreinte SHA-256 en base. Le fragment n'est jamais envoyé au serveur web ; l'interface le lit puis l'efface de l'adresse |

Les mots de passe sont hachés avec **Argon2id** : 64 Mio de mémoire, 3 itérations, parallélisme 4 (profil RFC 9106, au-delà du minimum OWASP). Ils sont re-hachés automatiquement à la connexion si ces paramètres changent.

## Inscription et vérification de l'adresse

```mermaid
sequenceDiagram
    actor V as Visiteur
    participant W as Interface
    participant A as API
    participant M as Email
    V->>W: Formulaire d'inscription (validé par Zod)
    W->>A: POST /auth/register
    Note over A: 5 inscriptions par heure et par IP<br/>règles de mot de passe et politique
    alt adresse inconnue
        A->>A: compte CLIENT « pending_verification »
        A->>M: lien /verifier-email#token=…
    else adresse déjà utilisée
        A->>M: « quelqu'un a tenté de créer un compte »
    end
    A-->>W: 202, même réponse dans les deux cas (pas d'énumération)
    V->>W: Ouvre le lien
    W->>A: POST /auth/verify-email {token}
    A->>A: jeton à usage unique, compte « active »
    A-->>W: 200
```

Le rôle n'est jamais choisi par le visiteur. Une inscription publique crée toujours un compte **Client**, et les champs inattendus sont refusés (`extra="forbid"`), ce qui bloque l'affectation de masse. Les ingénieurs et les administrateurs rejoignent la plateforme uniquement **sur invitation**.

## Connexion

```mermaid
sequenceDiagram
    actor U as Utilisateur
    participant W as Interface
    participant A as API
    U->>W: email + mot de passe
    W->>A: POST /auth/login
    A->>A: limite 30 essais / 15 min par IP<br/>verrouillage après 5 échecs / 15 min par adresse
    alt identifiants invalides
        A-->>W: 401 « Adresse email ou mot de passe incorrect. » (message unique)
    else compte suspendu ou adresse non vérifiée
        A-->>W: 403 avec un code explicite (le mot de passe est déjà prouvé)
    else MFA activée
        A-->>W: 200 {status: "mfa_required", challenge_token}
        W->>A: POST /auth/mfa/verify {challenge_token, code}
        A-->>W: 200 session ouverte
    else rôle exigeant la MFA, pas encore configurée
        A-->>W: 200 {status: "mfa_enrollment_required", challenge_token}
        Note over W,A: voir mfa.md
    else
        A-->>W: 200 {status: "authenticated", access_token, user}<br/>Set-Cookie iolty_refresh, iolty_csrf
    end
    W->>W: redirection vers la page demandée (chemin interne validé)<br/>ou vers l'espace du rôle
```

- Les comparaisons de mots de passe prennent un temps constant. Quand l'adresse est inconnue, un hachage factice est vérifié pour égaliser les temps de réponse.
- Chaque tentative est enregistrée dans `login_attempts` : réussite, motif, IP et navigateur, mais jamais le mot de passe saisi. L'utilisateur consulte cet historique dans *Sécurité*.
- Une connexion depuis un appareil inconnu déclenche un email d'alerte, si la politique l'active.

## Renouvellement (rotation et détection de rejeu)

```mermaid
sequenceDiagram
    participant W as Interface
    participant A as API
    W->>A: requête avec Authorization: Bearer (expiré)
    A-->>W: 401
    W->>A: POST /auth/refresh<br/>cookie iolty_refresh + X-CSRF-Token
    alt jeton valide et jamais utilisé
        A->>A: marque l'ancien jeton utilisé, en émet un nouveau
        A-->>W: 200 nouveau jeton d'accès + nouveau cookie
        W->>A: rejoue la requête initiale (une seule fois)
    else jeton déjà utilisé (vol probable)
        A->>A: révoque toute la session, journal d'audit
        A-->>W: 401 « Session révoquée par sécurité »
        W->>W: page « Session expirée »
    end
```

Côté interface, les renouvellements simultanés, y compris entre plusieurs onglets, sont sérialisés par `navigator.locks` et une promesse partagée. Sans cette précaution, deux onglets présenteraient le même jeton et le second déclencherait la détection de rejeu.

## Déconnexion et sessions

- `POST /auth/logout` révoque la session courante. `POST /auth/logout-all` révoque toutes les sessions de l'utilisateur.
- *Appareils et sessions* liste les sessions actives et permet d'en fermer une, ou toutes sauf l'appareil courant.
- Changer son mot de passe ferme les autres sessions. Le réinitialiser les ferme toutes.
- Un administrateur peut révoquer une session ou toutes les sessions d'un compte. La suspension, la désactivation, un changement de rôle ou une réinitialisation MFA ferment aussi toutes les sessions.

## Mot de passe oublié

```mermaid
sequenceDiagram
    actor U as Utilisateur
    participant W as Interface
    participant A as API
    participant M as Email
    U->>W: adresse email
    W->>A: POST /auth/forgot-password
    Note over A: 3 demandes par heure et par adresse
    A->>M: lien /reinitialiser#token=… (30 min), si le compte existe et est actif
    A-->>W: 202, toujours la même réponse
    U->>W: nouveau mot de passe (×2)
    W->>A: POST /auth/reset-password {token, password, password_confirm}
    A->>A: jeton à usage unique, politique de mot de passe,<br/>toutes les sessions fermées
    A->>M: confirmation « mot de passe modifié »
    A-->>W: 200
```

## Règles de mot de passe

Ces règles sont partagées par le backend (`core/validation.py`) et le frontend (`lib/validation.ts`) :

- 12 caractères au minimum, valeur modifiable par la politique entre 10 et 64. 128 caractères au maximum.
- Au moins une minuscule, une majuscule et un chiffre.
- Refusé s'il figure dans la liste des mots de passe courants, ou s'il contient la partie locale de l'adresse email.
- L'interface affiche un indicateur de robustesse et la liste des règles non respectées.

## Invitations

L'administrateur invite un **ingénieur** ou un **administrateur**. Le rôle Client est exclu : les clients s'inscrivent eux-mêmes. L'invité reçoit un lien `/invitation#token=…` valable 72 h. Il complète son nom, son téléphone et son mot de passe ; son adresse est considérée comme vérifiée. Renvoyer une invitation révoque la précédente et émet un nouveau lien. Une invitation acceptée ne peut plus être renvoyée ni révoquée.

## Connexion avec Google

Facultative : elle n'apparaît que si `GOOGLE_CLIENT_ID` et `GOOGLE_CLIENT_SECRET` sont définis (identifiants OAuth « Application Web » créés dans Google Cloud, avec l'URI de redirection `<FRONTEND_URL>/api/v1/auth/google/callback`). Sans eux, `/auth/providers` renvoie `{"google": false}` et les routes Google répondent 404.

```mermaid
sequenceDiagram
    participant N as Navigateur
    participant A as API IOLTY
    participant G as Google
    N->>A: GET /auth/google/start
    A-->>N: 302 vers Google (state, nonce, PKCE S256) + cookie signé iolty_google (HttpOnly, Lax, 10 min)
    N->>G: Choix du compte, consentement
    G-->>N: 302 /auth/google/callback?code&state
    N->>A: GET /auth/google/callback (cookie iolty_google)
    A->>G: Échange du code (client_secret + code_verifier)
    G-->>A: id_token
    A->>A: Vérifie signature (clés Google), iss, aud, exp, nonce, email_verified
    A-->>N: 302 /connexion/google#token=<ticket 2 min, usage unique>
    N->>A: POST /auth/google/complete {token}
    A-->>N: authenticated | mfa_required | mfa_enrollment_required
```

- **Correspondance des comptes** : un compte Google déjà associé est retrouvé par son identifiant stable (`sub`). Sinon, une adresse **confirmée par Google** retrouve le compte IOLTY de même adresse et l'y associe ; l'utilisateur en est prévenu par email. Sinon, un compte **Client** est créé, seulement si les conditions d'utilisation ont été acceptées sur la page d'inscription (`accept_terms=true`).
- **Le second facteur n'est jamais contourné** : le ticket mène au même défi MFA (ou à l'enrôlement obligatoire) qu'un mot de passe.
- **Refus** (renvoyés à la page de connexion par `?google=<code>`) : `cancelled`, `failed` (état falsifié, jeton invalide, Google injoignable), `suspended`, `unavailable` (compte désactivé), `email_not_verified`, `other_account` (compte IOLTY déjà associé à un autre compte Google). Aucune association n'est créée pour un compte suspendu ou désactivé.
- **Rien de Google n'est conservé** à part `sub` (table `user_identities`) : ni jeton d'accès, ni jeton d'identité.
- Un compte créé avec Google n'a pas de mot de passe. Pour en définir un (nécessaire pour activer la MFA facultative, dissocier Google ou supprimer le compte), l'utilisateur reçoit un lien de réinitialisation depuis *Mon compte › Sécurité*. Dissocier Google est refusé tant qu'aucun mot de passe n'existe.

## Changement d'adresse email

L'utilisateur demande le changement et le confirme avec son mot de passe. Un lien est envoyé à la **nouvelle** adresse (`/confirmer-email#token=…`), et l'ancienne adresse reçoit une notification. Le changement ne s'applique qu'au clic sur ce lien.

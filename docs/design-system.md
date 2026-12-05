# Design system

L'interface suit les principes des **Apple Human Interface Guidelines** : clarté, hiérarchie par la typographie et l'espacement, retenue dans la couleur, profondeur légère, et retours immédiats à chaque action.

> Le skill « Apple Design » de Claude Code n'était pas installé sur le poste de développement. Les principes des HIG publiques ont été appliqués directement ; aucun skill n'a été utilisé pour cela.

**Aucune police propriétaire n'est distribuée.** La pile de polices (`-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', Roboto, …`) utilise uniquement les polices déjà installées sur l'appareil de l'utilisateur. Rien n'est téléchargé, et la CSP l'interdit de toute façon (`font-src 'self'`).

## Jetons (`frontend/src/styles/index.css`)

Les couleurs sont des variables CSS `--c-*` exposées à Tailwind 4 (`@theme`). Le thème sombre a ses **propres valeurs**, choisies pour le contraste ; ce n'est pas une inversion automatique. Il suit `prefers-color-scheme` et peut être forcé par `data-theme`.

| Jeton | Clair | Sombre | Usage |
|---|---|---|---|
| `background` | `#f5f5f7` | `#000000` | Fond de page groupé |
| `surface` | `#ffffff` | `#1c1c1e` | Cartes, dialogues, barre latérale |
| `label` | `#1d1d1f` | `#f5f5f7` | Texte principal |
| `label-2` | `#515154` | `#c7c7cc` | Texte secondaire |
| `label-3` | `#6e6e73` | `#a1a1a6` | Légendes, métadonnées |
| `accent` | `#2563eb` | `#4c8dff` | Actions principales, liens, focus |
| `success` / `warning` / `danger` | `#15803d` / `#b45309` / `#c62828` | `#4ade80` / `#fbbf24` / `#ff6b6b` | États, toujours accompagnés d'une icône ou d'un libellé |

**Contrastes mesurés (WCAG 2.2, texte normal, minimum 4,5:1)** :

- thème clair, sur `surface` : `label` 16,8, `label-2` 7,9, `label-3` 5,1, `accent` 5,2, `danger` 5,6, `success` 5,0, `warning` 5,0 ;
- thème clair, sur `background` : `label-3` 4,7, `accent` 4,8, `warning` 4,6, `success` 4,6 ;
- thème sombre, sur `surface` : tous au-dessus de 5,3.

| Typographie | Taille / interligne |
|---|---|
| `caption` | 12 / 16 px |
| `footnote` | 13 / 18 px |
| `body` | 15 / 22 px |
| `headline` | 15 px, semi-gras |
| `title3` · `title2` · `title1` · `large` | 20 · 24 · 30 · 34 px |

Rayons : `control` 10 px, `card` 16 px, `sheet` 20 px. Ombres douces (`shadow-card`, `shadow-overlay`). Animations brèves (`fade-in`, `sheet-in`, `toast-in`), désactivées si l'utilisateur a demandé `prefers-reduced-motion`.

## Composants (`frontend/src/components/ui`)

| Composant | Points clés |
|---|---|
| `Button` | Variantes `primary`, `secondary`, `plain`, `destructive`, `destructive-plain` ; état `loading` (spinner et `aria-busy`) ; hauteurs 32, 40 et 48 px |
| `Field`, `Input`, `Textarea`, `Select` | Libellé associé, aide et erreur liées par `aria-describedby` ; `aria-invalid` ; astérisque « obligatoire » exclu du nom accessible |
| `PasswordInput` | Bouton afficher/masquer ; jauge de robustesse annoncée ; règles non respectées listées |
| `OTPInput` | Six chiffres, `autocomplete="one-time-code"`, collage d'un code avec espaces, validation automatique quand le code est complet |
| `Checkbox`, `Switch` | Rôles natifs (`checkbox`, `switch`) |
| `Dialog`, `ConfirmDialog` | `<dialog>` natif (piège de focus, Échap), titre et description liés ; version non refermable pour l'affichage unique des codes de récupération |
| `Dropdown` | `role="menu"`, flèches, Échap, Tab ; retour du focus au bouton |
| `DataTable`, `Pagination` | En-têtes triables (`aria-sort`), colonnes masquables sur petit écran, plage annoncée (`aria-live`) |
| `Toast` | `role="status"` ou `role="alert"` selon la gravité, disparition après 4,5 s |
| `States` | `EmptyState`, `ErrorState` (avec réessai), `Alert` |
| `Skeleton`, `Spinner` | Chargement sans décalage de mise en page |
| `Settings` | Sections, lignes et cartes de réglages dans le style des Réglages d'iOS et macOS |

## Accessibilité (WCAG 2.2 AA)

- Lien d'évitement « Aller au contenu », repères (`main`, `nav`, `complementary`) et titres hiérarchisés sur chaque écran.
- Focus toujours visible (contour de 3 px, décalé de 2 px). Ordre de tabulation naturel.
- Tout est utilisable au clavier : menus, dialogues, tri des tableaux, saisie OTP.
- Les erreurs de formulaire sont liées au champ et annoncées. Après une soumission refusée par la validation du navigateur, le focus va au premier champ en erreur ; les erreurs renvoyées par le serveur s'affichent sous les champs concernés.
- Une information n'est jamais transmise par la couleur seule : les états ont toujours un libellé, et les badges ont un texte.
- Les graphiques du tableau de bord sont doublés d'un tableau lisible par les lecteurs d'écran.
- Cibles d'au moins 32 px (minimum WCAG 2.2 AA : 24 px). Les commandes principales des formulaires d'authentification font 48 px, proche des 44 pt recommandés par les HIG.
- Vérifié par `eslint-plugin-jsx-a11y` et par les tests RTL, qui sélectionnent les éléments par rôle et nom accessible.

## Adaptation aux écrans

Points de contrôle testés par Playwright : **390 px** (téléphone), **768 px** (tablette), **1440 px** et **1920 px** (ordinateurs). Aucun défilement horizontal n'est toléré.

- Jusqu'à 1023 px, la barre latérale devient un menu escamotable.
- Les tableaux masquent leurs colonnes secondaires sur les petits écrans ; la colonne principale garde les informations essentielles.
- Les formulaires passent de deux colonnes à une seule.

## Écrans

31 routes ; chaque écran a ses états de chargement, d'erreur et de liste vide.

| Espace | Écrans |
|---|---|
| Public | Accueil, Conditions d'utilisation, Connexion, Vérification MFA, Code de récupération, Enrôlement MFA obligatoire, Inscription, Mot de passe oublié, Réinitialisation, Vérification de l'email, Confirmation du nouvel email, Invitation, Session expirée, Compte suspendu, Accès refusé, Page introuvable |
| Client / Ingénieur | Mon espace |
| Mon compte | Vue d'ensemble, Informations personnelles (photo, adresse, email), Profil professionnel (ingénieur), Sécurité (mot de passe, MFA, historique), Appareils et sessions, Notifications |
| Administration | Tableau de bord, Utilisateurs, Fiche utilisateur, Invitations, Rôles, Permissions, Journal d'audit, Politique de sécurité |

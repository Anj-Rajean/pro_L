# Design system

L'interface suit les principes des **Apple Human Interface Guidelines** : clarté, hiérarchie par la typographie et l'espacement, retenue dans la couleur, profondeur légère, et retours immédiats à chaque action.

Depuis décembre 2026, l'identité visuelle s'inspire du **« Liquid Glass » de macOS Tahoe**. Les couleurs de marque restent en aplats. La profondeur vient de la photographie, de la transparence et du flou des surfaces flottantes : capsule de navigation, barre supérieure, menus, carte de suivi. Les contenus (formulaires, tableaux, réglages) restent opaques pour rester lisibles.

> Le skill « Apple Design » de Claude Code n'était pas installé sur le poste de développement. Les principes des HIG publiques ont été appliqués directement ; aucun skill n'a été utilisé pour cela.

**Aucune police propriétaire n'est distribuée.** L'application utilise deux polices libres sous licence SIL OFL 1.1 :

- **Inter** pour l'interface ;
- **Bricolage Grotesque** pour les titres (`font-display`).

Elles viennent des paquets `@fontsource-variable/*` et sont incluses dans le build, puis servies par l'application elle-même : aucun CDN, ce qui respecte la CSP `font-src 'self'`. Le navigateur ne télécharge que les sous-ensembles Unicode nécessaires. Le repli est `system-ui`.

## Jetons (`frontend/src/styles/index.css`)

Les couleurs sont des variables CSS `--c-*` exposées à Tailwind 4 (`@theme`). Le thème sombre a ses **propres valeurs**, choisies pour le contraste ; ce n'est pas une inversion automatique. Il suit `prefers-color-scheme` et peut être forcé par `data-theme`.

| Jeton | Clair | Sombre | Usage |
|---|---|---|---|
| `background` | `#fafafa` | `#000000` | Fond de page groupé |
| `surface` | `#ffffff` | `#1c1c1e` | Cartes, dialogues, barre latérale |
| `label` | `#171717` | `#f5f5f7` | Texte principal |
| `label-2` | `#525252` | `#c7c7cc` | Texte secondaire |
| `label-3` | `#6b6b6b` | `#a1a1a6` | Légendes, métadonnées |
| `accent` (vert pétrole) | `#0a7c6e` | `#3cc4ae` | Boutons, icônes, progression, liens, focus |
| `on-accent` | `#ffffff` | `#04201c` | Texte sur `accent` |
| `amber` / `orange` | `#f59e0b` / `#ff6b35` | idem | Accents décoratifs ponctuels ; jamais seuls pour porter une information |
| `success` / `warning` / `danger` | `#15803d` / `#b45309` / `#c62828` | `#4ade80` / `#fbbf24` / `#ff6b6b` | États, toujours accompagnés d'une icône ou d'un libellé |

**Contrastes calculés (WCAG 2.2, texte normal, minimum 4,5:1)** :

- thème clair, sur `surface` : `label` 17,9, `label-2` 7,8, `label-3` 5,3, `accent` 5,1, `danger` 5,6, `success` 5,0, `warning` 5,0 ;
- thème clair, sur `background` : `label-3` 5,1, `accent` 4,9, `danger` 5,4, `success` 4,8, `warning` 4,8 ;
- texte blanc sur `accent` : 5,1 ;
- section active (`accent` sur `accent-soft`, en gras) : 4,5 ;
- thème sombre : `accent` 7,9 sur `surface` et 9,7 sur `background` ; `on-accent` sur `accent` 7,9 ; les autres jetons sombres sont inchangés (au-dessus de 5,3).

### Verre (Liquid Glass)

Le verre est défini par des variables CSS et appliqué avec les classes `.glass` et `.glass-strong` :

| Variable | Clair | Rôle |
|---|---|---|
| `--glass-bg` | `rgba(255,255,255,.42)` | Fond translucide (capsule, barre supérieure) |
| `--glass-bg-strong` | `rgba(255,255,255,.88)` | Verre plus opaque, là où l'arrière-plan gênerait la lecture (menus, carte posée sur la photo) |
| `--glass-filter` | `blur(18px) saturate(120%)` | Flou d'arrière-plan |
| `--glass-filter-scrolled` | `blur(26px) saturate(130%)` | Flou un peu plus fort après défilement |
| `--glass-border` | `1px solid rgba(255,255,255,.65)` | Bordure claire |
| `--glass-shadow` | `0 10px 30px rgba(0,0,0,.10)`, `inset 0 1px 0 rgba(255,255,255,.75)` | Ombre portée et reflet interne |
| `--glass-bg-fallback` | `rgba(250,250,250,.96)` | Fond opaque si `backdrop-filter` n'est pas pris en charge, ou si `prefers-reduced-transparency` est demandé |

Le thème sombre a ses propres valeurs de verre.

### Apparence

L'utilisateur choisit Clair, Sombre ou Système dans **Paramètres → Apparence**. Ce choix est une simple préférence d'affichage, enregistrée dans le `localStorage` sous la clé `iolty.apparence`. Aucune donnée d'authentification n'y est stockée. « Système » retire `data-theme` et laisse la main à `prefers-color-scheme`.

| Typographie | Taille / interligne |
|---|---|
| `caption` | 12 / 16 px |
| `footnote` | 13 / 18 px |
| `body` | 15 / 22 px |
| `headline` | 15 px, semi-gras |
| `title3` · `title2` · `title1` · `large` | 20 · 24 · 30 · 34 px |

Rayons : `control` 12 px, `card` 20 px, `sheet` et `glass` 24 px. Ombres douces (`shadow-card`, `shadow-overlay`). Animations brèves (`fade-in`, `sheet-in`, `toast-in`), désactivées si l'utilisateur a demandé `prefers-reduced-motion`.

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
| Paramètres (menu du profil) | Vue d'ensemble, Profil (photo, téléphone, email), Profil professionnel (ingénieur), Apparence, Notifications (selon le rôle), Sécurité (mot de passe, MFA, historique), Sessions actives, Données et confidentialité. Navigation verticale à gauche ; sur mobile, la liste des sections puis chaque section en plein écran |
| Administration | Tableau de bord, Utilisateurs (colonnes Nom, E-mail, Rôle, Statut, Actions ; « Inviter un ingénieur »), Fiche utilisateur, Invitations, Rôles, Permissions, Journal d'audit, Politique de sécurité |

## Accueil public

- **Navigation :** capsule de navigation en verre, centrée, avec une pastille active qui glisse (240 ms).
- **Héros :** asymétrique, texte à gauche et photo à droite, séparés par une courbe. Une carte de suivi en verre se pose sur la photo. Ses valeurs sont **un exemple**, signalé comme tel à l'écran.
- **Fonctionnalités :** trois colonnes à séparateurs fins.
- **Photo :** « Maison à la campagne de Madagascar 08 », Wikimedia Commons, domaine public (CC0). Le pied de page la crédite.
- **Composants :** la page réutilise le logo, les routes (`/simulation`, `/connexion`, `/inscription`) et les jetons.

Les mouvements (apparition de la carte, glissement de la pastille, flou au défilement) sont neutralisés si l'utilisateur a demandé `prefers-reduced-motion`.

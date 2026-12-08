# Design system

L'interface suit les principes des **Apple Human Interface Guidelines** : clarté, hiérarchie par la typographie et l'espacement, retenue dans la couleur, profondeur légère, et retours immédiats à chaque action.

Depuis décembre 2026, l'identité visuelle s'inspire du **« Liquid Glass » de macOS Tahoe**. Les couleurs de marque restent en aplats. La profondeur vient de la photographie, de la transparence et du flou des surfaces flottantes : capsule de navigation, barre supérieure, menus, carte de suivi. Les contenus (formulaires, tableaux, réglages) restent opaques pour rester lisibles.

> Le skill « Apple Design » de Claude Code n'était pas installé sur le poste de développement. Les principes des HIG publiques ont été appliqués directement ; aucun skill n'a été utilisé pour cela.

**Aucune police propriétaire n'est distribuée.** L'application utilise trois polices libres sous licence SIL OFL 1.1 :

- **Inter** pour l'interface ;
- **Bricolage Grotesque** pour les titres de section (`font-display`) ;
- **Orbitron** pour les titres de page (`h1`), les chiffres clés et les intitulés du pied de page (`font-tech`). Elle est trop large pour du texte courant.

Elles viennent des paquets `@fontsource-variable/*` et sont incluses dans le build, puis servies par l'application elle-même : aucun CDN, ce qui respecte la CSP `font-src 'self'`. Le navigateur ne télécharge que les sous-ensembles Unicode nécessaires. Le repli est `system-ui`.

## Jetons (`frontend/src/styles/index.css`)

Les couleurs sont des variables CSS `--c-*` exposées à Tailwind 4 (`@theme`). Le thème sombre a ses **propres valeurs**, choisies pour le contraste ; ce n'est pas une inversion automatique. Il suit `prefers-color-scheme` et peut être forcé par `data-theme`.

| Jeton | Clair | Sombre | Usage |
|---|---|---|---|
| `background` | `#fafafa` | `#000000` | Fond de page groupé |
| `surface` | `#ffffff` | `#1c1c1e` | Cartes, dialogues, panneaux du menu |
| `label` | `#18181b` | `#f5f5f7` | Texte principal |
| `label-2` | `#525252` | `#c7c7cc` | Texte secondaire |
| `label-3` | `#6b6b6b` | `#a1a1a6` | Légendes, métadonnées |
| `accent` (vert pétrole) | `#0a7c6e` | `#3cc4ae` | Boutons, icônes, progression, liens, focus |
| `on-accent` | `#ffffff` | `#04201c` | Texte sur `accent` |
| `amber` / `orange` | `#f59e0b` / `#ff6b35` | idem | Accents décoratifs ponctuels ; jamais seuls pour porter une information |
| `success` / `warning` / `danger` | `#14713a` / `#9a4408` / `#b71c1c` | `#4ade80` / `#fbbf24` / `#ff6b6b` | États, toujours accompagnés d'une icône ou d'un libellé |

**Contrastes calculés (WCAG 2.2, texte normal, minimum 4,5:1)** :

- thème clair, sur `surface` : `label` 17,9, `label-2` 7,8, `label-3` 5,3, `accent` 5,1, `danger` 6,6, `success` 6,1, `warning` 6,6 ;
- thème clair, sur `background` : `label-3` 5,1, `accent` 4,9, `danger` 6,3, `success` 5,8, `warning` 6,3 ;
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

Rayons : `control` 12 px, `card` 20 px, `sheet` et `glass` 24 px. Ombres douces (`shadow-card`, `shadow-overlay`). Les mouvements de page (entrée, accueil, blocs révélés au défilement, pastille et menus) utilisent GSAP par `lib/motion.ts` ; fenêtres, listes et messages gardent des animations CSS brèves (`fade-in`, `sheet-in`, `toast-in`). Toutes sont désactivées si l'utilisateur a demandé `prefers-reduced-motion`.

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
| `TabNav`, `Breadcrumb` | Des liens : chaque vue a son adresse ; onglets défilants sur mobile |
| `Toolbar`, `Segmented` | Recherche, filtres, tri et affichage d'une liste ; filtres gardés dans l'adresse |
| `MetricCard`, `FactList`, `Timeline` | Chiffre clé, liste libellé / valeur, historique daté |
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

Mon espace, simulations, demandes, devis et projets utilisent jusqu'à 1440 px, avec 40 px de marge (16 px sur mobile) ; les formulaires et les réglages gardent une largeur de lecture. Ces pages sont aussi testées à 320 et 1024 px, avec les règles d'axe-core à 390 et 1440 px (`e2e/client-space.spec.ts`).

Points de contrôle testés par Playwright : **390 px** (téléphone), **768 px** (tablette), **1440 px** et **1920 px** (ordinateurs). Aucun défilement horizontal n'est toléré.

- Le menu est la même capsule de verre flottante partout : pages publiques, connexion, espaces et administration (`GlassHeader`, `PublicHeader`, `TopNav`). Une pastille glisse sous la page active. À partir de 1024 px, les rubriques à plusieurs écrans (Comptes, Catalogue, Sécurité) ouvrent un petit panneau de verre, au survol, au clic ou au clavier (Échap le referme).
- Jusqu'à 1023 px, la capsule garde le logo, le profil et un bouton qui ouvre un panneau de verre (`MobileMenu`).
- Les tableaux masquent leurs colonnes secondaires sur les petits écrans ; la colonne principale garde les informations essentielles.
- Les formulaires passent de deux colonnes à une seule.

## Écrans

Chaque écran a ses états de chargement, d'erreur et de liste vide.

| Espace | Écrans |
|---|---|
| Public | Accueil, Documents juridiques (version en vigueur et anciennes versions), Contact, Connexion, Vérification MFA, Code de récupération, Enrôlement MFA obligatoire, Inscription, Mot de passe oublié, Réinitialisation, Vérification de l'email, Confirmation du nouvel email, Invitation, Session expirée, Compte suspendu, Accès refusé, Page introuvable |
| Client / Ingénieur | Mon espace, simulations, demandes, devis, projets : voir [modules-metier.md](modules-metier.md#écrans) |
| Paramètres (menu du profil) | Vue d'ensemble, Profil (photo, téléphone, email), Profil professionnel (ingénieur), Apparence, Notifications (selon le rôle), Sécurité (mot de passe, MFA, historique), Sessions actives, Données et confidentialité, Informations légales. Navigation verticale à gauche ; sur mobile, la liste des sections puis chaque section en plein écran |
| Administration | Tableau de bord, Utilisateurs (colonnes Nom, E-mail, Rôle, Statut, Actions ; « Inviter un ingénieur »), Fiche utilisateur, Invitations, Rôles, Permissions, Journal d'audit, Politique de sécurité, Documents juridiques |

## Accueil public

Code : `frontend/src/features/landing/` (`components`, `data`, `hooks`).

- **Ordre :** héros, présentation, parcours en huit étapes, simulation, intelligence artificielle, démonstration (planning, vue d’ensemble, matériaux), suivi, espaces, questions, appel final. Chaque sujet n'est traité qu'une fois.
- **Données :** tout vient d'un projet fictif (`data/demo.ts`), signalé comme exemple à l'écran. La démonstration reste dans le navigateur et n'écrit rien sur le serveur. Les vues du planning sont celles de l'application, en lecture seule.
- **Simulation :** le formulaire court ouvre `/simulation` avec les valeurs saisies dans l'adresse ; l'estimation est faite par l'API, jamais par l'accueil.
- **Intelligence artificielle :** chaque carte indique l'état réel (« Disponible », « Calcul par référentiel », « En préparation »). À mettre à jour quand un modèle entre en service.
- **Polices :** Bricolage Grotesque pour les titres, Inter pour le texte.
- **Mouvements :** classes `a-rise`, `a-grow`, `a-draw` et `a-fade`, jouées une fois quand leur bloc `.play` devient visible. Avec `prefers-reduced-motion`, l'état final s'affiche directement.
- **Chargement :** les autres pages (`routes/pages.ts`) et les démonstrations du planning sont chargées à la demande.
- **Maisons :** dessinées en SVG à partir de volumes (`data/house.ts`, `components/House.tsx`), un modèle contemporain par partie : `villa` (héros), `patio`, `cube`, `pilotis` et `longere` (présentation), `terrasses` (parcours), `brique` (suivi), `etages` (appel final). Celle de la simulation suit les niveaux, la surface, la structure et la toiture choisis.
- **Photo :** « Panorama modernes Wohnhaus Kilver » (recadrée), TUBS, Wikimedia Commons, domaine public. Le pied de page la crédite.

## Logo et pied de page

- **Logo :** monochrome et sans fond, il suit la couleur du texte. Les menus n'affichent que le casque (`<Brand compact />`) ; le logo avec texte sert sur les écrans de connexion, les conditions et le pied de page.
- **Pied de page :** `Footer` (liens complets) sur les pages publiques ; `SlimFooter` (copyright et liens légaux) dans l'application et sur les écrans de connexion.

## Règles d'usage reprises du skill « ui-ux-pro-max »

Le skill [ui-ux-pro-max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) (MIT) a servi de liste de contrôle. Sa palette et ses polices n'ont pas été reprises : l'identité IOLTY est déjà fixée.

- Sous 768 px, boutons et champs d'au moins 44 px de haut (`Button`, `Dropdown`, en-tête, pied de page). Les liens dans le texte et les liens des tableaux gardent la hauteur de leur ligne.
- Texte sur fond teinté : `accent-hover` sur `accent-soft` (et non `accent`, sous 4,5:1) ; `on-danger` sur `danger`.
- Contour des champs : `control`, au moins 3:1 avec le fond.
- Badges et montants jamais coupés sur deux lignes. Sur mobile, les tableaux de devis et de matériaux regroupent les détails sous le nom pour garder le montant visible.
- Référence (`DEM-00001`) au-dessus du titre de page (`eyebrow` de `PageHeader`), jamais dans le titre. Pas de code de règle de gestion (RG…) à l'écran.
- Champs en 16 px sous 768 px, pour éviter le zoom automatique d'iOS.
- Photo d'accueil en WebP ; polices en `font-display: swap`.
- Curseur main sur les boutons actifs ; défilement doux, désactivé avec `prefers-reduced-motion`.

# Design system

L'interface suit les principes des **Apple Human Interface Guidelines** : clarté, hiérarchie par la typographie et l'espacement, retenue dans la couleur, profondeur légère, et retours immédiats à chaque action.

Depuis décembre 2026, l'interface est volontairement plate : texte noir sur fond clair, filets, marges larges, une seule action principale par écran. Pas de capsule flottante, de carte ombrée, de pastille d'état, de numéro décoratif, d'icône d'ornement, de dégradé ni de slogan. Seuls les menus déroulants et les fenêtres portent une ombre.

> Le skill « Apple Design » de Claude Code n'était pas installé sur le poste de développement. Les principes des HIG publiques ont été appliqués directement ; aucun skill n'a été utilisé pour cela.

**Une seule police : Inter**, libre (SIL OFL 1.1). Elle vient de `@fontsource-variable/inter`, est incluse dans le build et servie par l'application : aucun CDN, ce qui respecte la CSP `font-src 'self'`.

## Proportions et rôle des couleurs

Environ 75 % de neutres, 15 % d'anthracite, 8 % de vert et 2 % de jaune.

- **Anthracite :** titres et actions qui créent, commencent ou ouvrent (`emphasis`).
- **Vert :** actions métier (enregistrer, valider, envoyer), liens, sélection et progression. Jamais un titre.
- **Jaune casque (`helmet`) :** casque du logo, animation de chargement, favicon, trait sous la page active, texte surligné, étape courante d'un parcours, point sélectionné d'un graphique, jalon sélectionné du planning et détails des illustrations. Jamais un bouton principal, un fond de carte, une barre de navigation, un titre, une série d'icônes ou une barre de progression. Texte posé dessus : `#111820`.

## Jetons (`frontend/src/styles/index.css`)

Les couleurs sont des variables CSS `--c-*` exposées à Tailwind 4 (`@theme`). Le thème sombre a ses **propres valeurs**, choisies pour le contraste ; ce n'est pas une inversion automatique. Il suit `prefers-color-scheme` et peut être forcé par `data-theme`.

| Jeton | Clair | Sombre | Usage |
|---|---|---|---|
| `background` | `#fafafa` | `#111213` | Fond de page et navigation |
| `surface` | `#ffffff` | `#1d1f20` | Cartes, dialogues, menus |
| `surface-2` | `#f0f1f1` | `#252729` | Illustrations, zones neutres |
| `secondary` | `#ebedec` | `#283730` | Boutons secondaires |
| `separator` | `#e4e5e6` | `#383a3b` | Bordures |
| `label` | `#191b1c` | `#f5f5f6` | Texte principal |
| `label-2`, `label-3` | `#606569` | `#b9bcbe` | Texte secondaire |
| `emphasis` | `#191b1c` | `#ffffff` | Boutons principaux |
| `accent` | `#096e61` | `#3cc4ae` | Liens, boutons discrets, progression, focus |
| `accent-hover` | `#08665b` | `#58d4bf` | Survol ; texte sur `accent-soft` |
| `on-accent` | `#ffffff` | `#111820` | Texte sur `accent` |
| `helmet` | `#ffb800` | idem | Touches de marque (voir ci-dessus) |
| `night` | `#111820` | idem | Logo, illustrations |
| `success` · `info` | `#14713a` · `#1d4ed8` | `#4ade80` · `#8ab4ff` | Terminé ou validé · en cours |
| `warning` · `danger` | `#9a4408` · `#b71c1c` | `#fbbf24` · `#ff6b6b` | En attente · en retard ou refusé |

Les états ont toujours un libellé. « Non commencé » est gris ; « Disponible » utilise le vert de la marque.

**Contrastes calculés (WCAG 2.2, texte normal, minimum 4,5:1)** :

- thème clair, sur `surface` : `label` 17,3, `label-2` 5,9, `accent` 6,2, `success` 6,1, `info` 6,7, `warning` 6,6, `danger` 6,6 ;
- thème clair, sur `background` : `label-2` 5,6, `accent` 5,9 ; `on-accent` sur `accent` 6,2 ; `accent-hover` sur `accent-soft` 5,9 ;
- thème sombre, sur `surface` : `label` 15,2, `label-2` 8,7, `accent` 7,6, `success` 9,5, `info` 7,9, `warning` 9,9, `danger` 6,0 ;
- thème sombre, sur `background` : `label-2` 9,8, `accent` 8,7 ; `on-accent` sur `accent` 8,3 ; `accent-hover` sur `accent-soft` 7,6 ;
- `night` sur `helmet` : 10,3.

### Verre (Liquid Glass)

Le verre est défini par des variables CSS et appliqué avec les classes `.glass` et `.glass-strong` :

| Variable | Valeur | Rôle |
|---|---|---|
| `--glass-bg` | `surface` à 75 % | Capsule de navigation |
| `--glass-bg-strong` | `surface` à 94 % | Menus et cartes posées sur une image |
| `--glass-filter` | `blur(22px) saturate(160%)` | Flou d'arrière-plan |
| `--glass-border` | `1px solid` `separator` | Bordure |
| `--glass-bg-fallback` | `surface` | Fond opaque sans `backdrop-filter`, ou avec `prefers-reduced-transparency` |

### Apparence

L'utilisateur choisit Clair, Sombre ou Système dans **Paramètres → Apparence**. Ce choix est une simple préférence d'affichage, enregistrée dans le `localStorage` sous la clé `iolty.apparence`. Aucune donnée d'authentification n'y est stockée. « Système » retire `data-theme` et laisse la main à `prefers-color-scheme`.

| Typographie | Taille / graisse |
|---|---|
| Titre d'accueil | 48 px / 700 |
| Titre de page (`title1`) | 32 px / 700 |
| Chiffre clé (`stat`) | 28 px / 700 |
| Section (`title3`) | 22 px / 600 |
| Titre de carte (`headline`) | 16 px / 600 |
| Bouton · navigation | 14 px / 600 · 14 px / 500 |
| Texte (`body`) | 15 px / 400 |
| Secondaire (`footnote`) · légende (`caption`) | 13 px · 12 px |

Rayons : 8 px partout, 12 px pour les fenêtres. Pas d'ombre sur les cartes ; `shadow-raised` et `shadow-overlay` pour ce qui passe au-dessus de la page. Les onglets sont soulignés et les états (`Badge`) sont du texte coloré, sans fond. Les mouvements de page (entrée, accueil, blocs révélés au défilement, pastille et menus) utilisent GSAP par `lib/motion.ts` ; fenêtres, listes et messages gardent des animations CSS brèves (`fade-in`, `sheet-in`, `toast-in`). Toutes sont désactivées si l'utilisateur a demandé `prefers-reduced-motion`.

## Composants (`frontend/src/components/ui`)

Pages du projet : `SettingsSection flat` (titre, filet, contenu) et `Figures` (chiffres clés) remplacent les cartes. Le second niveau d'onglets est du texte seul (`TabNav quiet`). Une valeur inconnue ou un compteur à zéro ne s'affiche pas.

| Composant | Points clés |
|---|---|
| `Button` | Action principale en anthracite (`primary` et `emphasis` ont la même apparence), `secondary` (gris), `plain` (discret, texte vert), `destructive`, `destructive-plain` ; état `loading` (spinner et `aria-busy`) ; hauteurs 32 px (tableaux et barres d'outils), 40 px (partout ailleurs) et 48 px (accueil, simulation et connexion). `choiceClass` : choix en forme de bouton (niveaux, mois) |
| `Field`, `Input`, `Textarea`, `Select` | Même hauteur que les boutons : 40 px, 44 px sous 768 px ; coins de 8 px ; libellé associé, aide et erreur liées par `aria-describedby` ; `aria-invalid` ; astérisque « obligatoire » exclu du nom accessible |
| `SelectControl`, `SearchInput` | Liste et recherche sans libellé visible ; à utiliser à la place d'un `<select>` ou d'un `<input type="search">` nu |
| `PasswordInput` | Bouton afficher/masquer ; jauge de robustesse annoncée ; règles non respectées listées |
| `OTPInput` | Six chiffres, `autocomplete="one-time-code"`, collage d'un code avec espaces, validation automatique quand le code est complet |
| `Checkbox`, `Switch` | Rôles natifs (`checkbox`, `switch`) ; cases et boutons radio de 20 px partout |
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

### Planning

Gantt : barres vertes, étapes grises, chemin critique en anthracite, échéance dépassée en rouge, jalon sélectionné en jaune cerclé. Dans le PERT, le chemin critique a un contour épais. Le chemin critique n'est ni rouge ni jaune, pour ne pas se confondre avec un retard ou une sélection.

### Illustrations

Les vignettes `public/maisons/*.webp` ont un fond clair opaque. La classe `house-thumb` le détoure en thème sombre par un filtre SVG déclaré dans `index.html`.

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

- Le menu est la même barre partout, sur toute la largeur, haute de 56 px, avec un filet dessous : pages publiques, connexion, espaces et administration (`GlassHeader`, `PublicHeader`, `TopNav`). Un trait jaune marque la page active. À partir de 1024 px, les rubriques à plusieurs écrans (Comptes, Catalogue, Sécurité) ouvrent un petit panneau, au survol, au clic ou au clavier (Échap le referme).
- Jusqu'à 1023 px, la barre garde le logo, le profil et un bouton qui ouvre un panneau (`MobileMenu`).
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

## Interactions

Un mouvement répond à un geste ou montre un lien. Il ne décore jamais.

- **Confirmation :** la coche du message de réussite bat une fois (`animate-confirm`).
- **Même élément :** filtres et options s'ouvrent sur place (`.expand`), un menu grandit depuis son bouton.
- **Icônes :** deux états d'un même bouton se fondent avec un léger flou (`SwapIcon`).
- **Butée :** le zoom de la maison 3D dépasse un peu sa limite, puis y revient.
- **Masque :** `.unmask` découvre un prix ou un nom que l'on vient de demander. Jamais un titre au défilement.
- **Attention :** dans le Gantt, survoler une tâche, ou l'atteindre au clavier, efface celles qui ne lui sont pas liées.
- **Fréquence :** menus et changements de page, vus sans cesse, n'ont pas d'animation d'entrée.
- **Fitts :** les petits boutons (`sm`) gardent une zone cliquable de 40 px, 44 px sur mobile.
- **Hick :** trois filtres de planning visibles, les autres sous « Plus de filtres ». Un filtre actif n'est jamais caché.
- **Doherty :** depuis l'accueil, le code de l'application se charge dès que l'on vise un lien, avant le clic.

## Accueil public

Code : `frontend/src/features/landing/` (`components`, `data`, `hooks`).

- **Ordre :** question d'ouverture, cinq maisons, simulation courte, parcours en huit étapes, planning de démonstration, suivi, origine des chiffres, rôles, questions. Chaque sujet n'est traité qu'une fois. Titre à gauche, contenu à droite pour les sections de texte.
- **Données :** tout vient d'un projet fictif (`data/demo.ts`), signalé comme exemple à l'écran. La démonstration reste dans le navigateur et n'écrit rien sur le serveur. Les vues du planning sont celles de l'application, en lecture seule.
- **Simulation :** le formulaire court ouvre `/simulation` avec les valeurs saisies dans l'adresse ; l'estimation est faite par l'API, jamais par l'accueil.
- **Intelligence artificielle :** la section « D'où viennent les chiffres » liste ce que l'application calcule, dit que les données d'entraînement sont synthétiques et garde la mention obligatoire. À mettre à jour quand un modèle entre en service ou en sort.
- **Mouvements :** classes `a-rise`, `a-grow`, `a-draw` et `a-fade`, jouées une fois quand leur bloc `.play` devient visible. Avec `prefers-reduced-motion`, l'état final s'affiche directement.
- **Chargement :** les autres pages (`routes/pages.ts`) et les démonstrations du planning sont chargées à la demande.
- **Maisons :** les cinq modèles 3D de `features/architecture`, les mêmes qu'à la simulation. Le suivi utilise le dessin SVG (`components/House.tsx`), dont les parties apparaissent selon l'avancement.

## Logo et pied de page

- **Logo :** casque jaune, lettres nuit en clair et blanches en sombre (`public/brand/`). Les menus de l'application n'affichent que le symbole (`<Brand compact />`, 20 px), le menu public le logo réduit (`<Brand small />`, 64 × 20 px) ; la zone cliquable reste de 44 px. En taille normale, le logo avec texte sert sur les écrans de connexion, les conditions et le pied de page.
- **Pied de page :** `Footer` (liens complets) sur les pages publiques ; `SlimFooter` (copyright et liens légaux) dans l'application et sur les écrans de connexion.

## Règles d'usage reprises du skill « ui-ux-pro-max »

Le skill [ui-ux-pro-max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) (MIT) a servi de liste de contrôle. Sa palette et ses polices n'ont pas été reprises : l'identité IOLTY est déjà fixée.

- Sous 768 px, boutons et champs d'au moins 44 px de haut (`Button`, `Dropdown`, en-tête, pied de page). Les liens dans le texte et les liens des tableaux gardent la hauteur de leur ligne.
- Texte sur fond teinté : `accent-hover` sur `accent-soft` (et non `accent`, sous 4,5:1) ; `on-danger` sur `danger`.
- Contour des champs : `control`, au moins 3:1 avec le fond.
- Badges et montants jamais coupés sur deux lignes. Sur mobile, les tableaux de devis et de matériaux regroupent les détails sous le nom pour garder le montant visible.
- Référence (`DEM-00001`) au-dessus du titre de page (`eyebrow` de `PageHeader`), jamais dans le titre. Pas de code de règle de gestion (RG…) à l'écran.
- Champs en 16 px sous 768 px, pour éviter le zoom automatique d'iOS.
- Vignettes des maisons en WebP ; polices en `font-display: swap`.
- Curseur main sur les boutons actifs ; défilement doux, désactivé avec `prefers-reduced-motion`.

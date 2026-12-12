# IOLTY · Catalogue et simulation

[Comparer les interfaces aux cinq largeurs et parcourir les quinze perspectives](comparaison.html)

| Avant à 1440 px | Après à 1440 px |
| --- | --- |
| ![Formulaire avec dessin](avant1440.png) | ![Atelier avec visualisation](apres1440.png) |

## Identité visuelle

| Page | Ordinateur | Mobile |
| --- | --- | --- |
| Accueil | [1440 px](accueil1440.png) | [375 px](accueil375.png) |
| Client | [1440 px](CLIENT1440.png) | [375 px](CLIENT375.png) |
| Ingénieur | [1440 px](ENGINEER1440.png) | [375 px](ENGINEER375.png) |
| Administration | [1440 px](ADMIN1440.png) | [375 px](ADMIN375.png) |

Les captures des trois espaces utilisent des profils et des chiffres de démonstration dans Chromium. La vérification porte sur la présentation des écrans. Les données des captures ne constituent aucune prévision.

Le dessin original de la maison à galerie se construit en six temps. La préférence de mouvement réduit affiche directement la scène complète. Le papier minéral, l’encre végétale, la terre cuite et les titres en italique distinguent les pages éditoriales. Le catalogue et le configurateur partagent les empreintes des ailes habitables calculées par le générateur.

La photo du chantier est prioritaire. Sans photo, la couleur apparaît du bas vers le haut dans le dessin isométrique selon le pourcentage fourni par le serveur. Ce repère graphique représente la progression globale, indépendamment de la phase réelle des travaux.

## Parcours utilisateur

[Voir le catalogue](catalogue.png) · [Aperçu mobile](apres375.png)

Depuis l’accueil, « Voir les maisons » ouvre la sélection. Les six premières maisons sont visibles immédiatement. Le tri et les filtres portent sur les quinze modèles. On peut effacer tous les critères ou retirer seulement le budget. Une erreur de chiffrage apparaît sur la maison concernée.

Dans la simulation, la barre d’action reste accessible pendant la saisie. La validation ouvre le panneau contenant le premier champ incorrect et y place le focus. Après le calcul, le résultat et le comparatif sont accessibles directement. Les panneaux se replient sur mobile.

## Audit initial

La revue statique a porté sur les dossiers de fonctionnalités, les routes, les composants partagés, la feuille de styles et les contrats de simulation. Le contrôle visuel initial a porté sur la simulation publique. Les quinze domaines fonctionnels partagent React, Vite, Tailwind, React Router, TanStack Query, React Hook Form et Zod. Les droits restent gérés dans les routes et la session. La navigation supérieure, les champs associés aux libellés, les tableaux, les états de chargement, les dialogues, les notifications et le comparateur client étaient déjà disponibles.

Les composants HouseIllustration et LiveHouse assemblent des SVG par étage, façade, ouverture, terrain et toiture. Ils restent utiles dans les demandes et les projets, où les données ne décrivent aucune architecture précise. L’accueil comportait une autre illustration, des animations GSAP et une simulation courte. Aucun moteur WebGL, fichier de scène ou catalogue de plans paramétriques prêt à l’emploi n’a été identifié. Le premier formulaire n’offrait ni caméra ni export. La page publique plafonnait à 64 rem et son dessin occupait une colonne de 22 rem. Le plan de fond, les titres Orbitron, les reflets et les contours concurrençaient les informations du formulaire. Les cinq captures de référence ne montraient pas de débordement horizontal.

La simulation v2 utilise les caractéristiques et des détails de référence modifiables. L’enregistrement client conserve les caractéristiques et le nom. Les changements de saisie pouvaient laisser un ancien résultat visible. Le parcours public v2 signale une indisponibilité quand le service manque. Le comparateur des simulations enregistrées possède son propre mécanisme métier. Aucun calcul de substitution n’a été ajouté.

Le plan retenu a été de conserver les contrats et les composants accessibles, d’alléger les styles communs, de créer des plans normalisés en mètres, de séparer le rendu interactif des vignettes, puis de contrôler la cohérence de la saisie et des réponses.

## Système visuel et espaces

Les variables CSS et leurs correspondances Tailwind se trouvent dans `frontend/src/styles/index.css`. Les variantes sombres et la réduction des animations sont conservées.

| Usage | Valeur claire |
| --- | --- |
| Action et focus | #0A7C6E |
| Secondaire et ponctuation | #F59E0B et #FF6B35 |
| Fond et surface | #FAFAFA et #FFFFFF |
| Texte et annotations | #171717 et #737373 |
| Texte secondaire courant | #525252 pour conserver le contraste |
| Séparateurs | #E5E7EB |

Les titres utilisent Bricolage Grotesque, le corps utilise Inter. Les champs conservent leurs messages et leurs associations ARIA. Les menus ont une surface opaque. Le verre reste sur la navigation. Les tableaux utilisent des chiffres tabulaires. Les cartes, fenêtres et notifications partagent des rayons et ombres plus discrets.

Le public dispose du catalogue sur `/#modeles` et du configurateur sur `/simulation`. Le client peut ouvrir le catalogue depuis son premier tableau de bord et conserver les parcours de sauvegarde et de demande. Les accès ingénieur, le Gantt et les statistiques administrateur ont reçu des ajustements ciblés. Les autres écrans, notamment l’authentification, les devis et les référentiels, bénéficient des composants communs. Ces écrans n’ont pas tous fait l’objet d’une refonte individuelle.

## Architecture et données

| Modèle | Composition |
| --- | --- |
| Sava | Deux corps décalés, dalle et écran vertical |
| Ravina | Pavillon tropical en retrait, ailes latérales et véranda |
| Imerina | Volume haut en brique avec galerie et toit à forte pente |
| Vato | Corps principal à étage, aile basse et garage |
| Ala | Deux pignons asymétriques en bois |
| Mizu | Corps central avancé, ailes basses et protections solaires |
| Oliva | Étage latéral, patio et tuiles |
| Horizon | Pavillon allongé à dalle et retour arrière |
| Tendry | Deux toitures monopentes et porche |
| Akany | Volume compact de plain-pied à deux pans |
| Fihavanana | Plan en T et terrasse avant |
| Rivotra | Deux ailes décalées à pentes inégales et brise-soleil |
| Nosy | Trois volumes, hauteurs alternées et véranda |
| Forge | Trois travées en dents de scie |
| Tokotany | Retour en L autour d’un espace de jardin |

Chaque aile possède un centre, deux dimensions relatives, une limite de niveaux et une pente. Le calcul normalise la somme des surfaces de plancher selon la surface demandée. Les ouvertures, la hauteur, les marches, les terrasses et la toiture sont ensuite reconstruites. Les chambres et salles d’eau influencent la répartition des baies. La surface reste une convention de modélisation, sans déduction des murs ou des circulations.

La sélection d’un modèle préremplit les caractéristiques et le nombre de chambres. Le catalogue demande un chiffrage v2 pour Analamanga, en finition standard, à la demande. Le filtre de budget s’applique aux résultats reçus pendant la visite. Le détail du résultat reprend les données du serveur. Toute modification des données chiffrées invalide la réponse précédente. Trois estimations peuvent être comparées en mémoire. Les options de terrain, de proportions, de soleil, de garage, de terrasse et de balcon sont visuelles. L’orientation change l’incidence de la lumière. Les précisions de matériaux v2 peuvent primer sur les catégories affichées.

## Rendu et limites

WebGL 2 natif a été retenu après indisponibilité du registre npm lors de la tentative d’installation de Three.js. Aucune nouvelle dépendance ni aucun service supplémentaire. Le module de rendu différé pèse 4,74 ko gzip dans le build Vite local. Les quinze WebP totalisent 696 630 octets. Un tampon regroupe les triangles. Une passe calcule les ombres à chaque changement de géométrie ou d’éclairage. Une passe affiche la vue. Les déplacements utilisent requestAnimationFrame et le rendu s’arrête au repos. La résolution est plafonnée selon la largeur. Le démontage libère les ressources et les écouteurs.

Ce sont des maquettes extérieures conceptuelles. Le shader utilise des motifs procéduraux, une réponse spéculaire, des ombres filtrées et du vitrage simulé. Le rendu ne fournit pas de PBR complet, de cartes normales ou d’occlusion précalculées, ni d’intérieur navigable. Les murs sont des volumes pleins et les menuiseries sont rapportées. Des jonctions de toit, des ouvertures ou des accessoires peuvent se chevaucher pour certaines proportions. Le terrain dessiné conserve une marge minimale. Les dimensions extrêmes, le drainage, la ventilation, la structure et la faisabilité exigent une étude technique. Le schéma SVG de secours simplifie l’architecture. Aucun budget cible ne redimensionne automatiquement une maison.

## Reproduction

Depuis `frontend`, démarrer `npm run dev -- --port 5197`, puis exécuter `node scripts/check-architecture.cjs apres`. Le script utilise les fixtures du projet et écrit ses captures dans /tmp. La commande `node scripts/architecture-thumbnails.cjs` régénère les quinze WebP avec le même moteur. Le navigateur Chromium de Playwright est requis. Les captures initiales ont été prises avant modification avec le catalogue IA indisponible. Les captures finales utilisent le catalogue de test. Aucun montant de test ne figure dans les vignettes ou les données livrées au navigateur de production.

## Vérifications

- Vitest a validé 361 tests dans 38 fichiers, dont les tests des rôles, des formulaires et les 16 nouveaux contrôles géométriques. Les tests vérifient la somme des surfaces et la validité numérique des triangles pour chaque plan et plusieurs nombres de niveaux.
- ESLint, TypeScript, Vite et le build Docker du frontend ont réussi. Les fichiers Compose de développement et de production passent la validation de syntaxe. Des valeurs temporaires ont été fournies pour la validation de production. Aucun déploiement n’a été effectué.
- Chromium avec SwiftShader a validé 375, 768, 1024, 1440 et 1920 px sur l’accueil et la simulation, sans débordement horizontal. Le script contrôle la présence des libellés, ouvre le panneau mobile au clavier, active la réduction des animations et vérifie le passage du catalogue au formulaire. Il contrôle également l’angle de vue, le mode nuit, la vue technique, le plein écran, le zoom, le retour en 2D, l’export PNG, le comparatif, l’invalidation du résultat et le filtre de prix.
- Le test a transmis 175 m² et quatre chambres pour Imerina à l’API simulée. Aucun message de type erreur n’a été relevé sur ce parcours. WebGL a renvoyé zéro erreur et aucun appel de dessin en 450 ms au repos. La génération hors ligne des vignettes déclenche des avertissements de lecture GPU lors de l’encodage. Le test ne mesure pas les performances d’un téléphone physique.
- Les tests de rôles utilisent les suites automatisées existantes. Le parcours Playwright complet avec courriel et sessions réelles, l’audit WCAG exhaustif, les navigateurs Safari et Firefox et le déploiement Coolify restent à vérifier.
- Les 450 tests backend ont chacun réussi au moins une fois en plusieurs lots. La base locale sur le port 5434 était indisponible. Sur PostgreSQL temporaire, la première suite isolée s’est interrompue après 341 tests terminés, dont deux échecs. Les 14 tests de base passent avec le socket fourni via PGHOST et les sept tests de visites passent en UTC. Parmi les 109 tests restants, les 86 tests hors workflow ont réussi. Le test RG15 supposait que le démarrage du projet était toujours ouvré. Son attente tient désormais compte du calendrier métier. Les 23 tests du workflow ont ensuite réussi. La couverture consolidée de la commande make test-back reste non vérifiée.

## Animations

La maison à galerie démarre dès que 20 % de la figure entre dans la fenêtre. Le plan de fond se trace une fois en environ 1,2 seconde. Le Gantt de démonstration attend son entrée à l’écran. La restauration de position du routeur est immédiate pour éviter de parcourir visuellement toutes les sections. Le changement de caméra interpole l’orientation, le cadrage et la projection sur 280 ms en mode normal.

Depuis le dossier frontend, avec Vite sur le port 5197, exécuter `node scripts/check-motion.cjs`. Le test Chromium contrôle le changement de préférence système en cours de séquence, le parcours par étapes, le diagramme de Gantt, la FAQ et le déclenchement sur un écran court. Dans la simulation, il vérifie le tracé final du fond, la transition orthographique et l’arrêt des mises à jour de la caméra au repos. Il utilise une API simulée et WebGL logiciel.

## Inventaire des fichiers

### Fichiers modifiés

- `backend/tests/test_workflow.py`
- `frontend/src/components/house-illustration/HouseIllustration.tsx`
- `frontend/src/components/house-illustration/house-illustration.test.tsx`
- `frontend/src/components/layout/AppShell.tsx`
- `frontend/src/components/layout/GlassHeader.tsx`
- `frontend/src/components/layout/GridBackground.tsx`
- `frontend/src/components/layout/PublicHeader.tsx`
- `frontend/src/components/ui/Dialog.tsx`
- `frontend/src/components/ui/Dropdown.tsx`
- `frontend/src/components/ui/Field.tsx`
- `frontend/src/components/ui/MetricCard.tsx`
- `frontend/src/components/ui/Settings.tsx`
- `frontend/src/components/ui/States.tsx`
- `frontend/src/components/ui/Toast.tsx`
- `frontend/src/components/ui/card.ts`
- `frontend/src/features/admin/BarChart.tsx`
- `frontend/src/features/admin/DashboardPage.tsx`
- `frontend/src/features/dashboard/ClientDashboard.tsx`
- `frontend/src/features/dashboard/SpacePage.tsx`
- `frontend/src/features/dashboard/dashboard.test.tsx`
- `frontend/src/features/landing/LandingPage.tsx`
- `frontend/src/features/landing/components/DemoViews.tsx`
- `frontend/src/features/landing/components/HeroSection.tsx`
- `frontend/src/features/landing/hooks/useInView.ts`
- `frontend/src/features/planning/GanttView.tsx`
- `frontend/src/features/projects/ProjectCover.tsx`
- `frontend/src/features/simulation/SimulationLayout.tsx`
- `frontend/src/features/simulation/SimulationPage.tsx`
- `frontend/src/lib/motion.ts`
- `frontend/src/main.tsx`
- `frontend/src/styles/index.css`
- `frontend/src/test/setup.ts`

### Fichiers créés

- `docs/architecture/ADMIN1440.png`
- `docs/architecture/ADMIN375.png`
- `docs/architecture/CLIENT1440.png`
- `docs/architecture/CLIENT375.png`
- `docs/architecture/ENGINEER1440.png`
- `docs/architecture/ENGINEER375.png`
- `docs/architecture/README.md`
- `docs/architecture/accueil1440.png`
- `docs/architecture/accueil375.png`
- `docs/architecture/apres1024.png`
- `docs/architecture/apres1440.png`
- `docs/architecture/apres1920.png`
- `docs/architecture/apres375.png`
- `docs/architecture/apres768.png`
- `docs/architecture/avant1024.png`
- `docs/architecture/avant1440.png`
- `docs/architecture/avant1920.png`
- `docs/architecture/avant375.png`
- `docs/architecture/avant768.png`
- `docs/architecture/catalogue.png`
- `docs/architecture/comparaison.html`
- `frontend/public/maisons/0.webp`
- `frontend/public/maisons/1.webp`
- `frontend/public/maisons/10.webp`
- `frontend/public/maisons/11.webp`
- `frontend/public/maisons/12.webp`
- `frontend/public/maisons/13.webp`
- `frontend/public/maisons/14.webp`
- `frontend/public/maisons/2.webp`
- `frontend/public/maisons/3.webp`
- `frontend/public/maisons/4.webp`
- `frontend/public/maisons/5.webp`
- `frontend/public/maisons/6.webp`
- `frontend/public/maisons/7.webp`
- `frontend/public/maisons/8.webp`
- `frontend/public/maisons/9.webp`
- `frontend/scripts/architecture-thumbnails.cjs`
- `frontend/scripts/check-architecture.cjs`
- `frontend/scripts/check-motion.cjs`
- `frontend/src/components/house-illustration/Highlands.tsx`
- `frontend/src/features/architecture/Catalogue.tsx`
- `frontend/src/features/architecture/Compare.tsx`
- `frontend/src/features/architecture/Footprint.tsx`
- `frontend/src/features/architecture/Studio.tsx`
- `frontend/src/features/architecture/Viewer.tsx`
- `frontend/src/features/architecture/geometry.ts`
- `frontend/src/features/architecture/models.test.ts`
- `frontend/src/features/architecture/models.ts`
- `frontend/src/features/architecture/renderer.ts`

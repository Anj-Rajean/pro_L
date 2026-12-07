# Interface

## Audit

35 pages, 8 combinaisons chacune (320, 390, 768, 1280, 1440 et 1920 px ; sombre à 390 et 1440 px) : **280 rendus, 0 violation axe, 0 débordement** après correction. Les réponses de l'API sont simulées dans cet audit visuel ; les parcours réels sont couverts par Playwright. Détail : `reports/audit-visuel.txt`.

Des liens et boutons restent sous 44 px de haut sur mobile (liens dans un texte, tri des tableaux, interrupteurs). Ils sont listés dans le rapport et n'ont pas été changés.

## Menu commun

La capsule de verre de l'accueil sert maintenant partout : pages publiques, connexion, espaces client et ingénieur, administration. Une pastille glisse sous la page active, les rubriques ouvrent un panneau de verre, et le mobile a un menu du même style.

## Animations GSAP

Entrée des pages, accueil, blocs révélés au défilement, pastille et menus. Elles sont désactivées si le système demande moins d'animations. Les fenêtres, listes déroulantes et messages gardent leurs petites animations CSS.

GSAP 3.15 est sous licence « Standard no charge », gratuite mais pas libre : à citer dans le mémoire si la licence des dépendances y figure.

## Défauts de ma refonte, trouvés et corrigés

- La pastille ne s'affichait pas au premier rendu (test ajouté).
- La page d'erreur aurait planté avec le nouveau menu, car elle s'affiche hors de la session.

## Captures

`screenshots/before` (375 et 1440 px) et `screenshots/after` (390 et 1440 px, plus menus ouverts et Gantt). Les largeurs mobiles diffèrent de 15 px : les captures « avant » datent d'avant l'alignement sur les largeurs de la mission. Les données visibles sont fictives.

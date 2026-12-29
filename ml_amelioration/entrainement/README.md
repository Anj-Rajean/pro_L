# Entraînement des modèles

```bash
cd ml_amelioration/entrainement
../../backend/.venv/bin/python lancer_tout.py          # tous
../../backend/.venv/bin/python ml05_main_oeuvre.py     # un seul
../../backend/.venv/bin/python preparer_mada.py       # tables malgaches mada_*.csv (lancé par lancer_tout.py)
../../backend/.venv/bin/python evaluer.py              # tableau avant / après de ML01 à ML07
```

Chaque script lit `../datasets/`, écrit dans `../models/` et compare au modèle de l'application
d'origine (`../models/depart/`). Un modèle réentraîné n'est gardé que si son écart moyen sur
des projets malgaches baisse ; sinon le modèle de départ reste. `metriques.json` contient l'avant et l'après.

| Script | Modèle |
|---|---|
| `ml04_etapes.py` | durée d'une étape |
| `ml05_main_oeuvre.py` | main-d'œuvre d'une tâche |
| `ml06_materiaux.py` | matériaux d'une tâche |
| `ml07_quantites.py` | quantité de travaux |
| `complet.py` | ML01 prix, ML02 durées, ML03 quantités du projet |
| `ml02_v2_materiaux.py` | coût des matériaux au m² |
| `corriger_devis.py` | table des corrections relues dans les devis (lancé par `lancer_tout.py`) |
| `ajouter_mionjo.py` | ajoute aux `reel_*.csv` les bâtiments et chantiers trouvés le 28/12/2026 (déjà fait) |
| `ml07_champs.py` | ML07 avec niveaux et quantités liées, essai séparé |
| `ml05_champs.py` | ML05 avec le rendement journalier de l'équipe, essai séparé |
| `boucle_champs.py` | ajoute, retire ou échange des champs tant que l'écart baisse, pour ML01, ML02, ML03, ML05 et ML07 |
| `boucle_retenus.py` | second tour, champs fixés par la logique du métier |
| `plafonds.py` | écart minimal atteignable avec les champs de chaque modèle |
| `installer.py` | copie dans l'application les modèles retenus et construit ML07 à partir des formules |
| `graphes.py` | graphes de `../graphes/`, demande matplotlib |
| `relationnel.py` | coûts par poste, étapes, matériaux par étape |

## Calage sur le réel malgache

- `preparer_mada.py` réunit les relevés malgaches dans `mada_*.csv`, une ligne par mesure, avec le document et l'origine.
  Il écarte l'acier des devis partiels (MG-WCS, MG-AMR) et les quantités d'un seul niveau (MG-IV5).
- Les projets `PRJ-…` des tables d'origine sont indiens (60, dont 42 à l'entraînement) : ils sont retirés de ML05 et ML06.
- ML03 : les cibles générées sont multipliées par l'écart constaté, puis le modèle réapprend.
- Un modèle entraîné sur le réel seul a été essayé pour ML05, ML06 et ML07 : trop peu de projets pour toutes les tâches.

## Augmentation et réglage

Les projets générés servent à l'entraînement et au réglage, jamais au score.

- ML01 à ML03 : 36 000 projets générés sans bruit s'ajoutent aux 4 000 d'origine ; cible en logarithme ; quatre réglages comparés.
- ML04 : 4 000 chantiers malgaches générés (16 000 étapes) avec les quantités par m², les heures par unité et les équipes relevées.
  Une forêt les apprend. Une régression apprend les étapes réelles : durée selon l'étape et la surface.
  Une seconde forêt apprend 2 000 chantiers générés avec dates, effectif et délai (`generer_chantiers.py` en écrit la table).
  La durée est la moyenne, en logarithme, du modèle de départ, des deux forêts et de la régression ; la seconde forêt compte pour moitié.
  Le délai du chantier, quand il est connu, la corrige encore légèrement.
  Essayés sans gain sur les étapes réelles : forêt ou boosting seul, XGBoost, facteur par étape, effectif en entrée,
  part de chaque étape tirée de 28 chantiers de la base DSLIB (surtout belges : écart de 0,614 à 0,706).
  `augmenter_ml04.py`, qui générait des projets indiens, n'est plus utilisé.
- ML05 à ML07 : moyenne ou médiane, cinq poids du barème, choisis sans le projet jugé. Copier les relevés réels
  avec du bruit a été essayé pour ML05 : écart de 158 % contre 54 %, donc abandonné.

`commun.py` contient la validation par projet écarté, `prix_reels.py` les prix relevés, et
`generateurs/` une copie des scripts d'origine qui produisent les données synthétiques.

## Boucle sur les champs (28/12/2026)

But : moins de 20 % d'écart médian sur des documents malgaches réels, chaque document étant prédit sans lui.
« Boucle » : champs choisis automatiquement, choix refait sans le document jugé. « Fixés » : champs choisis par
la logique du métier (`boucle_retenus.py`) ; score un peu optimiste, car plusieurs variantes ont été comparées.

| Modèle | Champs ajoutés (fixés) | Boucle | Fixés | Mesures |
|---|---|---|---|---|
| ML01 | montant du gros œuvre | 39,5 % | 18,6 % | 11 devis |
| ML02 | surface, apprise sur les chantiers réels | 17,7 % | 17,7 % | 7 chantiers |
| ML03 | emprise (toiture), béton total (acier), surface (carrelage) | 29,0 % | 18,4 % | 37 |
| ML05 | rendement par jour et nombre de manœuvres | non essayé | 14,7 % | 54 |
| ML07 | une formule de métier par tâche ; nombre de WC et de portes | 35,6 % | 23,5 % | 171 |

- ML01 : le gros œuvre fait partie du total (de 27 à 76 %). Le modèle ne prédit que le reste, et deux des trois maisons sont fausses de 40 et 46 %.
- ML02 : résultat fragile. Selon le réglage, l'écart va de 3 à 25 % ; trois durées sur sept sont prévues, non mesurées.
- ML05 : avec tout l'effectif, les heures deviennent un calcul exact, que l'application fait déjà.
- ML03 : toiture 10 %, carrelage 18 % ; l'acier reste à 40 %, car les devis vont de 11 à 87 kg par m³ de béton.
- ML07 : toiture 9 %, murs 15 %, sanitaires 19 %, enduit 20 % ; coffrage, fouilles, carrelage, électricité et acier des fondations de 22 à 25 % ;
  béton de structure et de fondation 30 et 31 %, peinture 33 %, acier 36 %, remblai 43 %.
- ML07 avec la même règle pour toutes les tâches, donc sans choix par tâche : 31,5 %.

Second passage, après relecture des devis :

- L'emprise au sol écrite dans cinq mémoires remplace l'estimation « surface ÷ niveaux ». L'application devrait donc la demander.
- MG-ANK : dalle de 95,39 m² comptée en m³. Sanitaires et points électriques : une seule règle de comptage pour tous les devis.
- MG-WCS : gros œuvre écarté, car c'est une reconstruction ; ses fondations l'étaient déjà.
- Acier des fondations ajouté pour sept bâtiments, sanitaires pour trois, points électriques pour un.
- Gain à mesures égales, hors valeurs corrigées : ML03 de 27,2 à 21,4 % (37 mesures), ML07 de 32,8 à 27,4 % (144 mesures).

Troisième passage (scores du tableau) :

- Champs ajoutés dans `reel_projets.csv` : nombre de WC et de portes, comptés dans 13 devis (`corriger_devis.py`).
- Quantités ajoutées : sanitaires de quatre bâtiments Mionjo, points électriques de trois.
- Une formule de métier par tâche (`FORMULES` dans `boucle_retenus.py`). L'enduit vaut 2 × murs + plafonds, sans coefficient appris.
- Gain à mesures égales : ML03 de 21,4 à 18,4 % (37 mesures), ML07 de 28,8 à 23,5 % (164 mesures).
- Précision de ces scores, en retirant au sort les documents (intervalle à 90 %) : ML03 de 15 à 34 %, ML07 de 22 à 30 %.
- Piste rejetée : la meilleure combinaison de formules par tâche affiche 19,7 % pour ML07, mais 32,2 % quand le choix se refait sans le document jugé. C'est du surapprentissage.
- Pistes sans gain : moyenne pondérée de toutes les quantités connues (28 à 34 %), abstention quand l'erreur attendue dépasse 20 % (28,8 %).

Quatrième passage, ML07 seul (28/12/2026) : aucun gain, formules inchangées à 23,5 %.

- Nouveaux devis cherchés : aucun bâtiment nouveau. Le mémoire `fra19rapham1002` (R+1 Ambohimangakely selon le moteur de recherche) est MG-IVA, déjà utilisé ; TESMA n'est plus en ligne ; ADRA ne chiffre que des latrines et des points d'eau.
- Relecture des quantités des tâches faibles dans les devis FID, RBJ, AMT, ANR, IVA, AMB et AMR : valeurs conformes. Reste un écart : le dallage de MG-FID (336,7 m²) est donné sans épaisseur, il n'est donc pas dans le béton de fondation.
- Champ « dalle pleine » (surface × épaisseur) pour le béton de structure : de 30 à 68 % ou plus. Rejeté.
- Correction par les écarts des autres quantités du même bâtiment (gaussienne conditionnelle) : de 23,8 à 35,9 % selon le réglage. Rejetée.
- Moyenne des formules : 27,7 %. Rejetée.
- Plancher : avec le meilleur coefficient possible, document jugé compris, ces formules restent à 20,9 %. L'écart vient donc surtout des devis eux-mêmes (l'enduit va de 1 à près de 10 fois la surface des murs). Avec ces champs, d'autres devis semblables ne suffiraient pas à passer sous 20 %.
- Selon le nombre de documents appris : 31,9 % avec 3, 29,1 % avec 5, 26,3 % avec 7.

- Champs essayés sans gain régulier : niveaux, type d'offre, taxe, type de béton, parpaing, mur mince, engin.
- Les délais des marchés publics ne servent pas à ML02 : ce sont des délais imposés, et les trois chantiers contrôlés ont duré quatre à six fois plus.

`models/boucle_champs/` contient les formules et les mesures. `installer.py` installe celles de ML07 dans l'application ; les autres restent des essais.

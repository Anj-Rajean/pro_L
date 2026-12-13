# Soutenance IOLTY · 20 janvier 2027

**Jean Christian ANDRIANANTENAINA** · Licence professionnelle en informatique, ENI de Fianarantsoa.

Stage chez **ARATO** · Encadreur pédagogique **Professeur Rafamantanantsoa Fantaine**

| Support | Lecture | Version modifiable |
|---|---|---|
| Mémoire avec chapitre sur ARATO et protocole de terrain | [PDF](Memoire-IOLTY.pdf) | [Word](Memoire-IOLTY.docx) |
| Diaporama de 13 diapositives | [PDF](Soutenance-IOLTY.pdf) | [PowerPoint avec notes orales](Soutenance-IOLTY.pptx) |
| Réponses argumentées aux 24 questions | [PDF](Questions-reponses-IOLTY.pdf) | [Word](Questions-reponses-IOLTY.docx) |

Les documents de ce dossier tiennent compte des corrections de la branche. Le premier corrigé, dans le dossier parent, décrit le comportement antérieur. En particulier, la réponse à la question 12 a changé. Les données personnelles du CV figurent dans le mémoire. Utiliser le diaporama pour la projection.

## Démonstration proposée en dix minutes

1. **Deux minutes, diapositives 1 à 3.** Montrer deux versions d’un devis. Demander laquelle doit servir au calendrier et présenter les responsabilités des trois rôles.
2. **Deux minutes, diapositives 4 à 6.** Montrer le dossier et l’avertissement avant enregistrement. L’aperçu expérimental utilise la région et les détails du bâtiment. Le serveur recalcule ensuite le dossier. Pour reproduire exactement les 108 millions Ar, utiliser le test des tarifs initiaux décrit ci-dessous.
3. **Deux minutes, diapositives 7 et 8.** Partir du chemin A–B–D de neuf jours. Allonger C de trois jours consomme ses deux jours de marge puis décale la fin d’un jour. Montrer la contrainte explicite à ajouter si une seule équipe doit réaliser B puis C.
4. **Deux minutes, diapositives 9 à 11.** Distinguer les jeux d’essai des données d’exploitation, le montant du devis des dépenses, puis expliquer pourquoi une baisse de la seule erreur du coût ne suffit plus.
5. **Deux minutes, diapositives 12 et 13.** Montrer les vérifications exécutées, les limites du test de charge et le protocole proposé. Réserver le corrigé à la discussion. Les captures sont des illustrations de démonstration et certaines proviennent de la version précédente.

## Retrouver chaque preuve

| Question | Repère | Preuve ou limite à expliquer |
|---|---|---|
| 01 | Diapos 5–6, § 6.4 | L’aperçu appelle `/ai/simulation`. L’enregistrement appelle `/simulations`. Les 108 millions proviennent des tarifs initiaux. |
| 02 | Tableau 16 | Trois nombres et sept indicateurs. Le [test de la maison](../../backend/tests/test_demo_soutenance.py) vérifie les dix valeurs. |
| 03 | Tableau 31 | Les onze observations du groupe étudié ne garantissent aucune précision individuelle à Madagascar. |
| 04 | Tableaux 19 et 31 | La régularisation explique le choix de ridge. Le classement mesuré sur onze lignes reste fragile. |
| 05 | Tableau 32 | La MAE porte sur les écarts absolus. Le R² compare les erreurs quadratiques à celles de la moyenne. |
| 06 | Diapo 11 | [Clôture](../../backend/app/projects/service.py) et [enregistrement de la référence](../../backend/app/estimation/service.py). Le budget provient du devis. |
| 07 | Figures 11–12, § 5.6 | Les trois tables portent leurs propres caractéristiques. Leurs versions peuvent évoluer séparément. |
| 08 | Figure 10 | Les permissions viennent du rôle. Un profil métier n’est nécessaire que pour des attributs supplémentaires. |
| 09 | Diapo 4 | [Concurrence](../../backend/tests/test_quote_concurrency.py). Deux connexions et deux versions volontairement envoyées, une seule acceptation. |
| 10 | Diapo 7 | [Chemin critique](../../backend/tests/test_planning_scenarios.py). Le retard fait passer la durée de 9 à 10 jours. |
| 11 | Diapo 7 | Une précédence explicite porte la durée à 12 jours. Le calcul ne réserve pas automatiquement les équipes. |
| 12 | Diapo 10, RG22 | [Moteur](../../backend/app/estimation/engine.py). L’exemple 24 → 20 et 15 → 42 est refusé. Une dérogation manuelle reste possible. |
| 13 | RG20 | [Essai sur les visites](../../backend/tests/test_planning_visit.py). Deux heures sont acceptées, 90 minutes refusées. Le choix du seuil reste à valider. |
| 14 | Tableau 7 et chapitre 4 | Montrer les branches fonctionnelle et technique de 2TUP et le découpage des livraisons. Distinguer prévision et travail réellement documenté. |
| 15 | Figure 13 | La règle RG07 est appliquée par le service puis par [l’index partiel](../../backend/app/quotes/models.py). L’écriture directe est aussi testée. |
| 16 | Tableau 28 | Le 95ᵉ centile observé sur un poste local n’établit pas une capacité de production. |
| 17 | Tableau 27 | [Régression sur un devis expiré](../../backend/tests/test_qa_regressions.py). Préciser ses contributions personnelles d’après les traces disponibles. |
| 18 | § 9.4 | Collecter prix, date, unité, région et source. La conservation de versions complètes des tarifs reste à développer. |
| 19 | Diapos 1–3 | Illustrer le problème de coordination par la révision du devis. |
| 20 | Diapo 2 | Le tableur permet un calcul libre. Le serveur protège l’unicité et les transitions d’état. |
| 21 | Diapo 13 | Rôles, acceptation atomique et calcul des marges restent utiles sans modèle appris. L’aperçu public dépend de ses modèles. |
| 22 | Diapos 3 et 8 | L’ingénieur vérifie la proposition. Le client décide du devis puis de la réception. |
| 23 | RG21 | [Test d’accord et de retrait](../../backend/tests/test_legal.py). Le filtre s’applique à l’entraînement suivant. Les coefficients existants ne sont pas recalculés. |
| 24 | § 9.4 | [Grille de terrain vierge](essai-terrain.csv). Deux participants suffisent pour repérer des problèmes, sans permettre de généraliser. |

## Vérifications reproductibles

Depuis la racine du projet, avec les dépendances installées, les deux calculs de démonstration se reproduisent sans accès à PostgreSQL. La configuration de test attend néanmoins une URL de base de test dans l’environnement ou dans `backend/.env`.

```sh
(cd backend && .venv/bin/python -m pytest -q tests/test_demo_soutenance.py tests/test_planning_scenarios.py tests/test_estimation_engine.py)
```

Pour les essais d’intégration, utiliser exclusivement une **base PostgreSQL de test jetable**. La fixture de test recrée le schéma public. La commande de migration teste aussi la création d’une base temporaire.

```sh
make test-back
npm --prefix frontend run test -- --maxWorkers=2
make build
```

Les chiffres historiques du chapitre 9 sont datés et concernent les versions de décembre. Le contrôle de la branche est présenté séparément dans [le bilan de vérification](Verification.md). Aucun résultat du pilote n’est encore disponible.

# Comparaison des prédictions ML01 à ML06 (10/12/2026)

Produit par `backend/qa/compare_ai_models.py` sur les jeux de test de l'entraînement
(`/home/rajean/projet/processed/<modèle>/test.csv` + lignes réelles ajoutées par chaque script).
Prédictions faites par le code de l'application (`backend/app/ai`). Relancer :

    cd backend && .venv/bin/python -W ignore -m qa.compare_ai_models /home/rajean/projet/processed ../ml/reports/comparaison_ia

(matplotlib doit être installé dans le venv : le début des scripts l'importe.)

## 1. L'application reproduit l'entraînement

| Modèle | Lignes de test | MAPE app (tout) | MAPE enregistrée | Réel : MAPE app / enregistrée | Formulaire = modèle |
|---|---|---|---|---|---|
| ML01 budget | 1 543 | 16,76 % | 16,76 % | 37,27 % / 37,27 % (52 lignes) | 1 491 / 1 491 identiques |
| ML02 durée | 1 513 | 19,72 % | 19,77 % ¹ | 27,11 % / 27,11 % (19 lignes) | 1 494 / 1 494 |
| ML03 matériaux | ≈ 1 500 par matériau | identique pour les 10 matériaux | | | — |
| ML04 étape | 706 | 10,50 % | 10,50 % | 11,22 % / 11,22 % (48) | 658 / 658 |
| ML05 main-d'œuvre | 738 | 0,05 % | 0,05 % | 0,03 % / 0,03 % (138) | 738 / 738 |
| ML06 matériaux tâche | 668 | identique pour les 10 matériaux | | | 18 combinaisons, écart 0 |

¹ L'application ramène à 0 les rares durées prédites négatives (9 lignes synthétiques de cible ≈ 0).

## 2. Modèle ou calcul classique ?

Calcul classique : règles de l'application avec le référentiel PAR DÉFAUT (valeurs de démonstration).

| | Lignes | MAPE IA | MAPE classique |
|---|---|---|---|
| ML01, offres de constructeurs malgaches (réel) | 7 | 13,4 % | 48,8 % |
| ML01, synthétique malgache | 1 491 | 16,0 % | 24,5 % |
| ML02, synthétique malgache | 1 494 | 19,6 % | 240 % |
| ML02, marché public malgache (réel) | 1 | 49,7 % | 18,8 % |

- Budget : le référentiel par défaut sous-estime les offres malgaches d'environ moitié ; ML01 en est proche.
- Durée : les durées synthétiques d'IOLTY sont courtes (médiane 3,4 mois, contre 8,3 mois pour le calcul
  classique). ML02 les a apprises : sur les mémoires réels du test (10, 11, 14 mois), il prédit 3 à 5,6 mois.

## 3. Fichiers

`<modèle>_test_lignes.csv` : une ligne de test par prédiction (observé, prédiction de l'app, prédiction via le
formulaire, calcul classique pour ML01/ML02). `comparaison.json` : toutes les métriques.

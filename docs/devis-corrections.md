# Devis, accords et avenants

## Audit et décisions

La demande et son étude technique existaient déjà dans `backend/app/construction/models.py`.
Les visites, l’auteur et la décision de faisabilité restent rattachés à la demande.
Le projet était déjà créé par `quotes.service.respond`. PostgreSQL impose un seul devis
accepté par demande et une seule ligne de projet par demande et par devis.
Aucune transformation des anciens identifiants ni création anticipée de chantier n'est nécessaire.

Les changements concernent `backend/app/quotes/{service,router,models,schemas,finance,pdf}.py`,
`backend/app/db/models.py` et le parcours de devis de `frontend/src/features/quotes/`.

- Le brouillon accepte une liste ordonnée de lots, y compris vides, et des lignes libres
  avec description et unité. Une unité hors liste requiert `custom_unit: true`.
  L’ordre du tableau des lignes donne leur position. Les prix, catégories et libellés
  retenus sont copiés. La modification du catalogue ne modifie pas une offre transmise.
- La remise de ligne s’applique au produit exact quantité × prix HT, en pourcentage ou
  en ariary. Le net est arrondi une seule fois au centime, au plus proche et demi vers
  le haut. PostgreSQL vérifie la formule. Après somme des nets, on applique la remise
  globale, la TVA du devis et l’acompte. La transmission exige un taux explicite.
  Le PDF reprend les montants enregistrés, les conditions, les sous-totaux par lot,
  le montant en lettres et des espaces de signature.
- L’ingénieur responsable peut ouvrir une révision d’une offre en cours au moyen de
  `POST /demands/{id}/quotes` avec `{"revision":true}`. L’offre courante reste disponible
  jusqu’au nouvel envoi ou au retrait explicite par `POST /quotes/{id}/withdraw`.
  Si le client accepte pendant la préparation d’une nouvelle version, son accord empêche
  toute nouvelle modification ou transmission de ce brouillon.
- L’accord verrouille d’abord la demande puis le devis. Le même accord renvoie le même
  projet. L’initialisation des six étapes se fait dans la transaction de l’accord.
  Un échec annule l’ensemble. Les administrateurs n'ont aucun pouvoir de décision
  commerciale.
- Après acceptation, `POST /quotes/{id}/amendments` propose une modification décrite
  par `description`, `amount_ht` (écart signé, zéro permis) et `proposed_end` facultatif.
  Un seul avenant peut attendre une décision. Seul le client du contrat peut répondre
  par `POST /quotes/{id}/amendments/respond` avec `amendment_id` et `decision` valant
  `accepter` ou `refuser`. Le devis initial et son PDF gardent les montants d’origine.
  Seuls les avenants acceptés modifient le budget TTC du projet et, si précisée, l’échéance
  contractuelle. Les tâches ne sont pas décalées. La fin prévisionnelle reste celle du
  planning ; elle ne suit l’avenant que si aucune tâche n’est datée. Les opérations sont auditées et notifiées.
  Le taux initial s’applique au cumul HT révisé. Cette règle suppose une fiscalité unique
  pour tout le contrat et reste à confirmer si les avenants nécessitent un autre taux.

## Assistance au chiffrage

Les routes `GET` et `POST /quotes/{id}/predictions` sont réservées à l’ingénieur affecté.
Elles consultent les résultats de l’étude ou exécutent une nouvelle estimation à partir
de la demande et des paramètres complémentaires fournis ou repris de la simulation.
Chaque résultat conserve sa date, son auteur, ses entrées, les sorties et la version
exposée par le modèle. Le chargement d’une suggestion laisse le devis intact.
L’enregistrement d’un choix passe par `PUT /quotes/{id}`. L’API contrôle le lien
à l’étude, le code, l’unité et l’absence de doublon d’une quantité globale.
Le client n’accède ni aux prédictions ni à leur provenance technique.

| Modèle | Entrées et portée | Sortie utilisée |
| --- | --- | --- |
| ML01 | Variables du projet dans `ai/v2.py` | Prix en Ar/m² et budget indicatif en Ar |
| ML02 | Même fichier `ml_complet` | Durées en jours du gros œuvre et des finitions, durée globale |
| ML03 | Même fichier `ml_complet` | Quantités globales par matériau avec unité |
| ML04 | Étape E02 à E05, tâches, quantités par unité, bâtiment et contexte | Durée en jours pour comparer le planning |
| ML05 | Tâche, matériau, quantité d’ouvrage, effectif et horaires | Heures-personnes, puis durée théorique |
| ML06 | Toutes les tâches sauf terrassement, remblai et électricité | Consommations par matériau et unité |
| ML07 | Tâche, étape, surface, niveaux et, selon la tâche, une grandeur liée (fouilles, béton, murs, portes, WC) | Quantité indicative du bâtiment, avec fourchette |

Le modèle complémentaire `ml02_v2` chiffre les matériaux. Les estimations des tâches
restent dans le planning et ne s’ajoutent jamais aux quantités globales du devis.
La correspondance entre un matériau et une prestation est une décision de l’ingénieur.
Aucun prix de vente n'est déduit automatiquement d’un coût. Le journal d’audit retient
l’auteur, la date et les totaux des sauvegardes, sans historique exhaustif par cellule.
Les libellés libres des sols et des accès ne sont pas convertis automatiquement en
catégories du modèle. Une indisponibilité laisse la saisie commerciale manuelle accessible.

## Migration et retour arrière

La révision Alembic `e101abcd0001` suit `d43bcf096a21`. Elle ajoute les colonnes du
devis et des lignes, l’état `retire`, les tables `quote_predictions` et
`quote_amendments`, les contrôles SQL et l’index unique sur les avenants en attente.
Les devis antérieurs conservent leur montant et une remise de ligne nulle. Les anciens
contrats sans ventilation HT ou sans taux de TVA nécessitent un contrôle manuel avant
tout avenant. Ne pas reconstruire les montants historiques à partir du catalogue actuel.

Sauvegarder la base avant `alembic upgrade head`. Sur une base sans nouveaux contrats,
`alembic downgrade d43bcf096a21` revient avant cette migration et les suivantes.
La migration bloque le retrait de données contractuelles impossibles à représenter
dans l’ancien schéma. Dans ce cas, sauvegarder les écritures intervenues depuis la
migration, restaurer la sauvegarde antérieure sur une instance isolée et réconcilier
ces écritures avant toute bascule. Le retour à `d43bcf096a21` suivi d’une remontée
à `e101abcd0003` a été vérifié sur PostgreSQL temporaire sans données métier nouvelles.

## Vérifications du lot devis

| Scénario | Test backend | Résultat |
| --- | --- | --- |
| 04 | `test_quote_contract.py::test_contract_discount_pdf_and_amendment` | 4 300 000 Ar HT dans l’API et le PDF |
| 05 | `test_revise_then_withdraw`, `TestQuotes::test_expired_quote` | V1 remplacée, retrait et expiration bloquent l’accord |
| 06 | `test_quote_concurrency.py::test_concurrent_agreement` | Deux connexions, même projet, un accord audité et six étapes |
| 07 | `test_quote_concurrency.py::test_incomplete_project_rolls_back` | Échec après insertion de la première étape, annulation puis reprise réussie |
| 08 | `test_contract_discount_pdf_and_amendment` | Initial intact, 4 450 000 Ar HT après accord seulement |

La matrice `test_permissions_matrix.py` couvre les cinq nouvelles routes.
`test_prediction_history_private` vérifie l’inférence réelle, le contrôle des doublons
et des unités, la confidentialité et le maintien des choix lors d’une relance.

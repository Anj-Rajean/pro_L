# IOLTY DATA COLLECTOR

Outil de collecte de documents BTP (priorité Madagascar) pour alimenter les jeux ML01–ML06 d'IOLTY.
Il recherche des documents, télécharge ceux dont le téléchargement est autorisé, extrait les données
et prépare des jeux séparés : vérifiés, estimations documentaires, synthétiques, à vérifier.

**Règles respectées :**
- aucune valeur manquante n'est inventée ;
- aucune restriction de plateforme n'est contournée (robots.txt, CAPTCHA, DRM, limites d'abonnement) ;
- les fichiers IOLTY d'origine (`ml/data/processed`) sont lus, jamais modifiés ;
- les modèles existants ne sont pas touchés.

## Installation (Ubuntu, Python 3.12)

```bash
cd iolty-data-collector
python3.12 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/playwright install chromium      # seulement pour la connexion Scribd
```

Facultatif :
- `export CORE_API_KEY=...`, la clé gratuite de core.ac.uk : sans elle, CORE est ignoré ;
- `export OPENALEX_API_KEY=...` : sans clé, OpenAlex accorde un petit budget quotidien partagé ;
- `sudo apt install tesseract-ocr tesseract-ocr-fra` : l'OCR des PDF scannés. Sans Tesseract, ces pages sont signalées `ocr_indisponible`.

Les clés sont lues dans l'environnement, jamais écrites dans le code.

## Commandes

```bash
.venv/bin/python main.py check-sources                 # état des sources
.venv/bin/python main.py login --source scribd         # connexion manuelle, profil Chromium persistant
.venv/bin/python main.py check-session --source scribd
.venv/bin/python main.py browse --source scribd        # recherche et téléchargements faits à la main
.venv/bin/python main.py import --source scribd --dir data/inbox/scribd
.venv/bin/python main.py import --dir ../MLdata/memoires_mada        # archives locales
.venv/bin/python main.py search --country Madagascar --limit 1000
.venv/bin/python main.py download --limit 1000 [--min-score 60] [--retry-failed]
.venv/bin/python main.py extract [--all]
.venv/bin/python main.py validate
.venv/bin/python main.py review <id> verifie|rejete --note "page 140, total TTC confirmé"
.venv/bin/python main.py export --model ML01      # ou --all
.venv/bin/python main.py resume
.venv/bin/python main.py stats [--target 5000]
.venv/bin/python main.py report
.venv/bin/python main.py run --country Madagascar --limit 20 --models all --resume
```

`--country` accepte Madagascar, un des pays de `config/countries.yaml` ou `afrique`.
Les limites sont plafonnées à 5 000 documents (`max_target`).

## Sources

| Source | Mode |
|---|---|
| Scribd | **Manuel.** Le robots.txt de Scribd interdit `/search?` et `/document_downloads/` aux robots. L'outil ouvre votre session ; vous cherchez et téléchargez avec le bouton officiel, puis vous importez les fichiers. Votre mot de passe est saisi sur la page de Scribd et l'outil ne l'enregistre pas. |
| Bibliothèque Univ. Antananarivo | Vérification d'accès. Le site était injoignable le 09/12/2026 (DNS). Les liens trouvés par OpenAlex sont conservés et pourront être retéléchargés avec `--retry-failed`. |
| Dépôts universitaires (OAI-PMH) | Moissonnage des points déclarés dans `config/sources.yaml`. Aucun point malgache vérifié pour l'instant. |
| Google Scholar | Désactivé : pas d'API, et l'interrogation automatique est interdite. |
| OpenAlex | API publique. Seuls les PDF en accès libre sont téléchargés. |
| CORE | API, avec la clé `CORE_API_KEY`. |
| Sites d'entreprises malgaches | Aucun site vérifié. Import manuel possible. |
| Archives locales | Import de PDF déjà sur le disque, avec leur manifeste `documents.csv`. |

Seuls les résultats dont le titre ou le résumé parle de construction sont enregistrés.

## Fonctionnement

1. **Recherche.** Les mots-clés sont dans `config/keywords.yaml`. Le score est calculé sur les métadonnées.
2. **Téléchargement.** Pour chaque fichier, l'outil :
   - vérifie le robots.txt ;
   - attend 2 s entre deux requêtes vers un même site ;
   - vérifie la signature `%PDF` et que PyMuPDF peut ouvrir le fichier ;
   - calcule le SHA-256 pour repérer les doublons.

   Sans lien officiel, l'outil garde les métadonnées et le lien.
3. **Extraction (PyMuPDF).**
   - Les lignes sont reconstruites selon la position des mots, pour qu'une ligne de tableau reste une ligne.
   - L'outil repère les 14 sections demandées et calcule le score du document.
   - Il lit les totaux HT, TVA et TTC, les surfaces (totale, habitable, emprise, terrain), les niveaux (R+n), la durée globale et le planning.
   - Une ligne de devis n'est retenue que si quantité × prix unitaire ≈ montant, à 2 % près.
4. **Validation.** Le contrôle produit un statut, sans jamais rien supprimer. Il vérifie :
   - la cohérence HT/TVA/TTC (TVA 20 % ou 18 %) ;
   - la somme des sous-totaux ;
   - les plages de surface, de niveaux et de dates ;
   - les coûts au m² aberrants, signalés sans être retirés.

   Un R+n sans emprise au sol est « à vérifier », car la « surface bâtie » d'un mémoire est souvent celle d'un seul niveau. Les statuts possibles :
   - `valide_auto` : tous les contrôles sont passés ;
   - `a_verifier` : au moins un contrôle a échoué ou une donnée manque ;
   - `verifie` ou `rejete` : décision humaine, jamais écrasée.
5. **Export.**
   - Le découpage se fait par projet, de façon déterministe. La moitié des projets malgaches est réservée au test.
   - Un document correspond à un projet : les lignes d'un devis ne sont pas des projets.
   - Si plusieurs documents décrivent le même projet (même coût et même surface), ils sont réunis.
   - Un projet déjà présent dans IOLTY va dans `deja_dans_iolty.csv`, sans être ajouté une deuxième fois.

## Fichiers produits

- `data/collector.sqlite` : la base, qui sert aussi à la reprise.
- `data/documents/{madagascar,africa,autres}/` : les PDF.
- `data/raw/` : les textes extraits.
- `data/extracted/` : un JSON par document.
- `data/datasets/ML0x/` : `dataset_complet.csv`, `train.csv`, `validation.csv`, `test.csv` et `a_verifier.csv` pour chacun des six modèles.
- `data/datasets/ML01/consolide/` :
  - `iolty_reel_existant.csv`, `synthetique.csv` : données IOLTY existantes ;
  - `reel_verifie.csv`, `devis_estimations.csv`, `a_verifier.csv` : nouvelles observations ;
  - `deja_dans_iolty.csv` : projets déjà présents dans IOLTY ;
  - `consolide_{train,validation,test}.csv` : version consolidée.
- `reports/` :
  - `documents_manifest.csv`, `download_success.csv`, `download_failed.csv` ;
  - `sources.csv`, `extraction_errors.csv` ;
  - `dataset_quality_report.xlsx`, `collection_report.json`.

`data/`, `reports/` et `logs/` ne sont pas versionnés.

## Tests

```bash
.venv/bin/python -m pytest -q tests
```

Les tests créent leurs propres petits PDF dans un dossier temporaire et ne touchent pas `data/`.

## Limites connues

- Les règles de lecture visent la mise en page des mémoires ESPA. D'autres mises en page peuvent ne rien donner, car l'outil n'extrait que ce qu'il sait relire.
- Le type de bâtiment, la structure, les fondations, les murs et la toiture sont lus par mots-clés : ce sont des indices à confirmer.
- ML03 à ML06 viennent de lignes libres (planning, sous-détails) : ces données restent `a_verifier` jusqu'à leur revue.
- La détection de session Scribd repose sur le nom des cookies et n'a pas été testée avec un compte réel.

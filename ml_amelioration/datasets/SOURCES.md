# Données réelles de Madagascar

Les fichiers d'origine n'ont pas été modifiés. Les données réelles sont dans des fichiers séparés :

- `reel_*.csv` : valeurs recopiées d'un document malgache. La colonne `verification` précise le contrôle fait.
- `a_verifier_*.csv` : collecte antérieure, avec adresse, mais document non relu. Ne pas entraîner dessus sans relecture.

Chaque ligne porte `source`, `url`, `page`, `annee` et `verification` (`annee` manque dans
`a_verifier_quantites_materiaux.csv`). `page` est le rang dans le PDF, pas le numéro imprimé ;
elle est vide quand elle n'est pas connue.

## Fichiers

| Fichier | Lignes | Contenu |
|---|---|---|
| `complet/reel_projets.csv` | 28 | coût, surface, niveaux, durée prévue ; 11 projets servaient déjà aux modèles |
| `complet/reel_marches_publics.csv` | 2 332 | marchés publics de bâtiments neufs, montant attribué |
| `complet/a_verifier_projets.csv` | 157 | projets d'une collecte antérieure, plus Trano Faly et Newsmada (pages relues le 28/12/2026) |
| `relationnel/reel_couts_par_lot.csv` | 159 | coût HT de chaque lot, 12 projets |
| `ml02_v2_materiaux/reel_prix_materiaux.csv` | 79 | prix unitaires de matériaux, 2006 à 2026 |
| `ml04_stage_duration/reel_durees.csv` | 88 | délais, colonne `mesuree` |
| `ml04_stage_duration/reel_etapes.csv` | 37 | durée réelle ou prévue de chaque étape, quantités par tâche, source et page : trois chantiers malgaches, quatre indonésiens, un algérien, un indien |
| `ml05_task_duration/reel_main_oeuvre.csv` | 57 | heures par unité, par qualification |
| `ml06_task_materials/reel_materiaux_par_unite.csv` | 139 | quantité de matériau par unité d'ouvrage |
| `ml06_task_materials/a_verifier_quantites_materiaux.csv` | 200 | quantités d'une collecte antérieure |
| `ml07_task_quantity/reel_lignes_devis.csv` | 155 | lignes de devis de 8 projets nouveaux |
| `ml07_task_quantity/reel_quantites.csv` | 137 | les mêmes, additionnées par tâche, et cinq bâtiments du programme Mionjo |
| `ml07_task_quantity/corrections_devis.csv` | 43 | 15 quantités corrigées et 28 ajoutées après relecture des devis |

## Ce que ces chiffres représentent

- Mémoires : devis d'étude, pas des dépenses constatées ni des temps relevés sur chantier.
- Marchés publics : montants attribués, pas les coûts finaux. Montants HT en 2008, TTC les autres années,
  base non précisée en 2020 et 2024. La taille est lue dans l'objet du marché : vide si l'objet ne la donne pas.
  `montant_2025_mga` est calculé avec l'indice des prix du projet, il ne vient pas de la source.
- Durées : 11 chantiers mesurés. Trois bâtiments publics : 250, 257 et 345 jours pour 60 prévus,
  attentes comprises. Trois programmes d'écoles JICA, conception comprise.
  Une maison R+1 de Diego (116 jours, avec trois étapes), trois écoles UEPM et un chantier de bénévoles (Lagun'ISA, écarté de l'entraînement).
  La surface de la maison de Diego (229 m²) est calculée d'après ses plans cotés.
- Quantités : suivre `usage_conseille`. Seuls MG-AMR et MG-WCS (15 lignes) entrent dans le périmètre actuel
  de 5 niveaux au plus avec surface et niveaux connus.

- Les lignes `PRJ-…` de `train.csv`, `validation.csv` et `test.csv` (ML04 à ML06) portent `donnee_synthetique = False`
  mais viennent d'Inde. Seuls les projets `MG-…` sont malgaches.
- `reel_etapes.csv`, relecture du 29/12/2026 : effectif de six ouvriers pour ID-AMBON ; pour ID-SORONG, remblai et fouilles étaient
  additionnés en T01, ils sont séparés (T01, T02) et la fondation en pierre est ajoutée. Le béton et les murs de ce mémoire ne sont
  pas repris : ses calculs de volume sont incohérents.
- `synthetique_chantiers.csv` (ML04) : 2 000 chantiers inventés par `entrainement/generer_chantiers.py`, `donnee_synthetique = True`. Non versionné.
- `reel_etapes.csv`, colonne `delai_jours` : délai publié du chantier, du premier au dernier jour, dans la même unité que les étapes ;
  vide pour l'école de Biskra. MG-IVA et MG-ANR : semaines du planning × 5.
- `reel_etapes.csv` : bâtiments neufs en maçonnerie, surface publiée, étape complète. Écartés : école de Mahatsinjo
  (<http://construisonspourmadagascar.unblog.fr/>, surface non publiée, bénévoles), Lagun'ISA (bénévoles), base DSLIB
  (<https://doi.org/10.1016/j.ijproman.2014.09.004>, aucune surface), maison d'Amravati, en Inde (surface non publiée).
- `mada_*.csv` : tables dérivées, produites par `entrainement/preparer_mada.py`, non versionnées.

## Corrections du 28/12/2026

L'ancienne table `quantites.csv` oubliait des lignes de devis (exemple : 7,85 m³ de béton de fondation pour MG-FID, au lieu de 87,85).
`entrainement/corriger_devis.py` contient chaque correction, son détail et les règles de comptage. `quantites.csv` n'est pas modifié.
Le même script inscrit dans `reel_projets.csv` l'emprise au sol écrite dans cinq mémoires (MG-ANK, MG-ANR, MG-AMT, MG-FID, MG-IVA).
Ces corrections ont changé les valeurs de contrôle : les scores ne se comparent pas à ceux calculés avant elles.

Sources ajoutées :

- Programme Mionjo, dossiers d'appel d'offres (cinq bâtiments) : <https://mionjo.mg/api/uploads/documents/240731daocantonnementambovombebetroka.pdf>,
  <https://mionjo.mg/api/uploads/documents/250209dao03sitesdredd.pdf>. Les cinq bâtiments comptent pour un seul document.
- MG-AMT, immeuble R+4 : <https://www.mcours.net/fra18/fra18meeyrp250.pdf> ; MG-IVA, immeuble R+3 : <https://www.mcours.net/fra19/fra19rapham1002.pdf>.
- Maison de Diego : <http://maisondiego-suarez.blogspot.com/>.
- Écoles UEPM : <https://www.unenfantparlamain.org/files/2020/02/Rapport-final-SDC-CEG-Madagascar-V2.pdf>,
  <https://www.unenfantparlamain.org/files/2023/01/Rapport-final-SDC-CEG-Antanetibe_compressed-1.pdf>,
  <https://www.unenfantparlamain.org/files/2025/03/Rapport-final-Groupe-scolaire-2024_compressed.pdf>.
- Lagun'ISA : <https://www.grandirailleurs.org/wp-content/uploads/2016/05/Compte-rendu-Projet-LagunIsa-Madagascar-18-04.pdf>.

## Anomalies des documents

- MG-FID : les 12 lots font 1 561 263 377 Ar, le total HT écrit est 1 348 874 797 Ar.
- MG-RHO : lot 17 à 1 017 500 000 Ar au récapitulatif, 842 000 000 Ar au devis (retenu) ; montants majorés de 5 %.
- MG-RHO et MG-67H : la TVA écrite vaut 2 % du HT. Le total TTC est repris tel quel.
- MG-IV5 : plusieurs quantités ne couvrent qu'un niveau ; montant en lettres différent du montant en chiffres.
- MG-BTG et MG-DSC : le coût au m² cité est rapporté à l'emprise au sol ; surface bâtie inconnue.
- MG-AMR : devis sans fondations ; ne pas utiliser son coût total.
- Prix de matériaux éloignés de la médiane : signalés dans `controle`, non corrigés.

## Mémoires et appel d'offres

| Projet | Document | Adresse |
|---|---|---|
| MG-AMB | Andriamirijasoa, R+1 avec sous-sol, Ambositra, 2010 | <https://www.mcours.net/fra8/fra8hamrp2525.pdf> |
| MG-ANK | Ramiadantsalama, maison R+2, Ankadikely Ilafy, 2009 | <https://www.mcours.net/fra8/fra8hamrp1718.pdf> |
| MG-ANR | Rakotohasimbola, villa R+2, Ankerana, 2016 | <https://www.mcours.net/fra19/fra19rapham997.pdf> |
| MG-FID | Fidiniaina, R+3, Ivandry, 2018 | <https://biblio.univ-antananarivo.mg/pdfs/fidiniainaManampihanitraPX_ESPA_Lic_18.pdf> |
| MG-RBJ | Rabenjanahary, bureaux R+2, Ivandry, 2016 | ilide.info, adresse exacte du document non conservée |
| MG-VTB, VTP, VTM | Rafenomanjato, logements sociaux, Vatomandry, 2006 | <https://biblio.univ-antananarivo.mg/pdfs/rafenomanjatoheritiana_espa_ing_07.pdf> |
| MG-AMT | Immeuble R+4, Ambatomena, 2011 | <https://www.mcours.net/fra18/fra18meeyrp250.pdf> |
| MG-IVA | Immeuble R+3, Ivandry, 2015 | <https://www.mcours.net/fra19/fra19rapham1002.pdf> |
| MG-IV5 | Andriamoraniaina, R+5, Ivandry, 2019 | <https://biblio.univ-antananarivo.mg/pdfs/andriamoraniainaNyAL_ESPA_MAST_19.pdf> |
| MG-BTG | Rahoasa, R+9, Betongolo, 2015 | <https://biblio.univ-antananarivo.mg/pdfs/rahoasaRoberthaE_ESPA_ING_15.pdf> |
| MG-67H | Rakotondrazafy, école R+7, 67 Ha, 2010 | <https://biblio.univ-antananarivo.mg/pdfs/rakotondrazafyGeorgesC_ESPA_ING_10.pdf> |
| MG-DSC | Razafimanjato, R+6 avec sous-sol, Ivandry, 2016 | <https://biblio.univ-antananarivo.mg/pdfs/razafimanjatoNambininiainaFM_ESPA_MAST2_16.pdf> |
| MG-AMR | Rakotonirina F., R+1, Ambatomirahavavy, 2018 | <https://biblio.univ-antananarivo.mg/pdfs/rakotonirinaFenohasina_ESPA_Lic_18.pdf> |
| MG-RHO | Rakotonirina H. O., appartements, 2016 | <https://www.mcours.net/cours/pdf/kha/khacoursclic1252.pdf> |
| MG-VTN | Andriatsialefitra, gymnase, Vontovorona, 2006 | <https://www.mcours.net/fra9/fra9llailrpp670.pdf> |
| MG-WCS | WCS, appel d’offres, école d’Ambavala, 2021 | <https://madagascar.wcs.org/Portals/120/TDRs/DAO/DAO%20WCS%20EPP%20Ambavala%20V1_28-10-2021%20ok.pdf> |

Le site de la bibliothèque universitaire ne répondait pas lors du contrôle : les valeurs viennent des copies
PDF locales, les adresses sont celles relevées précédemment. Les sources des fichiers `a_verifier_*` et des
délais (Cour des comptes, JICA, etc.) sont dans leur colonne `url`.
Prix de presse, à relire dans l'article : <https://fr.allafrica.com/stories/202506190511.html>,
<https://fr.allafrica.com/stories/202602170307.html>, <https://fr.allafrica.com/stories/202605020084.html>.

## Listes de marchés de travaux de l'ARMP

Copies de Web Archive : les adresses d'origine ne sont plus accessibles.

| Année | Lignes retenues | Adresse |
|---|---|---|
| 2008 | 23 | <https://web.archive.org/web/20240525162654id_/http://armp.mg/site/base_ARMP/files/Marches2008_MarchesUnik_Travaux.pdf> |
| 2010 | 93 | <https://web.archive.org/web/20230609145208id_/http://armp.mg/site/base_ARMP/files/Marche_TVX_2010.pdf> |
| 2011 | 310 | <https://web.archive.org/web/20240612223708id_/http://armp.mg/site/base_ARMP/files/Marches_TVX_2011.pdf> |
| 2012 | 111 | <https://web.archive.org/web/20241010101932id_/http://armp.mg/site/base_ARMP/files/Marches_TVX_2012.pdf> |
| 2013 | 74 | <https://web.archive.org/web/20240718234145id_/http://armp.mg/site/base_ARMP/files/Marches_TVX_2013.pdf> |
| 2014 | 149 | <https://web.archive.org/web/20241204054342id_/http://www.armp.mg/site/base_ARMP/files/Marches_TVX_2014.pdf> |
| 2015 | 96 | <https://web.archive.org/web/20240625224508id_/http://armp.mg/site/base_ARMP/files/Marches_TVX_2015.pdf> |
| 2016 | 125 | <https://web.archive.org/web/20241213114115id_/http://www.armp.mg/site/base_ARMP/files/Marches_TVX_2016.pdf> |
| 2017 | 183 | <https://web.archive.org/web/20241213114307id_/http://www.armp.mg/site/base_ARMP/files/Marches_TVX_2017.pdf> |
| 2018 | 265 | <https://web.archive.org/web/20241204054540id_/http://www.armp.mg/site/base_ARMP/files/Marches_TVX_2018.pdf> |
| 2019 | 261 | <https://web.archive.org/web/20230609144832id_/http://armp.mg/site/base_ARMP/files/Marches_TVX_2019.pdf> |
| 2020 | 345 | <https://web.archive.org/web/20241204055929id_/http://www.armp.mg/site/base_ARMP/files/Marches_TVX_2020.pdf> |
| 2022 | 222 | <https://web.archive.org/web/20250215054221id_/http://www.armp.mg/site/base_ARMP/files/Marches_TVX_2022.pdf> |
| 2024 | 75 | <https://web.archive.org/web/20260308132646id_/http://www.armp.mg/site/files/stat/2024/MARCHE%202024%20TVX.pdf> |

Manquent 2009, 2021 (fichier tronqué), 2023 (sans montant) et 2025. Sont écartés : réhabilitations, extensions,
achèvements, études, fournitures, clôtures, doublons et montants sous 5 millions d'ariary.

## Correction du 29/12/2026

`reel_materiaux_par_unite.csv`, SD024 (MG-ANR) : la désignation « béton 400 kg/m³ » devient « chape 400 kg/m³ », comme dans le
tableau 83 du mémoire. SD025 (même projet) est gardé dans la table mais écarté du calage : 0,01 m³ de sable pour 1 m² d'enduit
de 1,5 cm.

"""Projets malgaches réels lus dans des mémoires de fin d'études (ESPA, Université d'Antananarivo).

Chaque valeur est recopiée du devis quantitatif et estimatif (DQE) du mémoire cité, avec le code de sa ligne.
Les mémoires ont été téléchargés depuis mcours.net le 06/12/2026 et depuis la bibliothèque numérique de
l'Université d'Antananarivo le 08/12/2026 (MLdata/memoires_mada/, non versionné). Le mémoire MG-RBJ a été ajouté
le 09/12/2026 depuis un PDF fourni par l'utilisateur (récupéré sur ilide.info, page exacte non conservée) ; MG-WEB1 et
MG-WEB2 viennent de la fiche MLdata/documentaire_a_verifier.csv fournie par l'utilisateur (mémoires Scribd), reprise
telle quelle à sa demande, sans relecture des PDF.
"""

from __future__ import annotations

import pandas as pd

MCOURS = "https://www.mcours.net"
BIBLIO_UA = "https://biblio.univ-antananarivo.mg/pdfs"
ILIDE = "https://ilide.info"
WORLD_BANK_CPI = "https://api.worldbank.org/v2/country/MDG/indicator/FP.CPI.TOTL.ZG (lu le 06/12/2026 et le 09/12/2026 pour 2007–2009, mise à jour 11/11/2026)"

# Inflation des prix à la consommation, Madagascar, % annuel (Banque mondiale, FP.CPI.TOTL.ZG).
CPI_INFLATION: dict[int, float] = {
    2007: 10.2880, 2008: 9.2965, 2009: 8.9542,
    2010: 9.2473, 2011: 9.4825, 2012: 5.7138, 2013: 5.8264, 2014: 6.0804, 2015: 7.4042, 2016: 6.0446, 2017: 8.5901,
    2018: 8.5980, 2019: 5.6253, 2020: 4.1946, 2021: 5.8109, 2022: 8.1606, 2023: 9.8743, 2024: 7.6134, 2025: 8.0505,
}


def cpi_factor(from_year: int, to_year: int) -> float:
    """Multiplicateur des prix entre deux années (fin d'année), par l'inflation de la Banque mondiale."""
    lo, hi = sorted((int(from_year), int(to_year)))
    f = 1.0
    for year in range(lo + 1, hi + 1):
        f *= 1 + CPI_INFLATION[year] / 100
    return f if to_year >= from_year else 1 / f


_P = [
    # id, ville, région, type, niveaux, surface m², base de la surface, année, durée (mois), coût TTC (Ar), coût/m² cité, référence, url
    ("MG-AMB", "Ambositra", "Amoron'i Mania", "maison individuelle (R+1 avec sous-sol)", 3, 315.57,
     "déduite : coût TTC ÷ coût au m² cité (424 026 Ar)", 2010, None, 133_811_836.0, 424_026.0,
     "ANDRIAMIRIJASOA Mbolatiana, « Construction d'un bâtiment R+1 avec sous-sol à usage d'habitation sis à Ambositra », mémoire, promotion 2010",
     f"{MCOURS}/fra8/fra8hamrp2525.pdf"),
    ("MG-ANK", "Ankadikely Ilafy", "Analamanga", "maison individuelle (R+2)", 3, 298.85,
     "surface habitable de tous les niveaux (citée)", None, None, 387_378_423.0, 1_296_230.0,
     "« Contribution à l'étude de construction d'une maison d'habitation R+2 sise à Ankadikely Ilafy », mémoire de fin d'études (année non indiquée)",
     f"{MCOURS}/fra8/fra8hamrp1718.pdf"),
    ("MG-ANR", "Antananarivo (Ankerana)", "Analamanga", "villa (R+2 avec sous-sol)", 4, 800.0,
     "déduite : coût TTC ÷ coût au m² bâti cité (954 538,52 Ar)", 2016, 27 * 7 / 30.4375, 763_630_816.92, 954_538.52,
     "RAKOTOHASIMBOLA Rémi, « Étude de construction d'une villa R+2 avec sous-sol à usage d'habitation sis à Ankerana », ESPA BTP, promotion 2016 ; planning : 27 semaines",
     f"{MCOURS}/fra19/fra19rapham997.pdf"),
    ("MG-IVA", "Antananarivo (Ivandry)", "Analamanga", "immeuble d'habitation (R+3)", 4, 741.61,
     "déduite : coût TTC ÷ coût au m² bâti cité (1 208 369,33 Ar)", 2015, None, 896_125_248.10, 1_208_369.33,
     "« Contribution à l'étude d'un immeuble d'habitation R+3 sis à Ivandry », mémoire, ESPA, promotion 2015",
     f"{MCOURS}/fra19/fra19rapham1002.pdf"),
    ("MG-AMT", "Antananarivo (Ambatomena)", "Analamanga", "immeuble à usage multiple (R+4)", 5, 1098.28,
     "déduite : coût TTC ÷ montant par m² cité (600 000 Ar ; base HT ou TTC non précisée)", 2011, None, 658_969_046.0, 600_000.0,
     "« Contribution à l'étude d'un immeuble à usage multiple R+4 sis à Ambatomena », mémoire, promotion 2011",
     f"{MCOURS}/fra18/fra18meeyrp250.pdf"),
    ("MG-FID", "Antananarivo (Ivandry)", "Analamanga", "immeuble d'appartements (R+3)", 4, 1345.12,
     "déduite : surface bâtie citée (336,28 m²) × 4 niveaux identiques (8 appartements identiques, deux par niveau)", 2017, 15.0,
     1_618_649_756.0, None,
     "FIDINIAINA Manampihanitra Pierre Xavier, « Étude de la construction d'un bâtiment R+3 à usage d'appartement sis à Ivandry », "
     "mémoire de licence, ESPA BTP, promotion 2017 (soutenu le 10/11/2018) ; délai d'exécution estimé : 15 mois",
     f"{BIBLIO_UA}/fidiniainaManampihanitraPX_ESPA_Lic_18.pdf"),
    ("MG-VTB", "Vatomandry", "Atsinanana", "maison individuelle en bois (RDC, prototype de logement social)", 1, 36.28,
     "emprise au sol citée (un seul niveau ; surface habitable 34,20 m²)", 2006, None, 2_010_352.0, None,
     "RAFENOMANJATO Heritiana, « Contribution au programme de logements sociaux – cas de la commune urbaine de Vatomandry », "
     "mémoire d'ingénieur, ESPA BTP, promotion 2006 ; devis « tout taxe compris », fournitures + main-d'œuvre + marge de 15 %",
     f"{BIBLIO_UA}/rafenomanjatoheritiana_espa_ing_07.pdf"),
    ("MG-VTP", "Vatomandry", "Atsinanana", "maison individuelle en parpaings (RDC, prototype de logement social)", 1, 30.80,
     "emprise au sol citée (un seul niveau ; surface habitable 22,60 m²)", 2006, None, 6_609_438.0, None,
     "RAFENOMANJATO Heritiana, « Contribution au programme de logements sociaux – cas de la commune urbaine de Vatomandry », "
     "mémoire d'ingénieur, ESPA BTP, promotion 2006 ; montant TTC (TVA de 18 %)",
     f"{BIBLIO_UA}/rafenomanjatoheritiana_espa_ing_07.pdf"),
    ("MG-RBJ", "Antananarivo (Ivandry)", "Analamanga", "bâtiment à usage de bureaux (R+2)", 3, 2821.57,
     "déduite : coût TTC ÷ coût au m² bâti cité (922 016,71 Ar) ; pièces des trois niveaux : 2 735,57 m² (tableaux 8 à 10)",
     2015, None, 2_601_534_676.35, 922_016.71,
     "RABENJANAHARY Andrianjato Ludget, « Projet de construction d'un bâtiment R+2 à usage de bureau sis à Ivandry », "
     "mémoire de licence professionnelle, ESPA BTP, promotion 2015 (soutenu le 16/07/2016) ; DQE tableau 77, récapitulatif "
     "tableau 78 p. 126 : HT 2 167 945 563,63 Ar + TVA 20 % ; PDF récupéré sur ilide.info (page exacte non conservée)",
     ILIDE),
    ("MG-WEB1", "Analamahitsy", "Analamanga", "habitation (R+1)", 2, 233.28,
     "déduite : surface de la fiche (116,64 m², « probablement emprise ») × 2 niveaux ; non revérifiée", 2022, None,
     213_669_948.0, None,
     "Mémoire « Version finale avec plan » (Scribd 885771715), tableau 55 p. 110, d'après la fiche "
     "documentaire_a_verifier.csv (WEB-MG-001 : « incohérences des lots ») ; repris sans relecture à la demande de l'utilisateur",
     "https://fr.scribd.com/document/885771715/Version-Final-Avec-Plan-250630-110554"),
    ("MG-WEB2", "Ambohijafy Fenoarivo", "Analamanga", "habitation (R+1)", 2, 330.0,
     "déduite : emprise de la fiche (165 m², p. 13) × 2 niveaux ; non revérifiée", 2023, None, 461_896_946.64, None,
     "Mémoire L3 2022-2023 RAKAvoFenEva (Scribd 890466787), tableau 75 p. 130, d'après la fiche "
     "documentaire_a_verifier.csv (WEB-MG-002 : « vérifier arithmétique ») ; repris sans relecture à la demande de l'utilisateur",
     "https://fr.scribd.com/document/890466787/Memoire-L3-2022-2023-RAKAvoFenEva"),
]
MADA_PROJECTS = pd.DataFrame(
    _P,
    columns=["project_id", "city", "region", "building_type", "num_floors", "surface_m2", "surface_basis", "year",
             "duration_months", "cost_ttc_mga", "cost_per_m2_cited", "reference", "source_url"],
)
MADA_PROJECTS["provenance"] = "mada_these"

# Lignes de DQE : (projet, code DQE, désignation du mémoire, sous-catégorie et article canoniques, unité, quantité, PU Ar, montant Ar)
_I = [
    ("MG-AMB", "2.02", "Fouilles sous semelles", "Earthwork", "Excavation", "cum", 8.60, 7_000, 60_480.00),
    ("MG-AMB", "3.02", "Béton dosé à 350 kg (infrastructure)", "Concrete", "RCC M25 for footings", "cum", 13.60, 340_000, 4_635_968.00),
    ("MG-AMB", "3.03", "Coffrage en bois (infrastructure)", "Formwork", "Coffrage bois", "sqm", 126.60, 26_000, 3_292_640.00),
    ("MG-AMB", "3.04", "Armature (infrastructure)", "Reinforcement", "TMT steel", "kg", 586.40, 20_000, 11_728_000.00),
    ("MG-AMB", "4.01", "Béton dosé à 350 kg (superstructure)", "Concrete", "RCC M25 for slabs/beams", "cum", 32.60, 340_000, 11_100_034.40),
    ("MG-AMB", "4.02", "Armature (superstructure)", "Reinforcement", "TMT steel", "kg", 1421.30, 20_000, 28_426_400.00),
    ("MG-AMB", "4.03", "Coffrage en bois (superstructure)", "Formwork", "Coffrage bois", "sqm", 287.50, 26_000, 7_474_376.00),
    ("MG-AMB", "4.04", "Maçonnerie de brique", "Masonry", "Brickwork (briques artisanales)", "sqm", 343.40, 20_000, 6_867_200.00),
    ("MG-AMB", "6.02", "Couverture en tôles", "Roofing", "Tôle", "sqm", 88.00, 16_000, 1_407_040.00),
    ("MG-AMB", "7.02", "Carrelage", "Flooring", "Vitrified tile (carreaux grès cérame)", "sqm", 228.00, 40_000, 9_105_600.00),
    ("MG-AMB", "10.06", "Point lumineux", "Sockets and Switches", "Modular switch (point lumineux)", "nos", 34.00, 6_000, 204_000.00),
    ("MG-ANK", "2-02", "Fouille rigole ou en tranchée", "Earthwork", "Excavation", "cum", 57.27, 3_686, 211_111.13),
    ("MG-ANK", "2-03", "Remblai", "Earthwork", "Backfilling", "cum", 27.55, 11_000, 303_019.81),
    ("MG-ANK", "4-01", "Béton ordinaire dosé à 200 kg de CEM I", "Concrete", "PCC (béton ordinaire)", "cum", 2.20, 297_216, 654_190.99),
    ("MG-ANK", "4-03", "Béton armé dosé à 350 kg de CEM I (infrastructure)", "Concrete", "RCC M25 for footings", "cum", 12.46, 440_973, 5_496_397.72),
    ("MG-ANK", "4-04", "Coffrage en bois (infrastructure)", "Formwork", "Coffrage bois", "sqm", 92.61, 12_132, 1_123_483.86),
    ("MG-ANK", "4-05", "Armature de béton (infrastructure)", "Reinforcement", "TMT steel", "kg", 1308.75, 5_715, 7_479_484.82),
    ("MG-ANK", "4-08", "Béton de forme dosé à 250 kg", "Concrete", "PCC (béton de forme)", "cum", 7.28, 351_900, 2_560_776.30),
    ("MG-ANK", "5-01", "Béton armé dosé à 350 kg de CEM I (superstructure)", "Concrete", "RCC M25 for slabs/beams", "cum", 65.30, 440_973, 28_795_536.90),
    ("MG-ANK", "5-02", "Armature de béton (superstructure)", "Reinforcement", "TMT steel", "kg", 6856.50, 5_715, 39_184_897.50),
    ("MG-ANK", "5-03", "Coffrage en bois (superstructure)", "Formwork", "Coffrage bois", "sqm", 578.93, 12_132, 7_023_521.98),
    ("MG-ANK", "5-06", "Maçonnerie de brique, épaisseur 0,22", "Masonry", "Brickwork (briques artisanales 22 cm)", "sqm", 394.58, 21_108, 8_328_794.70),
    ("MG-ANK", "5-07", "Maçonnerie de brique, épaisseur 0,11 (cloisons)", "Masonry", "Brickwork (briques artisanales 11 cm)", "sqm", 66.88, 11_449, 765_735.36),
    ("MG-ANK", "6-01", "Enduit au mortier de ciment", "Plastering", "Internal cement plaster (enduit)", "sqm", 1101.71, 7_100, 7_822_153.85),
    ("MG-ANK", "7-01", "Carrelage de sol en grès cérame 20x20", "Flooring", "Vitrified tile (grès cérame)", "sqm", 152.80, 45_000, 6_875_887.50),
    ("MG-ANK", "7-05", "Carreaux de faïence murale", "Flooring", "Vitrified tile (faïence)", "sqm", 42.95, 48_000, 2_061_600.00),
    ("MG-ANK", "8-03", "Couverture en tôle Galvabac 50/100e", "Roofing", "Tôle", "sqm", 152.40, 41_500, 6_324_600.00),
    ("MG-ANK", "9-02", "Peinture acrylique pour intérieur", "Painting", "Interior emulsion (acrylique)", "sqm", 960.34, 5_200, 4_993_759.21),
    ("MG-ANK", "9-03", "Peinture vinylique pour extérieur", "Painting", "Exterior weatherproof (vinylique)", "sqm", 513.40, 5_200, 2_669_690.71),
    ("MG-ANK", "9-04", "Peinture à l'huile (murs)", "Painting", "Interior emulsion (huile)", "sqm", 376.56, 11_500, 4_330_399.75),
    ("MG-ANK", "12-7", "Prise de courant 10/16 A", "Sockets and Switches", "Modular switch (prise)", "nos", 29.00, 6_000, 174_000.00),
    ("MG-ANR", "2-3", "Fouille en excavation", "Earthwork", "Excavation", "cum", 55.0, 3_100, 170_500.00),
    ("MG-ANR", "2-4", "Fouille en rigole", "Earthwork", "Excavation", "cum", 200.0, 1_350, 270_000.00),
    ("MG-ANR", "2-5", "Remblai", "Earthwork", "Backfilling", "cum", 100.0, 1_250, 125_000.00),
    ("MG-ANR", "3-1", "Béton de propreté", "Concrete", "PCC (béton de propreté)", "cum", 6.5, 232_367.33, 1_510_387.67),
    ("MG-ANR", "3-2", "Béton de forme", "Concrete", "PCC (béton de forme)", "cum", 12.5, 321_048, 4_013_100.00),
    ("MG-ANR", "3-3", "Béton dosé à 350 kg/m³ (infrastructure)", "Concrete", "RCC M25 for footings", "cum", 95.0, 457_919.67, 43_502_368.33),
    ("MG-ANR", "3-4", "Armatures (infrastructure)", "Reinforcement", "TMT steel", "kg", 4000.0, 9_765.75, 39_063_000.00),
    ("MG-ANR", "3-5", "Coffrage (infrastructure)", "Formwork", "Coffrage bois", "sqm", 429.0, 21_025, 9_019_725.00),
    ("MG-ANR", "4-1", "Béton dosé à 250 kg/m³ (superstructure)", "Concrete", "PCC (béton dosé à 250)", "cum", 9.5, 281_590, 2_675_105.00),
    ("MG-ANR", "4-2", "Béton dosé à 350 kg/m³ (superstructure)", "Concrete", "RCC M25 for slabs/beams", "cum", 450.0, 457_919.67, 206_063_850.00),
    ("MG-ANR", "4-3", "Armatures (superstructure)", "Reinforcement", "TMT steel", "kg", 2250.0, 9_765.75, 21_972_937.50),
    ("MG-ANR", "4-4", "Coffrage (superstructure)", "Formwork", "Coffrage bois", "sqm", 1950.0, 21_025, 40_998_750.00),
    ("MG-ANR", "5-1", "Maçonnerie de briques", "Masonry", "Brickwork (briques)", "sqm", 850.0, 27_220.85, 23_137_722.50),
    ("MG-ANR", "5-3", "Enduit au mortier de ciment dosé à 300 kg/m³", "Plastering", "Internal cement plaster (enduit)", "sqm", 1829.04, 10_084.75, 18_445_411.14),
    ("MG-ANR", "6-2", "Tôle profil BAC", "Roofing", "Tôle", "sqm", 195.0, 28_600, 5_577_000.00),
    ("MG-ANR", "8-2", "Carreaux de sol 30x30", "Flooring", "Vitrified tile (carreaux 30x30)", "sqm", 350.0, 41_200, 14_420_000.00),
    ("MG-ANR", "8-4", "Carreaux de faïence 15x15 et 30x15", "Flooring", "Vitrified tile (faïence)", "sqm", 223.0, 39_600, 8_830_800.00),
    ("MG-ANR", "13-4", "Prise 2P+T", "Sockets and Switches", "Modular switch (prise)", "nos", 58.0, 33_200, 1_925_600.00),
    ("MG-ANR", "13-5", "Point lumineux", "Sockets and Switches", "Modular switch (point lumineux)", "nos", 55.0, 54_000, 2_970_000.00),
    ("MG-FID", "2-02", "Fouille en rigole ou en tranchée", "Earthwork", "Excavation", "cum", 200.0, 23_600, 4_720_000.00),
    ("MG-FID", "2-03", "Fouille en excavation", "Earthwork", "Excavation", "cum", 107.0, 55_000, 5_885_000.00),
    ("MG-FID", "3-01", "Béton de propreté dosé à 150 kg/m³", "Concrete", "PCC (béton de propreté)", "cum", 7.854, 246_276.92, 1_940_723.40),
    ("MG-FID", "3-04", "Armature en acier (infrastructure)", "Reinforcement", "TMT steel", "kg", 5268.04, 7_339.60, 38_983_496.00),
    ("MG-FID", "4-03", "Armature en acier (superstructure)", "Reinforcement", "TMT steel", "kg", 7124.53, 7_339.60, 52_721_522.00),
    ("MG-FID", "5-02", "Enduit au mortier de ciment", "Plastering", "Internal cement plaster (enduit)", "sqm", 11573.59, 13_306.61, 154_005_259.00),
    ("MG-FID", "6-02", "Peinture acrylique pour intérieur", "Painting", "Interior emulsion (acrylique)", "sqm", 4264.0, 9_000, 38_376_000.00),
    ("MG-FID", "6-03", "Peinture vinylique pour extérieur", "Painting", "Exterior weatherproof (vinylique)", "sqm", 6600.0, 9_850, 65_010_000.00),
    ("MG-FID", "7-01", "Carreaux de faïence murale", "Flooring", "Vitrified tile (faïence)", "sqm", 1166.94, 101_200, 118_094_328.00),
    ("MG-FID", "7-02", "Carreaux de céramique sol", "Flooring", "Vitrified tile (céramique)", "sqm", 1956.0, 99_000, 193_644_000.00),
    ("MG-FID", "8-01", "Coffrage en bois (dalle de toiture)", "Formwork", "Coffrage bois", "sqm", 579.97, 10_300, 5_973_681.00),
    ("MG-FID", "8-02", "Béton armé dosé à 350 kg/m³ (dalle de toiture)", "Concrete", "RCC M25 for slabs/beams", "cum", 82.85, 481_113.24, 39_860_232.00),
    ("MG-FID", "8-4-03", "Armature en acier (dalle de toiture ; code « 4-03 » repris dans la section 8 du mémoire)", "Reinforcement", "TMT steel", "kg", 4142.63, 7_400, 30_655_462.00),
    ("MG-FID", "8-05", "Étanchéité sur terrasse", "Roofing", "RCC roof slab (étanchéité sur terrasse)", "sqm", 552.35, 30_000, 16_570_500.00),
    ("MG-FID", "8-06", "Descente d'eaux pluviales en PVC", "Drainage", "PVC SWR pipe (descente EP)", "meter", 175.0, 18_750, 3_281_250.00),
    ("MG-FID", "11-04", "Point lumineux à simple allumage", "Sockets and Switches", "Modular switch (point lumineux)", "nos", 54.0, 72_000, 3_888_000.00),
    ("MG-FID", "11-05", "Point lumineux à double allumage", "Sockets and Switches", "Modular switch (point lumineux)", "nos", 28.0, 108_000, 3_024_000.00),
    ("MG-FID", "11-06", "Prise de courant", "Sockets and Switches", "Modular switch (prise)", "nos", 164.0, 42_000, 6_888_000.00),
    ("MG-FID", "12-01", "Tuyau de chute pour EV et EU", "Drainage", "PVC SWR pipe (chute EV/EU)", "meter", 156.0, 14_000, 2_184_000.00),
    ("MG-VTB", "1.4", "Plot en béton ordinaire dosé à 300 kg/m³", "Concrete", "PCC (plots de fondation)", "cum", 1.64, 100_000, 164_032.00),
    ("MG-VTP", "1.01", "Fouille en rigole", "Earthwork", "Excavation", "cum", 3.36, 11_700, 39_312.00),
    ("MG-VTP", "1.02", "Remblai d'ouvrage avec reprise", "Earthwork", "Backfilling", "cum", 4.12, 2_430, 10_012.00),
    ("MG-VTP", "2.01", "Béton de propreté dosé à 150 kg/m³", "Concrete", "PCC (béton de propreté)", "cum", 0.33, 210_600, 68_866.00),
    ("MG-VTP", "2.04", "Béton dosé à 250 kg/m³ (infrastructure)", "Concrete", "PCC (béton dosé à 250)", "cum", 1.54, 235_400, 362_516.00),
    ("MG-VTP", "3.03", "Enduit dosé à 350 kg/m³", "Plastering", "Internal cement plaster (enduit)", "sqm", 115.92, 6_258, 725_427.00),
    ("MG-VTP", "4.02", "Couverture en TOG 63/100e", "Roofing", "Tôle", "sqm", 30.4, 7_296, 221_798.00),
    ("MG-VTP", "5.02", "Peinture plastique à l'eau en deux couches", "Painting", "Interior emulsion (plastique)", "sqm", 115.92, 1_402, 162_520.00),
    ("MG-RBJ", "II-2", "Fouille en excavation", "Earthwork", "Excavation", "cum", 230.04, 15_030.60, 3_457_639.22),
    ("MG-RBJ", "II-3", "Remblai", "Earthwork", "Backfilling", "cum", 265.0, 3_482.14, 922_766.04),
    ("MG-RBJ", "III-2", "Béton de propreté dosé à 150 kg/m³", "Concrete", "PCC (béton de propreté)", "cum", 16.10, 260_004, 4_186_792.41),
    ("MG-RBJ", "III-3", "Béton dosé à 350 kg/m³ (infrastructure)", "Concrete", "RCC M25 for footings (béton 350)", "cum", 66.98, 425_256, 28_483_764.68),
    ("MG-RBJ", "III-4", "Acier HA TOR (infrastructure)", "Reinforcement", "TMT steel", "kg", 4688.62, 7_976.57, 37_399_107.47),
    ("MG-RBJ", "III-5", "Coffrage en bois (infrastructure)", "Formwork", "Coffrage bois", "sqm", 302.46, 39_621, 11_983_767.66),
    ("MG-RBJ", "IV-2", "Béton dosé à 350 kg/m³ (superstructure)", "Concrete", "RCC M25 for slabs/beams (béton 350)", "cum", 739.76, 425_256, 314_587_848.98),
    ("MG-RBJ", "IV-3", "Acier à haute adhérence (superstructure)", "Reinforcement", "TMT steel", "kg", 51783.28, 7_976.57, 413_053_011.26),
    ("MG-RBJ", "IV-4", "Coffrage en bois (superstructure)", "Formwork", "Coffrage bois", "sqm", 4032.71, 39_621, 159_779_987.06),
    ("MG-RBJ", "IV-11-1", "Enduit au mortier de ciment dosé à 300 kg/m³", "Plastering", "Internal cement plaster (enduit)", "sqm", 5038.92, 11_914.50, 60_036_212.34),
    ("MG-RBJ", "IV-12-2", "Étanchéité multicouche", "Roofing", "RCC roof slab (étanchéité multicouche)", "sqm", 914.0, 19_950, 18_234_300.00),
    ("MG-RBJ", "IV-12-4", "Descente d'eaux pluviales en PVC", "Drainage", "PVC SWR pipe (descente EP)", "meter", 27.0, 15_590, 420_930.00),
    ("MG-RBJ", "V-2", "Carreau en grès émaillé 30x30", "Flooring", "Vitrified tile (grès émaillé)", "sqm", 138.27, 38_900, 5_378_703.00),
    ("MG-RBJ", "VI-2", "Peinture acrylique intérieure", "Painting", "Interior emulsion (acrylique)", "sqm", 3899.0, 18_750, 73_106_250.00),
    ("MG-RBJ", "VI-3", "Peinture acrylique extérieure", "Painting", "Exterior weatherproof (acrylique)", "sqm", 3898.0, 11_500, 44_827_000.00),
    ("MG-RBJ", "IX-2", "Point lumineux à simple allumage", "Sockets and Switches", "Modular switch (point lumineux)", "nos", 245.0, 40_000, 9_800_000.00),
    ("MG-RBJ", "IX-3", "Point lumineux à double allumage", "Sockets and Switches", "Modular switch (point lumineux)", "nos", 13.0, 45_000, 585_000.00),
    ("MG-RBJ", "IX-4", "Prise de courant 2P+T", "Sockets and Switches", "Modular switch (prise)", "nos", 245.0, 40_000, 9_800_000.00),
    ("MG-RBJ", "X-1", "Canalisation pour évacuation des EV et EU", "Drainage", "PVC SWR pipe (EV/EU)", "meter", 120.0, 75_000, 9_000_000.00),
]
MADA_ITEMS = pd.DataFrame(
    _I, columns=["project_id", "dqe_code", "designation", "sub_category", "item_name", "unit", "quantity", "rate_mga", "amount_mga"]
)

# Lignes lues mais non retenues, et pourquoi (reprises dans le classeur).
MADA_EXCLUSIONS = pd.DataFrame(
    [
        ("MG-ANK", "3-01 à 3-03", "Maçonnerie, béton et armatures de la clôture", "Hors bâtiment"),
        ("MG-ANK", "3-03", "Armature exprimée en m³ (367,89)", "Unité incohérente ; ligne de clôture, exclue"),
        ("MG-ANK", "9-05", "Peinture à l'huile satinée (menuiseries)", "Pas une surface murale"),
        ("MG-AMB", "12.02 à 12.04", "Peintures exprimées en kg", "Unité de consommation, pas de surface : non convertible sans hypothèse"),
        ("MG-ANR", "15-2 à 15-4", "Peintures", "Lignes illisibles dans le PDF (quantité et montant incohérents)"),
        ("MG-ANR", "16-xx", "Aménagements extérieurs et clôture", "Hors bâtiment"),
        ("MG-IVA, MG-AMT", "—", "DQE détaillé", "Tableaux non extractibles proprement : seuls le coût total et la surface sont repris"),
        ("Zonguldak (Turquie)", "—", "BoQ_Residential_Building_Zonguldak.xlsx", "Immeuble à deux sous-sols, plus de 5 niveaux (règle C03)"),
        ("MG-FID", "3-02, 4-01", "Béton dosé à 350 kg/m³ (infrastructure 80 m³, superstructure 103 m³)", "Montant ≠ quantité × PU dans le mémoire (écart ≈ 3 %) : ligne non reprise, le coût total TTC l'est"),
        ("MG-FID", "3-03, 4-02", "Coffrage en bois (244,8 m² et 1 450 m²)", "Montant ≠ quantité × PU dans le mémoire (écart 70 % et 66 %) : non reprise"),
        ("MG-FID", "4-04", "Maçonnerie de parpaing (1 200 m²)", "Aucun barème de parpaing dans le catalogue des tâches (T04 : brique ou bloc AAC)"),
        ("MG-FID", "3-05, 4-05, 5-01", "Dallage, plancher à hourdis, chape", "Ouvrages sans tâche T01–T12 correspondante"),
        ("MG-FID", "2-04", "Déblais (1 020 m³)", "Évacuation des terres, pas une fouille"),
        ("MG-FID", "5-02", "Enduit (11 573,59 m², soit 8,6 m² par m² bâti)", "Repris tel quel ; quantité élevée par rapport aux autres mémoires (2,3 à 3,7 m²/m²)"),
        ("MG-VTB", "I à V sauf 1.4", "Ossature, murs, charpente, plancher et menuiseries en bois", "Aucune tâche T01–T12 pour la construction bois ; le coût total TTC est repris"),
        ("MG-VTP", "2.02, 2.03, 3.01", "Hérissonnage, maçonnerie de moellons, maçonnerie de parpaings", "Aucun barème correspondant dans le catalogue des tâches"),
        ("MG-VTP", "—", "Libellé « TVA de vingt pour cent (18 %) »", "Le montant de TVA (1 008 219 Ar) vaut 18 % du HT : TTC repris tel quel"),
        ("MG-RBJ", "II-1, III-1, III-6 à III-8, IV-1, IV-5 à IV-10, IV-11-2, IV-12-1, IV-12-3, V-1, VII, VIII, IX-1, IX-5 à IX-11, X-2 à X-4",
         "Décapage, film polyane, hérissonnage, béton ordinaire, parpaing, hourdis, mezzanine, plâtre, gravier, parquet, menuiseries, sanitaires, réseaux",
         "Aucune tâche T01–T12 ou aucun barème correspondant"),
        ("MG-RBJ", "VI (sous-total)", "Sous-total peinture 28 929 250 Ar alors que ses lignes font 118 583 250 Ar",
         "Incohérence du mémoire ; lignes VI-2 et VI-3 reprises (quantité × PU = montant), total TTC repris tel qu'écrit"),
        ("MG-RBJ", "VIII-2-7", "Porte savon : 8 × 10 000 ≠ 8 324 000 Ar", "Montant ≠ quantité × PU dans le mémoire"),
        ("MG-RBJ", "X", "Assainissement (15 496 000 Ar)", "Absent du récapitulatif : le total TTC du mémoire ne le contient pas"),
        ("RANDRIANAINA Sitrakiniavo (ESPA, 2024)", "—", "Immeuble R+5 pour une galerie à Montélier (France)",
         "Hors Madagascar, hors logement, plus de 5 niveaux (règle C03)"),
        ("WEB-MG-003, WEB-MG-004 (polymur.mg)", "—", "140 m² × 550 000 Ar ; 44,54 m² × 1 000 000 Ar",
         "Exemple et offre commerciale d'une page web, pas des chantiers ; niveaux absents pour WEB-MG-003"),
        ("WEB-MG-005, WEB-MG-006 (Scribd)", "—", "Bureaux et garderie ; immeuble R+5 avec comble",
         "Surface inconnue (cible au m² impossible), hors logement ou plus de 5 niveaux"),
        ("Ambatomirahavavy (R+1 mixte, ESPA Lic 2018)", "—", "Devis de 84 211 785 Ar", "Devis incomplet (ni terrassement ni fondations) et base HT/TTC non précisée : projet non repris"),
        ("Autres mémoires de MLdata/memoires_mada/pdf_2", "—", "Pont, route, gymnase, réseau d'eau, immeubles R+5 à R+9, sujets hors BTP", "Hors domaine (règle C03 : 5 niveaux au plus) ou sans devis de bâtiment"),
    ],
    columns=["projet", "code", "ligne", "motif"],
)


def mada_projects() -> pd.DataFrame:
    """Projets au format des sources corrigées (mêmes colonnes que `correct()`), coût en Ariary direct."""
    p = MADA_PROJECTS
    start = p.year.map(lambda y: f"{int(y)}-01-01" if pd.notna(y) else None)
    return pd.DataFrame(
        {
            "project_id": p.project_id,
            "building_type": p.building_type,
            "surface_m2": p.surface_m2,
            "num_floors": p.num_floors,
            "city": p.city,
            "state": p.region,
            "country": "Madagascar",
            "project_start_date": start,
            "estimated_duration_months": p.duration_months.astype(float),
            "cost_inr": float("nan"),
            "cost_inr_original": float("nan"),
            "cost_mga_direct": p.cost_ttc_mga,
            "provenance": "mada_these",
            "source_ref": p.reference + " — " + p.source_url,
            "donnee_synthetique": False,
            "duration_learnable": p.duration_months.notna(),
        }
    )


def mada_items() -> pd.DataFrame:
    """Lignes de DQE au format des lignes de métré corrigées (résidentielles, chiffrées)."""
    it = MADA_ITEMS
    return pd.DataFrame(
        {
            "item_id": it.project_id + "-" + it.dqe_code,
            "project_id": it.project_id,
            "sub_category": it.sub_category,
            "item_name": it.item_name,
            "designation_source": it.designation,
            "unit": it.unit,
            "quantity": it.quantity,
            "rate_mga": it.rate_mga,
            "amount_mga": it.amount_mga,
            "residential": True,
            "priced": True,
            "provenance": "mada_these",
        }
    )

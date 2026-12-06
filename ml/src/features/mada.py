"""Projets malgaches réels lus dans des mémoires de fin d'études (ESPA, Université d'Antananarivo).

Chaque valeur est recopiée du devis quantitatif et estimatif (DQE) du mémoire cité, avec le code de sa ligne.
Les mémoires ont été téléchargés depuis mcours.net le 06/12/2026 (MLdata/memoires_mada/, non versionné).
"""

from __future__ import annotations

import pandas as pd

MCOURS = "https://www.mcours.net"
WORLD_BANK_CPI = "https://api.worldbank.org/v2/country/MDG/indicator/FP.CPI.TOTL.ZG (lu le 06/12/2026, mise à jour 11/11/2026)"

# Inflation des prix à la consommation, Madagascar, % annuel (Banque mondiale, FP.CPI.TOTL.ZG).
CPI_INFLATION: dict[int, float] = {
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

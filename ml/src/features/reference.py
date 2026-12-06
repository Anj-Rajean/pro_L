"""Coefficients de référence (main-d'œuvre, matériaux, change), chacun avec sa source publique.

Source principale : barème officiel « Analytical Rates for Building Works 2021 » (APSR 2021) du
Public Works Department de l'Arunachal Pradesh (Inde). C'est la même origine géographique que les
métrés, donc les coefficients restent cohérents avec eux. Le code de l'article du barème figure
dans `reference` ; les quantités sont recopiées telles qu'imprimées.
"""

from __future__ import annotations

import pandas as pd

HOURS_PER_DAY = 8
PROVENANCES = frozenset({"public", "corrige", "derive", "synthetique", "source_publique", "source_publique_secondaire"})

APSR = "https://arunachalpwd.org/pdf/23022022/apsr_building-2021_analytical_rate.pdf"
DAR_EM = "https://uttarakhandaudit.uk.gov.in/files/DAR(EM)2016.pdf"
IS_10262 = "https://www.slideshare.net/slideshow/is-10262-2019-latest/250374487"
BFM = "https://www.banky-foibe.mg/"
RBI = "https://www.rbi.org.in/"
ISRAEL = "MLdata/Fully integrated construction planning.zip — Scheduling - truck cranes.xlsx, feuille « תתי מלאכות - טיח »"

# Change : BFM ne publie pas la roupie ; taux croisé par le dollar.
USD_MGA = 4607.06  # BFM, cours de référence USD du 02/12/2026
USD_INR = 93.0431  # RBI/FBIL, cours de référence du 04/12/2026, 13 h
INR_TO_MGA = USD_MGA / USD_INR
EXCHANGE = pd.DataFrame(
    [
        {"parametre": "USD_MGA", "valeur": USD_MGA, "date": "2026-12-02", "provenance": "source_publique_secondaire",
         "reference": "Banky Foiben'i Madagasikara, cours de référence USD (lu via l'index de recherche : le site BFM échoue à la vérification TLS)", "source": BFM},
        {"parametre": "USD_INR", "valeur": USD_INR, "date": "2026-12-04", "provenance": "source_publique",
         "reference": "Reserve Bank of India, reference rate INR / 1 USD (source FBIL), page d'accueil", "source": RBI},
        {"parametre": "INR_MGA", "valeur": INR_TO_MGA, "date": "2026-12-04", "provenance": "derive",
         "reference": "USD_MGA ÷ USD_INR (taux croisé ; 2 jours d'écart entre les deux cours)", "source": RBI},
    ]
)

# Surface de sous-face par m³ de dalle (APSR E0207 : 8,67 m² d'enduit de sous-face par m³) : sert à dériver le coffrage T06.
FORMWORK_M2_PER_M3 = 8.67

_R = "source_publique"
_S = "source_publique_secondaire"
_D = "derive"
_H = "synthetique"

# Jours de main-d'œuvre par unité de métré ; « crew » est une hypothèse d'équipe (aucune source pour une maison).
RATES = pd.DataFrame(
    [
        ("APSR-E0036", "T01", "m³", 9.2 / 28.34, 4, _R, "APSR 2021 E0036 — remblai : 3 belder + 6 coolie + 0,2 bhisti pour 28,34 m³"),
        ("APSR-E0027", "T02", "m³", 17.5 / 28.34, 4, _R, "APSR 2021 E0027 — fouilles en tranchées : 9 belder + 8 coolie + 0,5 bhisti pour 28,34 m³"),
        ("APSR-E0117", "T03", "m³", 1.91, 6, _R, "APSR 2021 E0117 — béton 1:4:8 : 0,9+0,6+0,27+0,05+0,05+0,04 j/m³"),
        ("APSR-E0136", "T03", "m³", 1.91, 6, _R, "APSR 2021 E0136 — béton M20 fondations : 0,9+0,6+0,27+0,05+0,05+0,04 j/m³"),
        ("APSR-E0207", "T03", "m³", 1.99 + 0.17, 6, _R, "APSR 2021 E0207 (béton E0137 : 1,99 j/m³) + 0,17 coolie — dalles et poutres M20"),
        ("APSR-E0241", "T05", "kg", 2.0 / 100, 2, _R, "APSR 2021 E0241 — armatures : 1 forgeron + 1 belder pour 100 kg"),
        ("APSR-E0226", "T06", "m²", 8.0 / 9, 2, _R, "APSR 2021 E0226 — coffrage de dalles : 4 charpentiers + 4 belder pour 9 m²"),
        ("APSR-E0289-230", "T04", "m²", 1.84 * 0.23, 3, _D, "APSR 2021 E0289 — maçonnerie 1:6 : 1,84 j/m³ × 0,23 m d'épaisseur"),
        ("APSR-E0289-200", "T04", "m²", 1.84 * 0.20, 3, _D, "APSR 2021 E0289 — 1,84 j/m³ × 0,20 m ; blocs AAC assimilés à la brique (approximation)"),
        ("APSR-E0904", "T09", "m²", 1.89 / 10, 2, _R, "APSR 2021 E0904 — enduit 12 mm 1:6 : 0,27 bhisti + 0,81 coolie + 0,81 maçon pour 10 m²"),
        ("APSR-E0904-20", "T09", "m²", 1.89 / 10, 2, _D, "APSR 2021 E0904 — main-d'œuvre du 12 mm reprise pour l'enduit extérieur 20 mm (approximation)"),
        ("APSR-E0792", "T07", "m²", 0.40, 2, _R, "APSR 2021 E0792 — carrelage grès cérame : 0,2 maçon + 0,2 belder qualifié par m²"),
        ("APSR-E1004", "T08", "m²", 1.08 / 10, 2, _R, "APSR 2021 E1004 — peinture émulsion 2 couches : 0,54 peintre + 0,54 coolie pour 10 m²"),
        ("APSR-E1464", "T11", "m", 1.65 / 10, 2, _R, "APSR 2021 E1464 — tube CPVC : 0,33 plombier + 0,66 aide + 0,66 belder pour 10 m"),
        ("APSR-E1464-SWR", "T11", "m", 1.65 / 10, 2, _D, "APSR 2021 E1464 (tube CPVC) appliqué à l'évacuation PVC SWR 110 mm (approximation)"),
        ("DAR-EM-POINT", "T10", "point", 0.20 + 0.10 + 0.005 + 0.30, 2, _S, "CPWD DAR (E&M) 2016, câblage d'un point : 0,20 électricien + 0,10 maçon + 0,005 peintre + 0,30 aide (lu via l'index de recherche, à confirmer)"),
        ("APSR-E0872", "T12", "m²", 5.58 / 30, 3, _R, "APSR 2021 E0872 — étanchéité de toiture : 2,16 peintre + 3,24 belder + 0,18 chef pour 30 m²"),
        ("APSR-E0872-TOLE", "T12", "m²", 5.58 / 30, 3, _D, "APSR 2021 E0872 (étanchéité de toiture) appliqué à une couverture en tôle des mémoires malgaches (approximation : aucun article tôle lu)"),
    ],
    columns=["rate_id", "task_code", "unit", "labour_days_per_unit", "crew", "provenance", "reference"],
)
RATES["source"] = RATES.rate_id.map(lambda r: DAR_EM if r.startswith("DAR") else APSR)
RATES["crew_provenance"] = _H
RATES["used"] = True

_CONCRETE_M20 = [("Ciment", 400.0), ("Sable", 0.43), ("Gravier", 0.57 + 0.28)]
_PCC = [("Ciment", 170.0), ("Sable", 0.47), ("Gravier", 0.65 + 0.24)]
_MORTAR_1_6 = {"Ciment": 250.0, "Sable": 1.07}  # APSR E0007, par m³ de mortier
_MORTAR_1_4 = {"Ciment": 380.0, "Sable": 1.07}  # APSR E0005, par m³ de mortier

_rows: list[tuple[str, str, float, str, str, str]] = []
for rid in ("APSR-E0136", "APSR-E0207"):
    ref = "APSR 2021 E0136/E0137 — béton M20 1:1,5:3 : 0,40 t ciment, 0,43 m³ sable, 0,57+0,28 m³ gravier par m³ ; appliqué au M25 du métré (approximation)"
    _rows += [(rid, m, q, _D, ref, APSR) for m, q in _CONCRETE_M20]
    _rows.append((rid, "Eau", 186.0, _S, "IS 10262:2019 tableau 4 — 186 L/m³ pour granulat 20 mm (à confirmer dans la norme)", IS_10262))
_rows += [("APSR-E0117", m, q, _R, "APSR 2021 E0117 — béton 1:4:8 : 0,17 t ciment, 0,47 m³ sable, 0,65+0,24 m³ gravier par m³", APSR) for m, q in _PCC]
_rows.append(("APSR-E0117", "Eau", 165.0, _S, "IS 10262:2019 tableau 4 — 165 L/m³ pour granulat 40 mm (à confirmer dans la norme)", IS_10262))
_rows.append(("APSR-E0241", "Acier", 1.05, _R, "APSR 2021 E0241 — 1,05 q d'acier pour 1 q posé (chutes incluses)", APSR))
_rows.append(("APSR-E0226", "Bois", 0.0568 / 9, _R, "APSR 2021 E0226 — planches 1,40 + 4,28 × 10 dm³ pour 9 m² de coffrage", APSR))
for rid, t in (("APSR-E0289-230", 0.23), ("APSR-E0289-200", 0.20)):
    ref = f"APSR 2021 E0289 — par m³ : 487 briques, 0,22 m³ de mortier 1:6 (E0007) ; × {t} m d'épaisseur"
    if rid.endswith("230"):
        _rows.append((rid, "Briques", 487 * t, _D, ref, APSR))
    _rows += [(rid, m, 0.22 * t * q, _D, ref, APSR) for m, q in _MORTAR_1_6.items()]
for rid, thick in (("APSR-E0904", 12), ("APSR-E0904-20", 20)):
    mortar = 0.0144 * thick / 12
    ref = f"APSR 2021 E0904 — 0,144 m³ de mortier 1:6 (E0007) pour 10 m² en 12 mm ; épaisseur {thick} mm"
    prov = _R if thick == 12 else _D
    _rows += [(rid, m, mortar * q, prov, ref, APSR) for m, q in _MORTAR_1_6.items()]
_rows.append(("APSR-E0792", "Carrelage", 1.025, _R, "APSR 2021 E0792 — 1,025 m² de carreaux par m² posé", APSR))
_rows.append(("APSR-E0792", "Ciment", 0.024 * _MORTAR_1_4["Ciment"] + 3.3, _R, "APSR 2021 E0792 — 0,024 m³ de mortier 1:4 (E0005 : 0,38 t/m³) + 3,3 kg de barbotine", APSR))
_rows.append(("APSR-E0792", "Sable", 0.024 * _MORTAR_1_4["Sable"], _R, "APSR 2021 E0792 — 0,024 m³ de mortier 1:4 (E0005 : 1,07 m³ de sable/m³)", APSR))
_rows.append(("APSR-E1004", "Peinture", 1.21 / 10, _R, "APSR 2021 E1004 — 1,21 L de peinture émulsion pour 10 m²", APSR))
_rows.append(("APSR-E0872", "Couverture", 33.0 / 30, _R, "APSR 2021 E0872 — 33 m² de feutre bitumé pour 30 m² de toiture", APSR))
_rows.append(("APSR-E0872-TOLE", "Couverture", 33.0 / 30, _D, "Recouvrement repris d'APSR 2021 E0872 (33 m² pour 30 m²) pour la tôle (approximation)", APSR))

CONSUMPTION = pd.DataFrame(_rows, columns=["rate_id", "material", "per_unit", "provenance", "reference", "source"])
CONSUMPTION["task_code"] = CONSUMPTION.rate_id.map(RATES.set_index("rate_id").task_code)

MATERIALS = pd.DataFrame(
    [
        ("Ciment", "kg", "sac de 50 kg"),
        ("Sable", "m³", "vrac"),
        ("Gravier", "m³", "vrac"),
        ("Acier", "kg", "barres de 12 m"),
        ("Briques", "unité", "palette"),
        ("Bois", "m³", "planches"),
        ("Carrelage", "m²", "carton"),
        ("Peinture", "L", "seau de 20 L"),
        ("Couverture", "m²", "rouleau"),
        ("Eau", "L", "réseau ou citerne"),
    ],
    columns=["material", "unit", "packaging"],
)
# Les pertes sont déjà incluses dans les coefficients APSR (acier 1,05 ; carrelage 1,025) : aucune perte ajoutée.
MATERIALS["waste_rate"] = 0.0
MATERIALS["waste_note"] = "pertes incluses dans les coefficients APSR 2021"


def plaster_comparison(plaster_rates: pd.DataFrame) -> dict[str, object]:
    """Ligne de comparaison tirée du classeur israélien : jours de main-d'œuvre par m² d'enduit complet."""
    hours = float((plaster_rates.crew / plaster_rates.rate_m2_per_hour).sum())
    return {
        "rate_id": "ISRAEL-ENDUIT",
        "task_code": "T09",
        "unit": "m²",
        "labour_days_per_unit": hours / HOURS_PER_DAY,
        "crew": int(plaster_rates.crew.max()),
        "provenance": "derive",
        "reference": "Classeur israélien, 6 sous-tâches d'enduit (échafaudage, 2 couches, finition) : Σ équipe ÷ rendement",
        "source": ISRAEL,
        "crew_provenance": "derive",
        "used": False,
    }

import json

import pytest

from extractors import cost_extractor, duration_extractor
from extractors.table_extractor import parse_text_lines, split_numbers
from extractors.task_extractor import task_for
from processing import validation
from processing.export import split_of
from processing.normalization import parse_number, to_base_quantity, to_mga
from processing.scoring import detect_country, score


@pytest.mark.parametrize("text,value", [
    ("1 618 649 756", 1618649756.0), ("1.618.649.756", 1618649756.0), ("12,5", 12.5),
    ("336.28", 336.28), ("269774959,4", 269774959.4), ("101 200,00", 101200.0), ("abc", None),
])
def test_parse_number(text, value):
    assert parse_number(text) == value


def test_split_numbers_choisit_le_decoupage_coherent():
    assert split_numbers("1166,94 101 200,00 118 094 328") == (1166.94, 101200.0, 118094328.0)
    assert split_numbers("3,00 1 750 000,00 5 250 000") == (3.0, 1750000.0, 5250000.0)


def test_split_numbers_refuse_une_ligne_incoherente():
    # quantité × PU très différent du montant : la ligne n'est pas retenue
    assert split_numbers("10,00 5 000,00 999 999") is None


def test_lignes_dqe_et_taches():
    page = ("5-02    Enduit au mortier de ciment      m² 11573,59   13 306,61    154 005 259\n"
            "4-05    Plancher à hourdis               m2 1512,00    130 893,34   197 910 730\n"
            "        SOUS-TOTAL 5                                               176 701 006\n")
    lines = parse_text_lines([page])
    assert [(l.code, l.unit) for l in lines] == [("5-02", "m2"), ("4-05", "m2")]
    assert task_for(lines[0].label, lines[0].unit) == ("T09", "Enduit")
    assert task_for(lines[1].label, lines[1].unit) is None  # pas de tâche IOLTY correspondante
    assert task_for("Fouille en rigole", "kg") is None        # unité incompatible


def test_extraction_cout_sans_invention():
    pages = ["Construction d'une maison individuelle R+1 à Antananarivo\n"
             "La surface habitable est de 120,5 m2.\n",
             "TOTAL GÉNÉRAL hors TVA      50 000 000\nTVA 20%    10 000 000\nTOTAL TTC   60 000 000 Ariary\n"]
    rec, trace = cost_extractor.extract(pages, "Maison R+1", "Madagascar", 2015)
    assert rec["cost_ttc"] == 60_000_000 and rec["cost_ht"] == 50_000_000
    assert rec["tax_amount"] == 10_000_000 and rec["currency"] == "MGA"
    assert rec["num_floors"] == 2 and rec["habitable_area_m2"] == 120.5
    assert "surface_m2" not in rec and "cost_per_m2" not in rec  # pas de surface totale : rien d'inventé
    assert trace["cost_ttc"][0] == 2


def test_duree_globale_apostrophe_typographique():
    d = duration_extractor.global_duration(["Le délai d’exécution des travaux est estimé à 15 mois."])
    assert d.value == 15 and d.unit == "mois" and d.days == pytest.approx(456.6, abs=0.1)
    assert duration_extractor.global_duration(["Le délai d'amortissement est de 20 mois"]) is None


def test_conversions():
    assert to_base_quantity(2, "t", "acier") == (2000, "kg", "t->kg x1000")
    assert to_base_quantity(10, "sacs", "ciment")[0:2] == (500, "kg")
    assert to_mga(500, "FMG")[0] == 100
    assert to_mga(1000, "EUR")[0] is None  # pas de taux configuré : jamais inventé


def test_score_et_pays():
    text = "Mémoire : construction d'une villa R+1 à Fianarantsoa, devis quantitatif et estimatif, prix unitaire"
    assert detect_country(text) == "Madagascar"
    s, hits = score(text)
    assert hits["madagascar"] and hits["residentiel"] and hits["dqe"] and hits["couts"]
    assert s == 80


def test_controle_ht_ttc():
    ok = validation.check_ml01({"cost_ht": 100, "cost_ttc": 120, "surface_m2": 50, "num_floors": 1,
                                "currency": "MGA", "cost_mga": 120}, None)
    assert ok == {"ht_ttc": "ok", "surface": "ok", "niveaux": "ok"}
    bad = validation.check_ml01({"cost_ht": 100, "cost_ttc": 150}, lots_sum=80)
    assert bad["ht_ttc"] != "ok" and bad["somme_lots"] != "ok" and "manquants" in bad


def test_split_par_projet_deterministe():
    assert split_of("DOC-00001", "Madagascar") == split_of("DOC-00001", "Madagascar")
    parts = [split_of(f"DOC-{i:05d}", "Madagascar") for i in range(400)]
    assert parts.count("test") / 400 > 0.5  # part réservée au test pour Madagascar


def test_aberrant_signale_pas_supprime(db):
    from storage.database import DocumentIn

    doc_id, _ = db.add_document(DocumentIn(source="t", url="u1"))
    recs = [{"model": "ML01", "record_key": f"p{i}", "project_key": f"P{i}", "confidence": 1,
             "payload": {"cost_per_m2": v}} for i, v in enumerate([5e5, 6e5, 5.5e5, 4.8e5, 6.2e5, 9e8])]
    db.replace_records(doc_id, recs)
    assert validation.flag_outliers(db) == 1
    rows = db.records("ML01")
    assert len(rows) == 6
    assert "aberrant" in json.loads(rows[-1]["checks"])


def test_filtre_sujet_construction():
    from processing.scoring import is_construction_topic

    assert is_construction_topic("Étude d'un bâtiment R+2 en béton armé à Antsirabe")
    assert is_construction_topic("Construction d'une maison individuelle à Toamasina")
    assert not is_construction_topic("Le financement des PME à Madagascar")
    assert not is_construction_topic("Agroforestry in Madagascar: past, present, and future")

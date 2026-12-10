import pytest

from collectors import base
from collectors.files import InvalidPdf, check_pdf
from collectors.local import import_folder
from extractors.document import analyse
from processing import export, validation
from storage.database import DocumentIn
from tests.conftest import make_pdf

PAGES = [
    "Memoire de fin d'etudes - Promotion 2016\nConstruction d'une maison individuelle R+1 a Antananarivo\n"
    "Madagascar - Analamanga\nLa surface totale construite est de 180,00 m2.\nEmprise au sol : 90,00 m2\n",
    "DEVIS QUANTITATIF ET ESTIMATIF\n"
    "2-02  Fouille en rigole            m3  40,00   23 600,00    944 000\n"
    "3-01  Beton de proprete            m3  5,00    300 000,00   1 500 000\n"
    "5-02  Enduit au mortier de ciment  m2  400,00  13 000,00    5 200 000\n"
    "SOUS-TOTAL 1  7 644 000\n"
    "TOTAL GENERAL hors TVA   7 644 000\nTVA 20%   1 528 800\nTOTAL TTC   9 172 800 Ariary\n",
    "Le delai d'execution des travaux est de 6 mois.\n",
]


def test_import_analyse_validation_export(tmp_path, tmp_data, db):
    inbox = tmp_path / "inbox"
    inbox.mkdir()
    make_pdf(inbox / "memoire.pdf", PAGES)
    (inbox / "copie.pdf").write_bytes((inbox / "memoire.pdf").read_bytes())
    res = import_folder(db, inbox, "archive_locale")
    assert res["importes"] == 1 and res["doublons"] == 1  # même SHA-256

    doc = db.documents("download_status = 'telecharge'")[0]
    assert doc["country"] == "Madagascar"
    counts = analyse(db, doc["id"])
    assert counts["ML01"] == 1 and counts["ML02"] == 1 and counts["DQE"] == 3

    validation.validate(db)
    ml01 = db.records("ML01")[0]
    # Surface totale 180 m² = emprise 90 m² × 2 niveaux, HT + TVA = TTC, lots = HT : contrôles passés.
    assert ml01["verification_status"] == "valide_auto"
    validation.review(db, ml01["id"], "verifie", "surface totale confirmée p.1")
    validation.validate(db)
    assert db.records("ML01")[0]["verification_status"] == "verifie"  # décision humaine conservée

    out = tmp_path / "datasets"
    counts = export.export_model(db, "ML01", out)
    assert counts["dataset_complet"] == 1 and counts["train"] + counts["validation"] + counts["test"] == 1
    for name in ("dataset_complet", "train", "validation", "test", "a_verifier"):
        assert (out / "ML01" / f"{name}.csv").exists()


def test_r_plus_n_sans_emprise_a_verifier(tmp_path, tmp_data, db):
    pages = [PAGES[0].replace("Emprise au sol : 90,00 m2\n", ""), PAGES[1]]
    make_pdf(tmp_path / "m.pdf", pages)
    import_folder(db, tmp_path, "archive_locale")
    analyse(db, db.documents("download_status = 'telecharge'")[0]["id"])
    validation.validate(db)
    assert db.records("ML01")[0]["verification_status"] == "a_verifier"


def test_pdf_invalide_refuse():
    with pytest.raises(InvalidPdf):
        check_pdf(b"<html>page anti-robot</html>")


def test_robots_txt_respecte(monkeypatch):
    client = base.PoliteClient()

    class Resp:
        status_code = 200
        text = "User-agent: *\nDisallow: /document_downloads/\n"

    monkeypatch.setattr(client.session, "get", lambda *a, **k: Resp())
    assert not client.allowed("https://exemple.org/document_downloads/123")
    assert client.allowed("https://exemple.org/autre")
    with pytest.raises(base.RobotsDisallowed):
        client.get("https://exemple.org/document_downloads/123")


def test_url_deja_connue_non_dupliquee(db):
    a, new_a = db.add_document(DocumentIn(source="openalex", url="https://x/1"))
    b, new_b = db.add_document(DocumentIn(source="core", url="https://x/1"))
    assert a == b and new_a and not new_b

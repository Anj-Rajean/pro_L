import zipfile
from pathlib import Path

import openpyxl
import pytest

from build_datasets import SHEETS, main
from features.datasets import MODEL_FOLDERS
from preprocessing.sources import BOQ_ARCHIVE, PLANNING_ARCHIVE

REAL_MLDATA = Path(__file__).resolve().parents[2] / "MLdata"


@pytest.fixture
def mldata(tmp_path, boq):
    """Un faux MLdata : les tables de la fixture dans archive(3).zip, et le vrai classeur israélien s'il est présent."""
    projects, items = boq
    root = tmp_path / "MLdata"
    root.mkdir()
    with zipfile.ZipFile(root / BOQ_ARCHIVE, "w") as z:
        z.writestr("boq_projects.csv", projects.to_csv(index=False))
        z.writestr("boq_line_items.csv", items.to_csv(index=False))
    real = REAL_MLDATA / PLANNING_ARCHIVE
    if not real.exists():
        pytest.skip("classeur israélien absent")
    (root / PLANNING_ARCHIVE).write_bytes(real.read_bytes())
    return root


def run(mldata: Path, out: Path) -> int:
    return main(["--mldata", str(mldata), "--out", str(out), "--inr-mga", "49.5", "--rate-source", "test", "--rate-date", "2026-12-04", "--rows", "300"])


def test_model_folders_created(mldata, tmp_path):
    out = tmp_path / "out"
    assert run(mldata, out) == 0
    for name in MODEL_FOLDERS.values():
        folder = out / name
        for f in ("train.csv", "validation.csv", "test.csv", f"{name}.xlsx", "README.md"):
            assert (folder / f).exists(), f"{name}/{f}"
    for f in ("construction_projects.csv", "construction_stages.csv", "construction_tasks.csv"):
        assert (out / f).exists()


def test_workbook_sheet_order(mldata, tmp_path):
    out = tmp_path / "out"
    run(mldata, out)
    wb = openpyxl.load_workbook(out / "IOLTY_ML_datasets.xlsx", read_only=True)
    assert wb.sheetnames == SHEETS


def test_readme_mentions_provenance_and_warning(mldata, tmp_path):
    out = tmp_path / "out"
    run(mldata, out)
    text = (out / "ml02_project_duration" / "README.md").read_text(encoding="utf-8")
    assert "Provenance" in text
    assert "ne doit pas être déployé" in text
    assert "non apprenable" in text


def test_build_is_deterministic(mldata, tmp_path):
    a, b = tmp_path / "a", tmp_path / "b"
    run(mldata, a)
    run(mldata, b)
    for f in sorted([*a.rglob("*.csv"), *a.rglob("*.xlsx"), *a.rglob("*.md")]):
        assert f.read_bytes() == (b / f.relative_to(a)).read_bytes(), f.name


def test_missing_rate_argument_fails(mldata, tmp_path):
    with pytest.raises(SystemExit) as exc:
        main(["--mldata", str(mldata), "--out", str(tmp_path / "x")])
    assert exc.value.code != 0


def test_readme_lists_all_inputs_of_model(mldata, tmp_path):
    out = tmp_path / "out"
    run(mldata, out)
    text = (out / "ml02_project_duration" / "README.md").read_text(encoding="utf-8")
    assert "`surface_m2`" in text
    assert "`num_floors`" in text


def test_each_model_has_requested_rows_with_synthetic_flag(mldata, tmp_path):
    import pandas as pd

    out = tmp_path / "out"
    run(mldata, out)
    for name in MODEL_FOLDERS.values():
        t = pd.concat(pd.read_csv(out / name / f"{p}.csv") for p in ("train", "validation", "test"))
        assert len(t) == 300, name
        assert t.donnee_synthetique.any() and (~t.donnee_synthetique).any(), name
        assert (t.loc[t.donnee_synthetique, "provenance"] == "synthetique").all(), name

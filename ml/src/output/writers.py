"""Écriture du classeur, des CSV et des dossiers par modèle."""

from __future__ import annotations

import re
import zipfile
from pathlib import Path

import pandas as pd
from openpyxl import load_workbook
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter

from features.datasets import variables_of
from preprocessing.corrections import Correction

_FIXED_TIME = "2026-12-04T00:00:00Z"

FILLS = {
    "corrige": "FFF2CC",
    "derive": "DDEBF7",
    "synthetique": "FCE4D6",
    "source_publique_secondaire": "EDEDED",
}
WARNING = (
    "Données réelles en petit nombre (métrés indiens corrigés, 11 projets de mémoires malgaches) complétées par des données synthétiques "
    "marquées comme telles ; quantités dérivées et durées fondées sur des hypothèses. "
    "Un modèle entraîné sur ces données ne doit pas être déployé comme opérationnel (cahier des charges, §35)."
)


def public(df: pd.DataFrame) -> pd.DataFrame:
    """Retire les colonnes internes (préfixe « _ »)."""
    return df[[c for c in df.columns if not str(c).startswith("_")]]


def write_csv(df: pd.DataFrame, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    public(df).to_csv(path, index=False, encoding="utf-8", lineterminator="\n")


def _style(path: Path) -> None:
    wb = load_workbook(path)
    for ws in wb.worksheets:
        if ws.max_row < 1:
            continue
        ws.freeze_panes = "A2"
        if ws.max_row > 1:
            ws.auto_filter.ref = ws.dimensions
        headers = [c.value for c in ws[1]]
        for cell in ws[1]:
            cell.font = Font(bold=True)
        for idx, name in enumerate(headers, start=1):
            values = [str(name or "")] + [str(c.value or "") for c in ws[get_column_letter(idx)][1:200]]
            ws.column_dimensions[get_column_letter(idx)].width = min(60, max(10, max(len(v) for v in values) + 2))
        if "provenance" in headers:
            col = headers.index("provenance") + 1
            for row in ws.iter_rows(min_row=2, min_col=col, max_col=col):
                fill = FILLS.get(str(row[0].value))
                if fill:
                    row[0].fill = PatternFill("solid", fgColor=fill)
    wb.save(path)
    _freeze_timestamps(path)


def _freeze_timestamps(path: Path) -> None:
    """Dates de création et d'archive fixes : deux générations identiques donnent des fichiers identiques."""
    with zipfile.ZipFile(path) as z:
        entries = [(info.filename, z.read(info.filename)) for info in z.infolist()]
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in entries:
            if name == "docProps/core.xml":
                data = re.sub(rb"(<dcterms:(created|modified)[^>]*>)[^<]*", rb"\g<1>" + _FIXED_TIME.encode(), data)
            z.writestr(zipfile.ZipInfo(name, date_time=(2026, 12, 4, 0, 0, 0)), data, zipfile.ZIP_DEFLATED)


def write_workbook(path: Path, sheets: dict[str, pd.DataFrame]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with pd.ExcelWriter(path, engine="openpyxl") as writer:
        for name, df in sheets.items():
            public(df).to_excel(writer, sheet_name=name[:31], index=False)
    _style(path)


def _readme(name: str, model: str, table: pd.DataFrame, variables: pd.DataFrame, corrections: list[Correction], notes: list[str]) -> str:
    own = variables_of(model)
    lines = [
        f"# {model} — `{name}`",
        "",
        f"> {WARNING}",
        "",
        "## Fichiers",
        "",
        "| Fichier | Lignes |",
        "|---|---:|",
    ]
    for part in ("train", "validation", "test"):
        lines.append(f"| `{part}.csv` | {int((table.split == part).sum())} |")
    lines += [
        f"| `{name}.xlsx` | les trois ensembles, les variables et les limites |",
        "",
        f"Lignes réelles : {int((~table.donnee_synthetique).sum())} ; lignes synthétiques : {int(table.donnee_synthetique.sum())} "
        "(colonne `donnee_synthetique` = vrai, provenance `synthetique`). **Les lignes synthétiques sont générées, pas observées** : "
        "évaluer un modèle sur les lignes réelles.",
        "",
        "Le découpage est fait **par projet** (graine 2026, 70 / 15 / 15), séparément pour les projets réels et synthétiques : "
        "un projet est dans le même ensemble pour tous les modèles.",
        "",
        "## Variables",
        "",
        "| Type | Nom | Unité | Description | Disponibilité |",
        "|---|---|---|---|---|",
    ]
    lines += [f"| {r.type} | `{r.name}` | {r.unit} | {r.description} | {r.available} |" for r in own.itertuples()]
    lines += ["", "## Provenance", "", "| Provenance | Lignes |", "|---|---:|"]
    lines += [f"| {k} | {v} |" for k, v in table.provenance.value_counts().sort_index().items()]
    lines += ["", "## Corrections appliquées aux données sources", ""]
    lines += [f"- **{c.code}** ({c.rows} lignes) : {c.rule} *Motif :* {c.motive}" for c in corrections]
    lines += ["", "## Limites", ""] + [f"- {n}" for n in notes] + [""]
    return "\n".join(lines)


def write_model_folder(
    name: str, model: str, table: pd.DataFrame, variables: pd.DataFrame, corrections: list[Correction], notes: list[str], out: Path
) -> None:
    folder = out / name
    folder.mkdir(parents=True, exist_ok=True)
    parts = {part: table[table.split == part] for part in ("train", "validation", "test")}
    for part, df in parts.items():
        write_csv(df, folder / f"{part}.csv")
    limits = pd.DataFrame({"limite": notes})
    own = variables_of(model)
    write_workbook(folder / f"{name}.xlsx", {**parts, "variables": own, "limites": limits})
    (folder / "README.md").write_text(_readme(name, model, table, variables, corrections, notes), encoding="utf-8")

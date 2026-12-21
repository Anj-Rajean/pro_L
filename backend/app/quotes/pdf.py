"""Export PDF d'un devis avec une présentation sobre et lisible.

Le document est produit côté serveur à partir des montants enregistrés (RG08) : il ne dépend ni
du navigateur ni de l'impression. Polices standard PDF (Helvetica), aucune police embarquée.

Le tableau se poursuit sur plusieurs pages si les prestations le nécessitent.
"""

from __future__ import annotations

import html
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from io import BytesIO
from pathlib import Path
from typing import Any

from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Image, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.quotes.schemas import QuoteOut

STATUS_LABELS = {
    "brouillon": "Brouillon (non transmis au client)",
    "envoye": "Transmis au client",
    "accepte": "Accepté",
    "refuse": "Refusé",
    "retire": "Retiré par l’ingénieur",
    "revision_demandee": "Révision demandée",
    "remplace": "Remplacé par une version plus récente",
}
CONSTRUCTION_LABELS = {
    "maconnerie_briques": "Briques cuites",
    "beton_arme": "Parpaings",
    "bois": "Ossature bois",
    "mixte": "Mixte briques et béton",
}
ROOF_LABELS = {
    "tole": "Tôle",
    "tuiles": "Tuiles",
    "dalle": "Toiture-terrasse",
}

NBSP = "\u00a0"
INK = colors.HexColor("#1d1d1f")
ACCENT = colors.HexColor("#0A7C6E")
MUTED = colors.HexColor("#6e6e73")
RULE = colors.HexColor("#d2d2d7")
BAND = colors.HexColor("#FAFAFA")


def format_number(value: Decimal | float | int, *, decimals: int = 2) -> str:
    """Format français : espaces insécables, virgule décimale, zéros inutiles ôtés."""
    amount = Decimal(str(value)).quantize(Decimal(1).scaleb(-decimals), rounding=ROUND_HALF_UP)
    sign = "-" if amount < 0 else ""
    integer, _, fraction = f"{abs(amount):.{decimals}f}".partition(".")
    groups: list[str] = []
    while len(integer) > 3:
        groups.insert(0, integer[-3:])
        integer = integer[:-3]
    groups.insert(0, integer)
    text = NBSP.join(groups)
    fraction = fraction.rstrip("0")
    return f"{sign}{text},{fraction}" if fraction else f"{sign}{text}"


def format_ar(value: Decimal | float | int) -> str:
    return f"{format_number(value)}{NBSP}Ar"


def _date(value: date | datetime | None) -> str:
    return value.strftime("%d/%m/%Y") if value else "—"


def _p(text: str, style: ParagraphStyle) -> Paragraph:
    # Le texte saisi est échappé : aucune balise ne peut être injectée dans le rendu.
    return Paragraph(html.escape(text, quote=False).replace("\n", "<br/>"), style)


def _field(label: str, value: object) -> str:
    """Compose une ligne libellée sans interpréter les données du devis comme du HTML."""
    return f"<b>{html.escape(label)} :</b> {html.escape(str(value))}"


_SMALL = [
    "zéro",
    "un",
    "deux",
    "trois",
    "quatre",
    "cinq",
    "six",
    "sept",
    "huit",
    "neuf",
    "dix",
    "onze",
    "douze",
    "treize",
    "quatorze",
    "quinze",
    "seize",
]
_TENS = ["zéro", "dix", "vingt", "trente", "quarante", "cinquante", "soixante"]


def _words(n: int, *, before_thousand: bool = False) -> str:
    if n <= 16:
        return _SMALL[n]
    if n < 20:
        return "dix-" + _SMALL[n - 10]
    if n < 100:
        tens = min(n // 10, 6) if n < 80 else 8
        rest = n - 10 * tens
        base = "quatre-vingt" if tens == 8 else _TENS[tens]
        if not rest:
            return base + ("s" if n == 80 and not before_thousand else "")
        joiner = " et " if rest in (1, 11) and tens != 8 else "-"
        return base + joiner + _words(rest)
    return _large_words(n, before_thousand)


def _large_words(n: int, before_thousand: bool) -> str:
    if n < 1000:
        h, rest = divmod(n, 100)
        base = "cent" if h == 1 else _SMALL[h] + " cent"
        if rest:
            return base + " " + _words(rest, before_thousand=before_thousand)
        return base + ("s" if h > 1 and not before_thousand else "")
    groups = []
    for power, name in [(12, "billion"), (9, "milliard"), (6, "million"), (3, "mille"), (0, "")]:
        value, n = divmod(n, 10**power)
        if value:
            count = "" if power == 3 and value == 1 else _words(value, before_thousand=power == 3)
            plural = "s" if power >= 6 and value > 1 else ""
            groups.append(f"{count} {name}{plural}".strip())
    return " ".join(groups)


def amount_in_words(value: Decimal) -> str:
    whole, fraction = divmod(int(value * 100), 100)
    unit = " d'ariary" if whole and whole % 1_000_000 == 0 and not fraction else " ariary"
    return (
        _words(whole)
        + (f" virgule {_SMALL[fraction // 10]} {_SMALL[fraction % 10]}" if fraction else "")
        + unit
    )


def _logo(height_mm: float = 11) -> Image:
    logo = Image(str(Path(__file__).parent / "assets" / "logo.png"))
    ratio = logo.imageWidth / logo.imageHeight
    logo.drawHeight = height_mm * mm
    logo.drawWidth = ratio * logo.drawHeight
    logo.hAlign = "LEFT"
    return logo


def _financial_summary(
    quote: QuoteOut,
    body: ParagraphStyle,
    right: ParagraphStyle,
    cell_bold: ParagraphStyle,
    small: ParagraphStyle,
) -> list[object]:
    """Met le total en évidence et n'affiche les détails que s'ils apportent une information."""
    financials = quote.financials
    if financials is None:
        return [
            Spacer(1, 3 * mm),
            _p(f"Montant du devis : {format_ar(quote.total)}", cell_bold),
            _p("Détail fiscal non renseigné pour ce devis historique.", small),
        ]

    breakdown: list[tuple[str, Decimal]] = []
    if financials.discount_amount:
        breakdown.extend(
            [
                ("Sous-total HT", financials.subtotal_ht),
                ("Remise globale", -financials.discount_amount),
                ("Total HT net", financials.total_ht),
            ]
        )
    if financials.tax_amount:
        tax_label = (
            f"TVA ({format_number(quote.tax_rate)} %)"
            if quote.tax_rate is not None
            else "TVA"
        )
        breakdown.append((tax_label, financials.tax_amount))
    if financials.deposit_amount:
        breakdown.extend(
            [
                ("Acompte demandé", financials.deposit_amount),
                ("Solde prévu", financials.balance_after_deposit),
            ]
        )

    total_style = ParagraphStyle(
        "total_value",
        parent=right,
        fontName="Helvetica-Bold",
        fontSize=13,
        leading=16,
    )
    hero = Table(
        [[_p("TOTAL TTC", cell_bold), _p(format_ar(financials.total_ttc), total_style)]],
        colWidths=[None, 48 * mm],
    )
    hero.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("BACKGROUND", (0, 0), (-1, -1), BAND),
                ("LINEBEFORE", (0, 0), (0, 0), 3, ACCENT),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                ("TOPPADDING", (0, 0), (-1, -1), 7),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    result: list[object] = [Spacer(1, 3 * mm), hero]
    if breakdown:
        amounts = Table(
            [[_p(label, body), _p(format_ar(value), right)] for label, value in breakdown],
            colWidths=[None, 48 * mm],
        )
        amounts.setStyle(
            TableStyle(
                [
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("TOPPADDING", (0, 0), (-1, -1), 2),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
                    ("LEFTPADDING", (0, 0), (-1, -1), 6),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ]
            )
        )
        result.extend([Spacer(1, 1 * mm), amounts])
    return result


def render_quote_pdf(quote: QuoteOut) -> bytes:
    buffer = BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=12 * mm,
        rightMargin=12 * mm,
        topMargin=12 * mm,
        bottomMargin=12 * mm,
        title=f"Devis {quote.reference}",
        author="IOLTY",
        subject=quote.request_title,
        creator="IOLTY",
    )
    base = getSampleStyleSheet()
    body = ParagraphStyle("body", parent=base["BodyText"], fontSize=9, leading=12, textColor=INK)
    small = ParagraphStyle("small", parent=body, fontSize=8, leading=10.5, textColor=MUTED)
    title = ParagraphStyle(
        "title", parent=base["Title"], fontSize=18, leading=21, alignment=0, textColor=ACCENT
    )
    h2 = ParagraphStyle(
        "h2",
        parent=body,
        fontName="Helvetica-Bold",
        fontSize=11,
        spaceBefore=9,
        spaceAfter=4,
        textColor=ACCENT,
    )
    right = ParagraphStyle("right", parent=body, alignment=TA_RIGHT)
    cell_bold = ParagraphStyle("cellb", parent=body, fontName="Helvetica-Bold")

    # ── En-tête sur une ligne : logo à gauche, titre à droite ──────────────
    header = Table(
        [[_logo(16), _p(f"DEVIS {quote.reference}", title)]],
        colWidths=[70 * mm, 116 * mm],
    )
    header.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("ALIGN", (1, 0), (1, 0), "RIGHT"),
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                ("LINEBELOW", (0, 0), (-1, 0), 0.8, ACCENT),
                ("BOTTOMPADDING", (0, 0), (-1, 0), 4),
            ]
        )
    )

    story: list[object] = [
        header,
        Spacer(1, 3 * mm),
        _p(
            f"IOLTY — Construction de maisons individuelles · "
            f"{STATUS_LABELS.get(quote.status, quote.status)}",
            small,
        ),
        Spacer(1, 5 * mm),
    ]

    # ── Bloc d'informations condensé (2 colonnes) ──────────────────────────
    client_contact = " · ".join(
        v
        for v in (
            getattr(quote.details, "client_email", None) if quote.details else None,
            getattr(quote.details, "client_phone", None) if quote.details else None,
        )
        if v
    )
    left_info = [
        _field("Client", quote.client_name),
        _field("Projet", f"{quote.request_title} ({quote.request_reference})"),
    ]
    if client_contact:
        left_info.append(_field("Contact", client_contact))
    if quote.details:
        left_info.append(
            _field("Chantier", f"{quote.details.site_address}, {quote.details.site_city}")
        )
        if quote.details.characteristics:
            c = quote.details.characteristics
            left_info.append(
                _field(
                    "Maison",
                    f"{format_number(c.surface)} m² · {c.levels} niveau(x) · "
                    f"{c.rooms} pièces · "
                    f"{CONSTRUCTION_LABELS.get(c.construction_type, c.construction_type)} · "
                    f"{ROOF_LABELS.get(c.roof_type, c.roof_type)}",
                )
            )

    right_info = [
        _field("Ingénieur", quote.engineer_name or "—"),
        _field("Établi le", _date(quote.created_at)),
        _field("Transmis le", _date(quote.sent_at)),
        _field("Valable jusqu'au", _date(quote.valid_until)),
    ]
    if quote.proposed_start or quote.proposed_end:
        right_info.append(
            _field("Début / fin", f"{_date(quote.proposed_start)} → {_date(quote.proposed_end)}")
        )

    info = Table(
        [
            [
                Paragraph("<br/>".join(left_info), body),
                Paragraph("<br/>".join(right_info), body),
            ]
        ],
        colWidths=[100 * mm, 86 * mm],
    )
    info.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                ("TOPPADDING", (0, 0), (-1, -1), 0),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
            ]
        )
    )
    story += [info, Spacer(1, 5 * mm), _p("Détail des prestations", h2)]

    # ── Tableau des lignes (compact) ───────────────────────────────────────
    story.append(_lines_table_compact(quote, body, cell_bold, right, small))

    story.extend(_financial_summary(quote, body, right, cell_bold, small))

    # ── Conditions condensées (une seule ligne par bloc non vide) ──────────
    terms_lines: list[str] = []
    for label_text, content in (
        ("Paiement", quote.terms.payment),
        ("Échéancier", quote.terms.schedule),
        ("CGV", quote.terms.conditions),
        ("Conditions particulières", quote.terms.special),
        ("Exclusions", quote.terms.exclusions),
        ("Remarques", quote.notes),
        ("Commentaire client", quote.client_comment),
    ):
        if content:
            terms_lines.append(
                f"<b>{label_text} :</b> {html.escape(content).replace(chr(10), '<br/>')}"
            )
    if terms_lines:
        story += [Spacer(1, 2 * mm), Paragraph("<br/>".join(terms_lines), small)]

    # ── Signatures sur une ligne ───────────────────────────────────────────
    story += [
        Spacer(1, 7 * mm),
        Table(
            [
                [
                    _p("Signature de l’ingénieur", cell_bold),
                    _p("Date et signature du client", cell_bold),
                ],
                [Spacer(1, 12 * mm), Spacer(1, 12 * mm)],
            ],
            colWidths=[93 * mm, 93 * mm],
            style=TableStyle(
                [
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("LINEBELOW", (0, 1), (-1, 1), 0.5, RULE),
                    ("LEFTPADDING", (0, 0), (-1, -1), 4),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                ]
            ),
        ),
        Spacer(1, 4 * mm),
    ]

    # ── Pied de page ───────────────────────────────────────────────────────
    def footer(canvas: Any, document: Any) -> None:
        canvas.saveState()
        canvas.setFont("Helvetica", 7)
        canvas.setFillColor(MUTED)
        canvas.drawString(12 * mm, 8 * mm, f"IOLTY — {quote.reference}")
        canvas.drawRightString(A4[0] - 12 * mm, 8 * mm, f"Page {document.page}")
        canvas.restoreState()

    doc.build(story, onFirstPage=footer, onLaterPages=footer)
    return buffer.getvalue()


def _lines_table_compact(
    quote: QuoteOut,
    body: ParagraphStyle,
    cell_bold: ParagraphStyle,
    right: ParagraphStyle,
    small: ParagraphStyle,
) -> Table:
    """Tableau compact : Désignation · Qté · U · P.U. HT · Total HT.

    - Pas de colonne « N° » ni « Remise » (la remise est déjà intégrée dans `line.amount`).
    - Les lots sont des bandeaux pleine largeur, sans ligne de sous-total.
    """
    header = ["Désignation", "Qté", "U", "P.U. HT", "Total HT"]
    rows: list[list[object]] = [[_p(h, cell_bold) for h in header]]
    commands: list[tuple[Any, ...]] = [
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("BACKGROUND", (0, 0), (-1, 0), BAND),
        ("LINEBELOW", (0, 0), (-1, 0), 0.6, RULE),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
        ("TOPPADDING", (0, 0), (-1, -1), 3),
        ("LEFTPADDING", (0, 0), (-1, -1), 3),
        ("RIGHTPADDING", (0, 0), (-1, -1), 3),
    ]

    lots = list(
        dict.fromkeys(
            [*quote.lots, *(line.category or "Autres prestations" for line in quote.lines)]
        )
    )
    for lot in lots:
        lines = [line for line in quote.lines if (line.category or "Autres prestations") == lot]
        if not lines:
            continue
        if len(lots) > 1 or lot != "Autres prestations":
            index = len(rows)
            rows.append([_p(lot, cell_bold), "", "", "", ""])
            commands.extend(
                [
                    ("SPAN", (0, index), (-1, index)),
                    ("BACKGROUND", (0, index), (-1, index), BAND),
                    ("NOSPLIT", (0, index), (-1, index + 1)),
                ]
            )
        for line in lines:
            description = (line.description or "").strip()
            if description and description != line.designation.strip():
                label = f"{line.designation}\n{description}"
            else:
                label = line.designation
            if line.discount_value:
                discount = (
                    f"{format_number(line.discount_value)} %"
                    if line.discount_kind == "percent"
                    else format_ar(line.discount_value)
                )
                label += f"\nRemise de {discount}"
            rows.append(
                [
                    _p(label, body),
                    _p(format_number(line.quantity, decimals=2), right),
                    _p(line.unit, body),
                    _p(format_ar(line.unit_price), right),
                    _p(format_ar(line.amount), right),
                ]
            )
        # Pas de sous-total par lot dans la version compacte.

    if not quote.lines:
        rows.append([_p("Aucune prestation.", small), "", "", "", ""])

    table = Table(
        rows,
        colWidths=[78 * mm, 18 * mm, 12 * mm, 30 * mm, 34 * mm],
        repeatRows=1,
        splitInRow=1,
    )
    table.setStyle(TableStyle(commands))
    return table

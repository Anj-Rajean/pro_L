"""Export PDF d'un devis (boky.docx : « … puis peut l'exporter au format PDF »).

Le document est produit côté serveur à partir des montants enregistrés (RG08) : il ne dépend ni
du navigateur ni de l'impression. Polices standard PDF (Helvetica), aucune police embarquée.
"""

from __future__ import annotations

import html
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from io import BytesIO

from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.core import clock
from app.quotes.schemas import QuoteOut

STATUS_LABELS = {
    "brouillon": "Brouillon (non transmis au client)",
    "envoye": "Transmis au client",
    "accepte": "Accepté",
    "refuse": "Refusé",
    "revision_demandee": "Révision demandée",
    "remplace": "Remplacé par une version plus récente",
}

NBSP = " "
INK = colors.HexColor("#1d1d1f")
MUTED = colors.HexColor("#6e6e73")
RULE = colors.HexColor("#d2d2d7")
BAND = colors.HexColor("#f5f5f7")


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


def render_quote_pdf(quote: QuoteOut) -> bytes:
    buffer = BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=18 * mm,
        rightMargin=18 * mm,
        topMargin=18 * mm,
        bottomMargin=18 * mm,
        title=f"Devis {quote.reference}",
        author="IOLTY",
        subject=quote.request_title,
        creator="IOLTY",
    )
    base = getSampleStyleSheet()
    body = ParagraphStyle("body", parent=base["BodyText"], fontSize=9.5, leading=13, textColor=INK)
    small = ParagraphStyle("small", parent=body, fontSize=8.5, leading=11, textColor=MUTED)
    title = ParagraphStyle(
        "title", parent=base["Title"], fontSize=18, leading=22, alignment=0, textColor=INK
    )
    h2 = ParagraphStyle("h2", parent=body, fontName="Helvetica-Bold", fontSize=11, spaceBefore=8)
    right = ParagraphStyle("right", parent=body, alignment=TA_RIGHT)
    cell_bold = ParagraphStyle("cellb", parent=body, fontName="Helvetica-Bold")

    story: list[object] = [
        _p("IOLTY — Construction de maisons individuelles", small),
        Spacer(1, 2 * mm),
        _p(f"Devis {quote.reference}", title),
        _p(STATUS_LABELS.get(quote.status, quote.status), small),
        Spacer(1, 6 * mm),
    ]

    info = [
        [_p("Projet", small), _p(f"{quote.request_title} ({quote.request_reference})", body)],
        [_p("Client", small), _p(quote.client_name, body)],
        [_p("Ingénieur", small), _p(quote.engineer_name or "—", body)],
        [_p("Établi le", small), _p(_date(quote.created_at), body)],
        [_p("Transmis le", small), _p(_date(quote.sent_at), body)],
        [_p("Valable jusqu'au", small), _p(_date(quote.valid_until), body)],
    ]
    if quote.details:
        details = quote.details
        info += [
            [
                _p("Contact client", small),
                _p(" · ".join(v for v in (details.client_email, details.client_phone) if v), body),
            ],
            [_p("Adresse client", small), _p(details.client_address or "Non renseignée", body)],
            [
                _p("Contact ingénieur", small),
                _p(
                    " · ".join(v for v in (details.engineer_email, details.engineer_phone) if v),
                    body,
                ),
            ],
            [
                _p("Chantier", small),
                _p(f"{details.site_address}, {details.site_city} · {details.site_region}", body),
            ],
            [_p("Objet des travaux", small), _p(details.description, body)],
            [_p("Début proposé", small), _p(_date(quote.proposed_start), body)],
            [_p("Fin estimée", small), _p(_date(quote.proposed_end), body)],
        ]
        if details.characteristics:
            c = details.characteristics
            info.append(
                [
                    _p("Maison", small),
                    _p(
                        f"{format_number(c.surface)} m² · {c.levels} niveau(x) · "
                        f"{c.rooms} pièces · "
                        f"{c.construction_type} · {c.roof_type} · {c.finish_level}",
                        body,
                    ),
                ]
            )
    info_table = Table(info, colWidths=[38 * mm, None])
    info_table.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
                ("TOPPADDING", (0, 0), (-1, -1), 2),
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
            ]
        )
    )
    story += [info_table, Spacer(1, 6 * mm), _p("Détail des prestations", h2), Spacer(1, 2 * mm)]

    header = ["N°", "Désignation", "Unité", "Quantité", "Prix unitaire HT", "Montant HT"]
    rows: list[list[object]] = [[_p(h, cell_bold) for h in header]]
    for line in quote.lines:
        rows.append(
            [
                _p(str(line.position), body),
                _p(
                    f"{line.category} — {line.designation}" if line.category else line.designation,
                    body,
                ),
                _p(line.unit, body),
                _p(format_number(line.quantity, decimals=3), right),
                _p(format_ar(line.unit_price), right),
                _p(format_ar(line.amount), right),
            ]
        )
    if not quote.lines:
        rows.append([_p("", body), _p("Aucune ligne.", small), "", "", "", ""])
    rows.append(
        [
            "",
            _p("Total TTC" if quote.financials else "Total", cell_bold),
            "",
            "",
            "",
            _p(format_ar(quote.total), cell_bold),
        ]
    )
    table = Table(
        rows,
        colWidths=[10 * mm, None, 16 * mm, 24 * mm, 32 * mm, 34 * mm],
        repeatRows=1,
    )
    table.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("BACKGROUND", (0, 0), (-1, 0), BAND),
                ("LINEBELOW", (0, 0), (-1, 0), 0.6, RULE),
                ("LINEBELOW", (0, 1), (-1, -2), 0.3, RULE),
                ("LINEABOVE", (0, -1), (-1, -1), 0.9, INK),
                ("ALIGN", (5, -1), (5, -1), "RIGHT"),
            ]
        )
    )
    story.append(table)

    if quote.financials:
        f = quote.financials
        breakdown = [
            ("Sous-total HT", f.subtotal_ht),
            ("Remise", f.discount_amount),
            ("Total HT net", f.total_ht),
            (
                f"TVA {format_number(quote.tax_rate)} %"
                if quote.tax_rate is not None
                else "TVA à renseigner",
                f.tax_amount,
            ),
            ("Total TTC", f.total_ttc),
            ("Acompte demandé (non enregistré comme payé)", f.deposit_amount),
            ("Solde prévu après acompte", f.balance_after_deposit),
        ]
        amounts = Table(
            [[_p(label, body), _p(format_ar(value), right)] for label, value in breakdown],
            colWidths=[None, 50 * mm],
        )
        amounts.setStyle(
            TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("TOPPADDING", (0, 0), (-1, -1), 4)])
        )
        story += [Spacer(1, 4 * mm), amounts]
    else:
        story.append(_p("Montant historique conservé ; détail fiscal non renseigné.", small))
    if quote.notes:
        story += [Spacer(1, 6 * mm), _p("Conditions et remarques", h2), _p(quote.notes, body)]
    if quote.client_comment:
        story += [
            Spacer(1, 4 * mm),
            _p("Commentaire du client", h2),
            _p(quote.client_comment, body),
        ]

    story += [
        Spacer(1, 10 * mm),
        _p(
            "Montants en ariary malgache (Ar). Chaque montant de ligne est égal à la quantité "
            "multipliée par le prix unitaire, arrondi au centime. "
            f"Document généré le {clock.utcnow().strftime('%d/%m/%Y à %H:%M')} UTC.",
            small,
        ),
    ]
    doc.build(story)
    return buffer.getvalue()

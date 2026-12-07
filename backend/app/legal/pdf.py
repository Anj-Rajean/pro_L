"""Export PDF d'une version de document juridique (polices standard, texte échappé)."""

from __future__ import annotations

from io import BytesIO

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer

from app.core import clock
from app.legal import markdown
from app.legal.models import LegalDocumentVersion

INK = colors.HexColor("#1d1d1f")
MUTED = colors.HexColor("#6e6e73")


def render(version: LegalDocumentVersion) -> bytes:
    buffer = BytesIO()
    title = version.document.title
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=22 * mm,
        rightMargin=22 * mm,
        topMargin=20 * mm,
        bottomMargin=20 * mm,
        title=f"{title} — version {version.version}",
        author="IOLTY",
        creator="IOLTY",
    )
    base = getSampleStyleSheet()
    body = ParagraphStyle(
        "body", parent=base["BodyText"], fontSize=10, leading=15, textColor=INK, spaceAfter=6
    )
    small = ParagraphStyle("small", parent=body, fontSize=8.5, leading=12, textColor=MUTED)
    h2 = ParagraphStyle(
        "h2",
        parent=body,
        fontName="Helvetica-Bold",
        fontSize=13,
        leading=17,
        spaceBefore=12,
        keepWithNext=1,
    )
    styles = {
        "h1": ParagraphStyle("h1", parent=h2, fontSize=16, leading=20),
        "h2": h2,
        "h3": ParagraphStyle("h3", parent=h2, fontSize=11, leading=15, spaceBefore=8),
        "p": body,
        "li": ParagraphStyle("li", parent=body, leftIndent=12, bulletIndent=2, spaceAfter=2),
    }
    effective = (
        version.effective_at.astimezone(clock.MADAGASCAR).strftime("%d/%m/%Y")
        if version.effective_at
        else "à définir"
    )
    story: list[object] = [
        Paragraph("IOLTY", small),
        Paragraph(
            markdown.to_reportlab(title),
            ParagraphStyle("title", parent=base["Title"], fontSize=20, alignment=0, textColor=INK),
        ),
        Paragraph(f"Version {version.version} — entrée en vigueur : {effective}", small),
        Spacer(1, 6 * mm),
    ]
    for block in markdown.blocks(version.content):
        story.append(
            Paragraph(
                markdown.to_reportlab(block.text),
                styles[block.kind],
                bulletText="•" if block.kind == "li" else None,
            )
        )
    story += [Spacer(1, 8 * mm), Paragraph(f"Empreinte SHA-256 : {version.content_hash}", small)]
    doc.build(story)
    return buffer.getvalue()

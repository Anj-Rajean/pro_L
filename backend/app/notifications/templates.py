"""Modèles d'emails (texte + HTML échappé)."""

from __future__ import annotations

from dataclasses import dataclass
from html import escape

from app.notifications.email import OutgoingEmail

_ACCENT = "#2563eb"


@dataclass(frozen=True)
class Action:
    label: str
    url: str


def render(
    to: str,
    subject: str,
    greeting_name: str | None,
    paragraphs: list[str],
    action: Action | None = None,
    footer: str | None = None,
) -> OutgoingEmail:
    hello = f"Bonjour {greeting_name}," if greeting_name else "Bonjour,"
    footer = footer or (
        "Si vous n'êtes pas à l'origine de cette action, sécurisez votre compte "
        "en changeant votre mot de passe et contactez l'administrateur IOLTY."
    )
    text_lines = [hello, "", *paragraphs]
    if action:
        text_lines += ["", f"{action.label} : {action.url}"]
    text_lines += ["", footer, "", "— IOLTY"]

    html_paragraphs = "".join(
        f'<p style="margin:0 0 16px;line-height:1.5">{escape(p)}</p>' for p in paragraphs
    )
    html_action = ""
    if action:
        html_action = (
            f'<p style="margin:24px 0"><a href="{escape(action.url, quote=True)}" '
            f'style="background:{_ACCENT};color:#fff;padding:12px 20px;border-radius:10px;'
            f'text-decoration:none;font-weight:600;display:inline-block">{escape(action.label)}</a></p>'
            f'<p style="margin:0 0 16px;font-size:13px;color:#64748b;word-break:break-all">'
            f"{escape(action.url)}</p>"
        )
    html = (
        '<!doctype html><html lang="fr"><body style="margin:0;background:#f5f5f7;'
        "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1d1d1f\">"
        '<div style="max-width:560px;margin:0 auto;padding:32px 16px">'
        '<div style="background:#fff;border-radius:16px;padding:32px">'
        f'<p style="margin:0 0 24px;font-weight:700;font-size:18px">IOLTY</p>'
        f'<p style="margin:0 0 16px">{escape(hello)}</p>{html_paragraphs}{html_action}'
        f'<p style="margin:24px 0 0;font-size:13px;color:#64748b">{escape(footer)}</p>'
        "</div></div></body></html>"
    )
    return OutgoingEmail(to=to, subject=f"IOLTY — {subject}", text="\n".join(text_lines), html=html)

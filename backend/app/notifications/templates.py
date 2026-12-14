"""Modèles d'emails (texte + HTML échappé)."""

from __future__ import annotations

from dataclasses import dataclass
from html import escape

from app.notifications.email import OutgoingEmail

_ACCENT = "#0a7c6e"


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
    *,
    category: str = "Votre compte",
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

    html_paragraphs = "".join(f'<p style="margin:0 0 16px">{escape(p)}</p>' for p in paragraphs)
    html_action = ""
    if action:
        url = escape(action.url)
        html_action = f"""
        <table role="presentation" cellspacing="0" cellpadding="0" style="margin:24px 0">
          <tr><td bgcolor="{_ACCENT}" style="border-radius:32px;mso-padding-alt:15px 24px">
            <a href="{url}" style="display:inline-block;padding:15px 24px;color:#ffffff;
              text-decoration:none;font-size:16px;font-weight:bold;line-height:22px">
              {escape(action.label)} &nbsp;→</a>
          </td></tr>
        </table>
        <p style="margin:0;font-size:13px;line-height:20px;color:#536662">
          Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur.<br>
          <a href="{url}" style="color:#075f55;word-break:break-all">{url}</a>
        </p>"""
    # Tables et styles intégrés pour les clients de messagerie sans feuille de style.
    html = f"""<!doctype html>
<html lang="fr"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{escape(subject)}</title>
</head>
<body style="margin:0;background:#f5f6f4;font-family:Arial,Helvetica,sans-serif;color:#19332f">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#f5f6f4">
<tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#ffffff"
 style="max-width:580px;border-radius:24px;table-layout:fixed;overflow-wrap:anywhere">
<tr><td bgcolor="#173e38" style="padding:26px 6%;border-radius:24px 24px 0 0">
  <div style="color:#ffffff;font-weight:bold;letter-spacing:4px;font-size:21px">IOLTY</div>
  <div style="margin-top:22px;color:#ffebc7;font-size:12px;letter-spacing:1.6px;
    text-transform:uppercase">{escape(category)}</div>
  <h1 style="margin:9px 0 0;color:#ffffff;font:normal 30px/36px Georgia,serif">
    {escape(subject)}</h1>
</td></tr>
<tr><td style="padding:30px 6%;font-size:16px;line-height:25px">
  <p style="margin:0 0 16px;font-weight:bold">{escape(hello)}</p>
  {html_paragraphs}{html_action}
</td></tr>
<tr><td style="padding:0 6% 26px">
  <p style="border-top:1px solid #dce6e2;padding-top:18px;margin:0;
    color:#536662;font-size:13px;line-height:20px">{escape(footer)}</p>
</td></tr>
</table>
</td></tr></table>
</body></html>"""
    return OutgoingEmail(to=to, subject=f"IOLTY — {subject}", text="\n".join(text_lines), html=html)

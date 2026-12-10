"""Scribd : connexion manuelle dans un profil Chromium persistant, puis import manuel.

Ce module ne fait AUCUNE recherche ni aucun téléchargement automatique sur Scribd :
le robots.txt de Scribd interdit aux robots /search? et /document_downloads/.
L'utilisateur cherche et télécharge lui-même avec le bouton officiel, dans la fenêtre ouverte
par `python main.py login --source scribd`, puis importe les fichiers avec
`python main.py import --source scribd --dir data/inbox/scribd`.

Le mot de passe est saisi par l'utilisateur dans la page de Scribd : l'outil ne le lit ni ne
l'enregistre. Seul le profil du navigateur (cookies de session) est conservé dans
data/browser/scribd, dossier exclu de git.
"""
from __future__ import annotations

from settings import BROWSER_PROFILES, DATA

PROFILE = BROWSER_PROFILES / "scribd"
INBOX = DATA / "inbox" / "scribd"
HOME = "https://www.scribd.com/"
LOGIN = "https://www.scribd.com/login"


def _logged_in(context) -> bool:
    """Session valide si Scribd a posé un cookie d'utilisateur connecté."""
    names = {c["name"] for c in context.cookies("https://www.scribd.com")}
    return any(n in names for n in ("_scribd_session_user", "remember_user_token", "user_id",
                                    "logged_in"))


def login(wait_for_user) -> bool:
    """Ouvre Scribd ; l'utilisateur se connecte puis valide dans le terminal."""
    from playwright.sync_api import sync_playwright

    PROFILE.mkdir(parents=True, exist_ok=True)
    INBOX.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        ctx = pw.chromium.launch_persistent_context(
            str(PROFILE), headless=False, accept_downloads=True, downloads_path=str(INBOX))
        page = ctx.pages[0] if ctx.pages else ctx.new_page()
        page.goto(HOME if _logged_in(ctx) else LOGIN)
        wait_for_user()
        ok = _logged_in(ctx)
        ctx.close()
    return ok


def browse(wait_for_user) -> None:
    """Ouvre la session Scribd pour une recherche et des téléchargements faits à la main."""
    from playwright.sync_api import sync_playwright

    INBOX.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        ctx = pw.chromium.launch_persistent_context(
            str(PROFILE), headless=False, accept_downloads=True, downloads_path=str(INBOX))
        page = ctx.pages[0] if ctx.pages else ctx.new_page()

        def save(download):
            download.save_as(str(INBOX / download.suggested_filename))

        page.on("download", save)
        ctx.on("page", lambda p: p.on("download", save))
        page.goto(HOME)
        wait_for_user()
        ctx.close()


def check_session() -> bool | None:
    """Vérifie la session sans ouvrir de fenêtre. None si aucun profil n'existe."""
    if not PROFILE.exists():
        return None
    from playwright.sync_api import sync_playwright

    with sync_playwright() as pw:
        ctx = pw.chromium.launch_persistent_context(str(PROFILE), headless=True)
        ok = _logged_in(ctx)
        ctx.close()
    return ok

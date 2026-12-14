"""Actualise les codes MFA locaux sans modifier la sécurité de l'application."""

from __future__ import annotations

import argparse
import base64
import fcntl
import hashlib
import hmac
import json
import os
import re
import struct
import tempfile
import time
from datetime import UTC, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "comptes-dev.local"
MANIFEST = OUT / "comptes.json"
CREDENTIALS = ROOT / "comptes-dev.env.local"
PAGE = OUT / "codes-mfa.html"
INTERVAL = 30


def code_at(secret: str, step: int) -> str:
    clean = secret.strip().upper()
    key = base64.b32decode(clean + "=" * (-len(clean) % 8))
    digest = hmac.new(key, struct.pack(">Q", step), hashlib.sha1).digest()
    offset = digest[-1] & 15
    value = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return f"{value % 1_000_000:06d}"


def private_write(path: Path, content: str) -> None:
    with tempfile.NamedTemporaryFile(
        mode="w", encoding="utf-8", dir=path.parent, delete=False
    ) as tmp:
        tmp.write(content)
        name = tmp.name
    os.chmod(name, 0o600)
    os.replace(name, path)


def live_page(accounts: list[dict[str, object]]) -> str:
    exported = [{"email": a["email"], "secret": a["mfa_secret"]} for a in accounts]
    payload = json.dumps(exported, ensure_ascii=False).replace("<", "\\u003c")
    return r"""<!doctype html>
<html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Codes MFA IOLTY — développement</title>
<style>
body{font:16px system-ui;background:#f4f6f8;color:#15232f;max-width:820px;margin:40px auto;padding:0 20px}
h1{font-size:28px}p{line-height:1.5}.row{display:flex;align-items:center;justify-content:space-between;
background:white;border:1px solid #dce2e6;border-radius:12px;padding:20px;margin:12px 0;gap:16px;flex-wrap:wrap}
code{font:700 30px monospace;letter-spacing:4px;user-select:all}button{border:0;border-radius:8px;
background:#14384d;color:white;padding:10px 16px;cursor:pointer}#timer{font-weight:700;color:#165b48}
</style>
<h1>Codes MFA — développement IOLTY</h1>
<p>Codes actualisés automatiquement toutes les 30 secondes. Chaque code ne fonctionne qu'une fois.
Saisissez-le dans « Code à 6 chiffres » pour le compte correspondant.</p>
<p id="timer" role="status">Chargement des codes…</p><main id="accounts"></main>
<p>Cette page calcule les codes sur cet appareil. Vous pouvez aussi importer la clé MFA du fichier
<code style="font-size:15px;letter-spacing:0">comptes-dev.env.local</code> dans votre application d'authentification.</p>
<script>
const accounts = __ACCOUNTS__;
const rows = accounts.map(a => {
  const row=document.createElement('section');row.className='row';
  const email=document.createElement('span');email.textContent=a.email;
  const code=document.createElement('code');code.textContent='------';code.dataset.email=a.email;
  const copy=document.createElement('button');copy.textContent='Copier';
  copy.onclick=async()=>{try{await navigator.clipboard.writeText(code.textContent);copy.textContent='Copié';
    setTimeout(()=>copy.textContent='Copier',1500)}catch{const r=document.createRange();r.selectNodeContents(code);
    const s=window.getSelection();s.removeAllRanges();s.addRange(r)}};
  row.append(email,code,copy);document.getElementById('accounts').append(row);return {a,code};
});
function decode(s){let bits=0,value=0;const out=[];for(const c of s.replace(/[ =]/g,'').toUpperCase()){
  value=(value<<5)|'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c);bits+=5;
  if(bits>=8){out.push((value>>>(bits-8))&255);bits-=8}}return new Uint8Array(out)}
let last=-1;
async function refresh(){
  const step=Math.floor(Date.now()/30000);
  if(step!==last){
    for(const {a,code} of rows){
      const key=await crypto.subtle.importKey('raw',decode(a.secret),{name:'HMAC',hash:'SHA-1'},false,['sign']);
      const counter=new ArrayBuffer(8);new DataView(counter).setBigUint64(0,BigInt(step));
      const hash=new Uint8Array(await crypto.subtle.sign('HMAC',key,counter));const o=hash[19]&15;
      const value=(((hash[o]&127)<<24)|(hash[o+1]<<16)|(hash[o+2]<<8)|hash[o+3])%1000000;
      code.textContent=String(value).padStart(6,'0');code.dataset.step=step;
    }last=step;
  }
  document.getElementById('timer').textContent=`Changement dans ${30-Math.floor(Date.now()/1000)%30} secondes`;
}
function failed(){document.getElementById('timer').textContent=
  'Ouvrez cette page localement dans un navigateur récent, ou lancez python3 scripts/codes-mfa-dev.py --watch.'}
refresh().catch(failed);setInterval(()=>refresh().catch(failed),1000);
</script></html>
""".replace("__ACCOUNTS__", payload)


def update(quiet: bool) -> None:
    data = json.loads(MANIFEST.read_text())
    if data.get("environment") != "development" or data.get("database") != "iolty":
        raise SystemExit("Réservé aux comptes locaux de développement.")
    accounts = [a for a in data["accounts"] if a.get("mfa_secret")]
    step = int(time.time()) // INTERVAL
    generated = datetime.now(UTC).isoformat()
    expires = datetime.fromtimestamp((step + 1) * INTERVAL, UTC).isoformat()
    env = CREDENTIALS.read_text()
    fields = {"MFA_CODES_GENERATED_AT": generated, "MFA_CODES_VALID_UNTIL": expires}
    for account in accounts:
        code = code_at(account["mfa_secret"], step)
        account["mfa_code"] = code
        account["mfa_code_valid_until"] = expires
        prefix = f"{account['role']}_{account['number']:02d}"
        fields[f"{prefix}_MFA_CODE"] = code
        if not quiet:
            print(f"{account['email']} : {code}")
    for key, value in fields.items():
        pattern = rf"^{re.escape(key)}=.*$"
        if re.search(pattern, env, re.MULTILINE):
            env = re.sub(
                pattern,
                lambda _, key=key, value=value: f"{key}={value}",
                env,
                flags=re.MULTILINE,
            )
        else:
            env = env.rstrip() + f"\n{key}={value}\n"
    data["mfa_codes_generated_at"] = generated
    data["mfa_codes_valid_until"] = expires
    private_write(CREDENTIALS, env)
    private_write(MANIFEST, json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    private_write(PAGE, live_page(accounts))
    if not quiet:
        print(f"Expiration UTC : {expires}")
        print(f"Page avec actualisation automatique : {PAGE}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--watch", action="store_true", help="Actualiser les fichiers toutes les 30 s"
    )
    parser.add_argument(
        "--quiet", action="store_true", help="Ne pas afficher les codes au terminal"
    )
    args = parser.parse_args()
    if not MANIFEST.exists() or not CREDENTIALS.exists():
        raise SystemExit(
            "Les fichiers des comptes locaux doivent être créés avant cette commande."
        )
    with (OUT / ".codes-mfa.lock").open("w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise SystemExit("L'actualisation des codes est déjà active.") from None
        previous = -1
        try:
            while True:
                step = int(time.time()) // INTERVAL
                if step != previous:
                    update(args.quiet)
                    previous = step
                if not args.watch:
                    break
                time.sleep(1)
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()

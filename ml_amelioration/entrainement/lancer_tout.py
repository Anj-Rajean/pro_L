"""Lance tous les entraînements, deux à la fois. Un nom de script en argument n'en lance qu'un."""

import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ICI = Path(__file__).resolve().parent
# ML04 lit augmentation.csv, produit par augmenter_ml04.py (à relancer seulement si le train change).
SCRIPTS = ["ml04_etapes", "ml05_main_oeuvre", "ml06_materiaux", "ml07_quantites", "ml07_champs", "ml05_champs", "plafonds", "boucle_champs", "boucle_retenus", "complet", "ml02_v2_materiaux", "relationnel"]


def lancer(nom: str) -> int:
    # Sans cette limite, chaque script prend tous les cœurs et ils se ralentissent entre eux.
    env = {**os.environ, "OMP_NUM_THREADS": str(max(1, (os.cpu_count() or 2) // 4))}
    r = subprocess.run([sys.executable, f"{nom}.py"], cwd=ICI, capture_output=True, text=True, env=env)
    print(f"{'ok    ' if r.returncode == 0 else 'ÉCHEC '}{nom}" + ("" if r.returncode == 0 else f"\n{r.stderr}"), flush=True)
    return r.returncode


if __name__ == "__main__":
    if lancer("corriger_devis") or lancer("preparer_mada"):  # tables malgaches lues par les autres scripts
        sys.exit(1)
    with ThreadPoolExecutor(2) as groupe:
        sys.exit(max(groupe.map(lancer, sys.argv[1:] or SCRIPTS)))

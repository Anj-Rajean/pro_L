"""Tableau avant / après de ML01 à ML07 sur données malgaches réelles, lu dans les metriques.json."""

import json

from commun import MODELES


def lire(dossier: str) -> dict:
    return json.loads((MODELES / dossier / "metriques.json").read_text(encoding="utf-8"))


def main() -> None:
    complet, lignes = lire("complet"), []
    for code, nom in (("ML01", "prix au m²"), ("ML02", "durée prévue"), ("ML03", "acier, toiture, carrelage")):
        b = complet[code]
        lignes.append((code, nom, b["documents"], b["valeurs"], b["avant"], b["apres"], b["retenu"]))
        if 0 < b["avant"]["maisons"]["n"] < b["valeurs"]:
            lignes.append((code, "dont maisons de 40 à 500 m²", "", b["avant"]["maisons"]["n"], b["avant"]["maisons"], b["apres"]["maisons"], ""))
    lignes.append(("ML04", "durée d'étape", 0, 0, None, None, lire("ml04_stage_duration")["modele_retenu"]))
    for code, nom, dossier in (("ML05", "heures par unité", "ml05_task_duration"), ("ML06", "matériaux par unité", "ml06_task_materials"), ("ML07", "quantité de travaux", "ml07_task_quantity")):
        m = lire(dossier)
        lignes.append((code, nom, m["projets_reels"], m["avant"]["n"], m["avant"], m["apres"], m["modele_retenu"]))
    print("| Modèle | Mesure réelle | Documents | Valeurs | Écart médian avant | Candidat | Écart log moyen avant | Candidat | Retenu |\n|---|---|---|---|---|---|---|---|---|")
    for code, nom, documents, n, avant, apres, retenu in lignes:
        chiffres = [f"{avant['ecart_median_pct']:.1f} %", f"{apres['ecart_median_pct']:.1f} %", f"{avant['mae_log']:.3f}", f"{apres['mae_log']:.3f}"] if avant else ["non testable"] * 4
        print("| " + " | ".join(map(str, [code, nom, documents, n, *chiffres, retenu])) + " |")


if __name__ == "__main__":
    main()

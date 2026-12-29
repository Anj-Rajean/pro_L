"""Tableau avant / après de ML01 à ML07 sur données malgaches réelles, lu dans les metriques.json."""

import json
import math
from statistics import median

from commun import APPLICATION, MODELES


def lire(dossier: str) -> dict:
    return json.loads((MODELES / dossier / "metriques.json").read_text(encoding="utf-8"))


def ecart(valeurs: list[tuple[float, float]]) -> float:
    """Écart médian en %, même définition que pour les autres modèles : exp(médiane de |log(estimé ÷ réel)|) − 1."""
    return (math.exp(median(abs(math.log(estime / reel)) for estime, reel in valeurs)) - 1) * 100


def ecrire_evaluation() -> None:
    """Écart mesuré des modèles installés, affiché par l'application à côté de chaque estimation."""
    complet, m4, m5, m6 = lire("complet"), lire("ml04_stage_duration"), lire("ml05_task_duration"), lire("ml06_task_materials")
    m7 = json.loads((APPLICATION / "ml07_task_quantity" / "metriques.json").read_text(encoding="utf-8"))["evaluation"]

    def retenu(b: dict, choix: str) -> dict:
        e = b["avant" if choix.startswith("départ") else "apres"]
        return {"ecart_pct": round(e["ecart_median_pct"], 1), "valeurs": e["n"]}

    bilan = {code: retenu(complet[code], complet[code]["retenu"]) for code in ("ML01", "ML02", "ML03")}
    bilan |= {code: retenu(m, m["modele_retenu"]) for code, m in (("ML04", m4), ("ML05", m5), ("ML06", m6))}
    bilan["ML07"] = {"ecart_pct": round(m7["ecart_median_pct"], 1), "valeurs": m7["n"]}
    etapes: dict[str, list[tuple[float, float]]] = {}
    for e in m4["par_etape"]:
        etapes.setdefault(e["etape"], []).append((e["apres"], e["reel"]))
    bilan["ML04"]["par_cle"] = {c: {"ecart_pct": round(ecart(v), 1), "valeurs": len(v)} for c, v in sorted(etapes.items())}
    bilan["ML05"]["par_cle"] = {
        c: {"ecart_pct": round(v["apres_ecart_median_pct" if c in m5["cles_recalees"] else "avant_ecart_median_pct"], 1), "valeurs": v["n"]} for c, v in m5["par_cle"].items()
    }
    bilan["ML06"]["par_cle"] = {t: {"ecart_pct": round(v["ecart_median_pct"], 1), "valeurs": v["n"]} for t, v in m6["par_tache"].items()}
    (APPLICATION / "evaluation.json").write_text(json.dumps(bilan, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> None:
    complet, lignes = lire("complet"), []
    for code, nom in (("ML01", "prix au m²"), ("ML02", "durée prévue"), ("ML03", "acier, toiture, carrelage")):
        b = complet[code]
        lignes.append((code, nom, b["documents"], b["valeurs"], b["avant"], b["apres"], b["retenu"]))
        if 0 < b["avant"]["maisons"]["n"] < b["valeurs"]:
            lignes.append((code, "dont maisons de 40 à 500 m²", "", b["avant"]["maisons"]["n"], b["avant"]["maisons"], b["apres"]["maisons"], ""))
    for code, nom, dossier in (("ML04", "durée d'étape", "ml04_stage_duration"), ("ML05", "heures par unité", "ml05_task_duration"), ("ML06", "matériaux par unité", "ml06_task_materials")):
        m = lire(dossier)
        lignes.append((code, nom, m["projets_reels"], m["avant"]["n"], m["avant"], m["apres"], m["modele_retenu"]))
    # ML07 est installé sous forme de formules de métier : son score est celui des formules, pas du dernier essai appris.
    m7 = json.loads((APPLICATION / "ml07_task_quantity" / "metriques.json").read_text(encoding="utf-8"))["evaluation"]
    lignes.append(("ML07", "quantité de travaux", m7["documents"], m7["n"], lire("ml07_task_quantity")["avant"], m7, "formules de métier"))
    print("| Modèle | Mesure réelle | Documents | Valeurs | Écart médian avant | Candidat | Écart log moyen avant | Candidat | Retenu |\n|---|---|---|---|---|---|---|---|---|")
    for code, nom, documents, n, avant, apres, retenu in lignes:
        chiffres = [f"{avant['ecart_median_pct']:.1f} %", f"{apres['ecart_median_pct']:.1f} %", f"{avant['mae_log']:.3f}", f"{apres['mae_log']:.3f}"]
        print("| " + " | ".join(map(str, [code, nom, documents, n, *chiffres, retenu])) + " |")


if __name__ == "__main__":
    main()

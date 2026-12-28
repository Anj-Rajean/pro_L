"""Graphes de diagnostic sur devis réels, écrits dans ../graphes/. Demande matplotlib (absent de backend/.venv et de ml/.venv)."""

import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

ESPACE = Path(__file__).resolve().parent.parent
BLEU, ORANGE, ENCRE, GRIS, TRAIT = "#257de0", "#f47230", "#191919", "#666666", "#e4e4e4"
NOMS = {"E02-T01": "Remblai", "E02-T02": "Fouille", "E02-T03": "Béton de fondation", "E03-T03": "Béton de structure", "E03-T04": "Murs", "E03-T05": "Acier", "E03-T06": "Coffrage",
        "E03-T12": "Toiture", "E04-T09": "Enduit", "E04-T10": "Points électriques", "E05-T07": "Carrelage", "E05-T08": "Peinture", "E05-T16": "Équipements sanitaires"}
plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 10, "text.color": ENCRE, "axes.labelcolor": GRIS, "xtick.color": GRIS, "ytick.color": ENCRE,
                     "axes.spines.top": False, "axes.spines.right": False, "axes.spines.left": False, "axes.edgecolor": TRAIT})
lire = lambda chemin: json.loads((ESPACE / "models" / chemin).read_text(encoding="utf-8"))
pct = lambda e: float((np.exp(np.median(np.abs(e))) - 1) * 100)


def halteres(lignes: list[tuple[str, float, float]], titre: str, noms: tuple[str, str], fichier: str) -> None:
    fig, ax = plt.subplots(figsize=(9, 0.48 * len(lignes) + 1.9), layout="constrained")
    for y, (_, avant, apres) in enumerate(reversed(lignes)):
        ax.plot([avant, apres], [y, y], color="#c9c9c9", lw=2, zorder=1)
        ax.scatter(avant, y, s=70, color=ORANGE, edgecolor="white", linewidth=1.5, zorder=2, label=noms[0] if y == 0 else None)
        ax.scatter(apres, y, s=70, color=BLEU, edgecolor="white", linewidth=1.5, zorder=3, label=noms[1] if y == 0 else None)
        droite = avant >= apres
        ax.annotate(f"{avant:.0f} %", (avant, y), xytext=(9 if droite else -9, 0), textcoords="offset points", va="center", ha="left" if droite else "right", fontsize=9, color=GRIS)
        ax.annotate(f"{apres:.0f} %", (apres, y), xytext=(-9 if droite else 9, 0), textcoords="offset points", va="center", ha="right" if droite else "left", fontsize=9)
    ax.axvline(20, color=ENCRE, lw=1, ls=(0, (4, 3)), zorder=0)
    ax.text(20, len(lignes) - 0.35, "objectif 20 %", ha="center", va="bottom", fontsize=9)
    ax.set_yticks(range(len(lignes)), [l[0] for l in reversed(lignes)])
    ax.set_ylim(-0.6, len(lignes) - 0.1)
    ax.set_xlim(-6, max(max(l[1:]) for l in lignes) * 1.12)
    ax.set_xlabel("Écart médian avec le devis réel, document jugé écarté (%)")
    ax.grid(axis="x", color=TRAIT, lw=0.8)
    ax.set_axisbelow(True)
    ax.tick_params(length=0)
    ax.set_title(titre, loc="left", fontsize=13, pad=30)
    ax.legend(loc="lower left", bbox_to_anchor=(0, 1.0), ncol=2, frameon=False, fontsize=9, borderaxespad=0.6)
    fig.savefig(ESPACE / "graphes" / fichier, dpi=150)
    plt.close(fig)


def main() -> None:
    c, e = lire("complet/metriques.json"), pd.read_csv(ESPACE / "models/ml07_task_quantity/ecarts_champs.csv")
    m5, m6 = lire("ml05_task_duration/metriques.json"), lire("ml06_task_materials/metriques.json")
    med = "ecart_median_pct"
    halteres([("ML01 prix (13 documents)", c["ML01"]["avant"][med], c["ML01"]["apres"][med]), ("ML02 durée (7)", c["ML02"]["avant"][med], c["ML02"]["apres"][med]),
              ("ML03 acier, toiture, carrelage (13)", c["ML03"]["avant"][med], c["ML03"]["apres"][med]),
              ("ML05 heures par unité (13)", m5["avant"][med], m5["apres"][med]), ("ML06 matériaux (11)", m6["avant"][med], m6["apres"][med]),
              ("ML07 quantités, champs liés (13)", pct(e["app"]), pct(e.D))],
             "Seul ML06 passe sous 20 % d’écart", ("application", "candidat"), "erreur_par_modele.png")
    maisons = e[e.maison]
    lignes = [(f"{NOMS[a]} ({len(g)})", pct(g["app"]), pct(g.D)) for a, g in maisons.groupby("activity_id") if len(g) >= 5]
    halteres(sorted(lignes, key=lambda l: l[2]), "ML07, maisons : résultats par ouvrage (nombre de bâtiments)", ("application", "champs liés (variante D)"), "ml07_par_ouvrage.png")

    fig, axes = plt.subplots(1, 2, figsize=(10.5, 5.4), sharex=True, sharey=True, layout="constrained")
    lim = np.array([0.5, 100000])
    for ax, v, titre in ((axes[0], "app", "Application : surface seule"), (axes[1], "D", "Variante D : niveaux et tâches liées")):
        ax.fill_between(lim, lim * 0.8, lim * 1.2, color="#eeeeee", lw=0, zorder=0)
        ax.plot(lim, lim, color=GRIS, lw=1, zorder=1)
        ax.scatter(e.reel, e.reel * np.exp(e[v]), s=34, color=BLEU, edgecolor="white", linewidth=0.8, zorder=2)
        part = (np.abs(np.expm1(e[v])) < 0.2).mean() * 100
        ax.set(xscale="log", yscale="log", xlim=lim, ylim=lim, xlabel="Quantité du devis réel (unité de l’ouvrage)")
        ax.set_title(f"{titre}\n{part:.0f} % des valeurs dans la bande de ±20 %", loc="left", fontsize=11)
        ax.grid(color=TRAIT, lw=0.6)
        ax.set_axisbelow(True)
        ax.tick_params(length=0, which="both", labelleft=ax is axes[0])
    axes[0].set_ylabel("Quantité prédite")
    fig.suptitle("ML07 : prédit contre réel", x=0.01, ha="left", fontsize=13)
    fig.savefig(ESPACE / "graphes" / "ml07_predit_reel.png", dpi=150)


if __name__ == "__main__":
    main()

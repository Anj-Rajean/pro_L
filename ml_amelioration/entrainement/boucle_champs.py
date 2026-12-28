"""Boucle d'ajout et de retrait de champs pour les modèles au-dessus de 20 % d'écart (ML01, ML02, ML03, ML05, ML07).

À chaque tour, la boucle essaie d'ajouter, de retirer ou d'échanger un champ, réapprend et garde le meilleur essai.
Elle s'arrête quand plus aucun essai ne réduit l'écart. Seuls des documents malgaches réels servent ici.

Deux précautions, car il y a peu de documents :
- un document est toujours prédit sans lui ;
- la boucle entière est refaite sans le document jugé : le choix des champs ne profite donc pas au score « jugé ».
L'écart « vu par la boucle » est celui sur lequel elle a choisi : il est optimiste et n'est pas un résultat.

Un champ `base` divise la grandeur (kg d'acier par m³ de béton) ; un champ `effet` a un coefficient appris.
"""

import json
from dataclasses import dataclass, field

import joblib
import numpy as np
import pandas as pd

from commun import DONNEES, MODELES, resume
from donnees_reelles import durees, prix
from ml07_champs import SURFACE_MAX

BUT = 20.0
GAIN = 0.02  # réduction minimale de l'écart moyen (log) pour poursuivre la boucle
RIDGE = 1.0
MINIMUM = 3  # documents nécessaires pour apprendre une grandeur
MAX_EFFETS = 2


@dataclass
class Essai:
    """`d` : document, cle, y (log de la grandeur), juge (bool), et une colonne par champ (log ou 0/1)."""

    code: str
    d: pd.DataFrame
    bases: list[str]
    effets: list[str]
    depart: tuple[str, frozenset] = ("", frozenset())
    reserves: dict[str, list[str]] = field(default_factory=dict)  # bases propres à une clé


def apprendre(a: pd.DataFrame, base: str, effets: list[str]):
    """Médiane des documents, plus un coefficient (ridge) par effet. Chaque document pèse autant."""
    y = a.y - (a[base] if base else 0)
    poids = 1 / a.groupby("document").y.transform("size").to_numpy()
    if effets:
        x = a[effets].to_numpy(float)
        m = np.average(x, axis=0, weights=poids)
        s = np.sqrt(np.average((x - m) ** 2, axis=0, weights=poids))
        s[s == 0] = 1
        z, cy = (x - m) / s, y - np.average(y, weights=poids)
        b = np.linalg.solve((z * poids[:, None]).T @ z + RIDGE * np.eye(len(effets)), (z * poids[:, None]).T @ cy) / s
    else:
        b = np.zeros(0)
    reste = y - (a[effets].to_numpy(float) @ b if effets else 0)
    return float(reste.groupby(a.document).median().median()), b


def predire(autres: pd.DataFrame, x: pd.Series, base: str, effets: frozenset, repli: str) -> float:
    """Prédit la ligne x ; un champ absent du document est ignoré et la base revient à celle de départ."""
    if base and pd.isna(x[base]):
        base = repli
    presents = [e for e in sorted(effets) if pd.notna(x[e])]
    a = autres.dropna(subset=[c for c in [base, *presents] if c])
    if a.document.nunique() < MINIMUM - 1:
        return np.nan
    c, b = apprendre(a, base, presents)
    return c + (x[base] if base else 0) + float(x[presents].to_numpy(float) @ b if presents else 0)


def ecarts(d: pd.DataFrame, choix, repli: str) -> pd.Series:
    """Écart (log) de chaque ligne jugée, prédite sans son document."""
    base, effets = choix
    s = {i: predire(d[d.document != x.document], x, base, effets, repli) - x.y for i, x in d[d.juge].iterrows()}
    return pd.Series(s, dtype=float)


def boucle(d: pd.DataFrame, bases: list[str], effets: list[str], depart, journal: list | None = None):
    """Ajoute, retire ou échange un champ tant que l'écart baisse."""
    n = d.juge.sum()
    connu = lambda c: d.loc[d.juge, c].notna().sum() >= 2 * n / 3
    bases, effets = [b for b in bases if not b or connu(b)], [e for e in effets if connu(e) and d[e].nunique() > 1]
    vus = {}

    def note(c):
        if c not in vus:
            e = ecarts(d, c, depart[0]).abs()
            vus[c] = e.mean() if e.notna().sum() >= 0.9 * n and len(e) else np.inf
        return vus[c]

    actuel, tour = depart, 0
    while True:
        base, pris = actuel
        essais = [(b, pris) for b in bases if b != base]
        essais += [(b, pris | {e}) for b in {base, *bases} for e in effets if e not in pris and len(pris) < MAX_EFFETS]
        essais += [(base, pris - {e}) for e in pris]
        meilleur = min(essais, key=note, default=actuel)
        if journal is not None:
            journal.append({"tour": tour, "base": base, "effets": sorted(pris), "ecart_vu_mae_log": float(note(actuel)), "essais": len(essais)})
        if not essais or not note(meilleur) < note(actuel) * (1 - GAIN):
            return actuel
        actuel, tour = meilleur, tour + 1


def juger(e: Essai) -> tuple[pd.DataFrame, dict]:
    lignes, retenus = [], {}
    for cle, d in e.d.groupby("cle"):
        if d[d.juge].document.nunique() < MINIMUM:
            continue
        bases = e.reserves.get(cle, []) + e.bases
        journal = []
        final = boucle(d, bases, e.effets, e.depart, journal)
        vu, avant = ecarts(d, final, e.depart[0]), ecarts(d, e.depart, e.depart[0])
        for doc in d[d.juge].document.unique():
            reste = d[d.document != doc]
            choix = boucle(reste, bases, e.effets, e.depart) if reste[reste.juge].document.nunique() >= MINIMUM - 1 else e.depart
            for i, x in d[d.juge & (d.document == doc)].iterrows():
                lignes.append({"cle": cle, "document": doc, "reel": np.exp(x.y), "avant": avant[i], "vu": vu[i], "juge": predire(reste, x, *choix, e.depart[0]) - x.y,
                               "champs": " + ".join([choix[0], *sorted(choix[1])])})
        a = d.dropna(subset=[c for c in [final[0], *final[1]] if c])
        centre, b = apprendre(a, final[0], sorted(final[1]))
        retenus[cle] = {"base": final[0], "effets": dict(zip(sorted(final[1]), map(float, b))), "centre": centre, "documents": int(a.document.nunique()), "journal": journal}
    return pd.DataFrame(lignes).dropna(subset=["avant", "vu", "juge"]), retenus


# --- Tables réelles, une par modèle -------------------------------------------------------------

def emprises() -> pd.Series:
    """Emprise au sol écrite dans le document, vide sinon."""
    return pd.read_csv(DONNEES / "complet" / "reel_projets.csv").set_index("project_id").emprise_sol_m2


def quantites() -> pd.DataFrame:
    """Une ligne par bâtiment : quantités du devis et géométrie. Les grands immeubles n'aident qu'à apprendre les rapports entre tâches."""
    q = pd.read_csv(DONNEES / "ml07_task_quantity" / "mada_quantites.csv")
    # MG-WCS est une reconstruction : fondations à zéro au devis, 38 m² de murs neufs pour 511 m² d'enduit. Son gros œuvre n'est pas celui d'un bâtiment neuf.
    q = q[~((q.project_id == "MG-WCS") & q.activity_id.str.contains("E02|E03"))]
    w = q.pivot(index="project_id", columns="activity_id", values="work_quantity")
    f = q.groupby("project_id")[["document", "surface_m2", "num_floors"]].first()
    l = pd.read_csv(DONNEES / "ml07_task_quantity" / "reel_lignes_devis.csv")
    # MG-IV5 : quantités d'un seul niveau, écarté partout.
    l = l[~l.project_id.isin(w.index) & (l.project_id != "MG-IV5")]
    w = pd.concat([w, l.pivot_table(index="project_id", columns="activity_id", values="quantite", aggfunc="sum")])
    w["document"] = f.document.reindex(w.index).fillna(pd.Series(w.index, w.index))
    w["surface"], niveaux = f.surface_m2.reindex(w.index), f.num_floors.reindex(w.index)
    w["emprise"], w["niveaux"] = emprises().reindex(w.index).fillna(w.surface / niveaux), niveaux
    w["béton total"] = w["E02-T03"] + w["E03-T03"]
    w[["wc", "portes"]] = pd.read_csv(DONNEES / "complet" / "reel_projets.csv").set_index("project_id")[["nombre_wc", "nombre_portes"]].reindex(w.index)
    w["dans_domaine"] = w.surface <= SURFACE_MAX
    return w


GEOMETRIE = ["surface", "emprise"]
LIENS = {
    "E02-T01": ["E02-T02", "E02-T03"], "E02-T02": ["E02-T03"], "E02-T03": ["E02-T02"], "E02-T05": ["E02-T03"],
    "E03-T03": ["E02-T03"], "E03-T05": ["E03-T03", "béton total", "E03-T06"], "E03-T06": ["E03-T03", "béton total"],
    "E03-T12": [], "E04-T09": ["E03-T04"], "E05-T08": ["E04-T09", "E03-T04"], "E05-T16": ["E05-T07"], "E05-T07": [], "E03-T04": [], "E04-T10": [],
}


def ml07() -> Essai:
    w = quantites()
    num = [c for c in w if c not in ("document", "dans_domaine")]
    lw = np.log(w[num].astype(float))
    morceaux = []
    for a in LIENS:
        t = lw[lw[a].notna()].copy()
        t["y"], t["cle"], t["document"], t["juge"] = t[a], a, w.document, w.dans_domaine
        t["façade"] = t.emprise / 2 + t.niveaux  # périmètre d'un plan carré × niveaux ; la constante est apprise
        morceaux.append(t)
    return Essai("ML07", pd.concat(morceaux, ignore_index=True), GEOMETRIE, ["niveaux", "surface"], ("surface", frozenset()), LIENS)


def ml03() -> Essai:
    w = quantites()
    lw = np.log(w[[c for c in w if c not in ("document", "dans_domaine")]].astype(float))
    q = pd.read_csv(DONNEES / "complet" / "mada_quantites.csv")
    t = q[["document", "project_id", "cle"]].assign(y=np.log(q.work_quantity), surface=np.log(q.surface_m2), niveaux=np.log(q.num_floors), emprise=np.log(q.project_id.map(emprises()).fillna(q.surface_m2 / q.num_floors)), juge=q.surface_m2 <= SURFACE_MAX)
    for c in ("E03-T03", "béton total", "E03-T06"):
        t[c] = lw[c].reindex(t.project_id).to_numpy()
    return Essai("ML03", t.reset_index(drop=True), GEOMETRIE, ["niveaux", "surface"], ("surface", frozenset()), {"total_fer_beton_kg": ["E03-T03", "béton total", "E03-T06"]})


def ml01() -> Essai:
    p = prix()
    d = pd.DataFrame({"document": p.document, "cle": "prix_m2", "y": np.log(p.reel), "juge": True, "surface": np.log(p.surface_m2), "niveaux": np.log(p.num_floors),
                      "devis d'étude": (p.origine == "devis").astype(float), "taxe comprise": (p.taxe == "TTC").astype(float)})
    return Essai("ML01", d.groupby("document", as_index=False).agg({c: "first" if c == "cle" else "max" if c == "juge" else "median" for c in d if c != "document"}), [""], ["surface", "niveaux", "devis d'étude", "taxe comprise"])


def lots() -> pd.DataFrame:
    """Montants HT par devis. Total = somme des lots. MG-AMR, sans fondations, n'a pas de gros œuvre complet."""
    l = pd.read_csv(DONNEES / "relationnel" / "reel_couts_par_lot.csv")
    l = l[l.project_id != "MG-AMR"]
    motifs = {"gros œuvre": r"STRUCTURE|SUPERTRUCTURE|OUVRAGES EN|^MA[CÇ]ONNERIE", "menuiseries": "MENUISERIE", "revêtements": r"REVETEMENT|ENDUIT|RAVALEMENT"}
    t = pd.DataFrame({"total": l.groupby("project_id").montant_ht_ar.sum()})
    for nom, motif in motifs.items():
        t[nom] = l[l.lot.str.contains(motif) & ~(l.lot.str.contains("STRUCTURE|^MA[CÇ]") & (nom != "gros œuvre"))].groupby("project_id").montant_ht_ar.sum()
    return t


def ml01_lots() -> Essai:
    t = lots()
    g = pd.read_csv(DONNEES / "complet" / "reel_projets.csv").set_index("project_id").reindex(t.index)
    d = pd.DataFrame({"document": t.index, "cle": "total", "y": np.log(t.total), "juge": True, "gros œuvre": np.log(t["gros œuvre"]),
                      "gros œuvre + menuiseries": np.log(t["gros œuvre"] + t.menuiseries), "gros œuvre + revêtements": np.log(t["gros œuvre"] + t["revêtements"]),
                      "niveaux": np.log(g.num_floors), "maison": g.building_type.fillna("").str.contains("maison|villa").astype(float)}).reset_index(drop=True)
    return Essai("ML01 + montant du gros œuvre", d, ["gros œuvre"], ["niveaux", "maison"], ("gros œuvre", frozenset()))


def ml01_deux_lots() -> Essai:
    e = ml01_lots()
    return Essai("ML01 + gros œuvre et un second lot", e.d, ["gros œuvre", "gros œuvre + menuiseries", "gros œuvre + revêtements"], [], ("gros œuvre", frozenset()))


def ml02() -> Essai:
    r = durees()
    d = pd.DataFrame({"document": r.document, "cle": "duree", "y": np.log(r.reel), "juge": True, "surface": np.log(r.surface_m2), "niveaux": np.log(r.num_floors),
                      "mesurée": r.nature_duree.str.startswith("mesur").astype(float)})
    return Essai("ML02", d, [""], ["surface", "niveaux", "mesurée"])


def ml05(rendement: bool, ouvriers: bool) -> Essai:
    h = pd.read_csv(DONNEES / "ml05_task_duration" / "mada_heures.csv")
    nom = h.designation.str.lower()
    d = pd.DataFrame({"document": h.document, "cle": h.task_code, "y": np.log(h.heures_par_unite), "juge": True,
                      "béton de propreté": nom.str.contains("propreté|200 kg").astype(float), "parpaing": nom.str.contains("parpaing|bloc").astype(float),
                      "mur mince": nom.str.contains("10 cm|10x|15 cm").astype(float), "engin": nom.str.contains("mécanique").astype(float),
                      "rendement": -np.log(h.work_quantity), "ouvriers qualifiés": np.log1p(h.heures_ouvrier_specialise / 8)})
    effets = ["béton de propreté", "parpaing", "mur mince", "engin"] + (["ouvriers qualifiés"] if ouvriers else [])
    titre = "ML05" + (" + rendement" if rendement else "") + (" + ouvriers qualifiés" if ouvriers else "")
    return Essai(titre, d, ["", "rendement"] if rendement else [""], effets)


ESSAIS = [ml01, ml01_lots, ml01_deux_lots, ml02, ml03, lambda: ml05(False, False), lambda: ml05(False, True), lambda: ml05(True, False), lambda: ml05(True, True), ml07]


def bilan(e: pd.Series) -> dict:
    return {**resume(e), "part_sous_20_pct": float((np.abs(np.expm1(e)) < 0.2).mean() * 100)}


def traiter(i: int) -> tuple[str, dict, dict, pd.DataFrame]:
    e = ESSAIS[i]()
    l, retenus = juger(e)
    m = {"documents": int(l.document.nunique()), **{c: bilan(l[c]) for c in ("avant", "vu", "juge")}}
    m["but_atteint"] = m["juge"]["ecart_median_pct"] < BUT
    m["par_cle"] = {k: {"n": len(g), "documents": int(g.document.nunique()), **{c: round(resume(g[c])["ecart_median_pct"], 1) for c in ("avant", "vu", "juge")},
                        "champs": " + ".join(c for c in [retenus[k]["base"], *retenus[k]["effets"]] if c) or "aucun"} for k, g in l.groupby("cle")}
    return e.code, m, retenus, l.assign(modele=e.code)


def main() -> None:
    r = joblib.Parallel(n_jobs=6)(joblib.delayed(traiter)(i) for i in range(len(ESSAIS)))
    mesures, modeles = {c: m for c, m, _, _ in r}, {c: x for c, _, x, _ in r}
    sortie = MODELES / "boucle_champs"
    sortie.mkdir(parents=True, exist_ok=True)
    pd.concat([l for *_, l in r]).to_csv(sortie / "ecarts.csv", index=False)
    joblib.dump({"version": "boucle_1", "formules": modeles}, sortie / "boucle_champs.joblib", compress=3)
    (sortie / "metriques.json").write_text(json.dumps({"mesures": mesures, "formules": modeles}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    for c, m in mesures.items():
        print(f"\n{c:38} docs {m['documents']:2} n {m['juge']['n']:3} | avant {m['avant']['ecart_median_pct']:5.1f} | vu {m['vu']['ecart_median_pct']:5.1f} | JUGÉ {m['juge']['ecart_median_pct']:5.1f} % (moyen log {m['juge']['mae_log']:.2f}, sous 20 % : {m['juge']['part_sous_20_pct']:.0f} %) {'ATTEINT' if m['but_atteint'] else ''}")
        for k, v in m["par_cle"].items():
            print("   ", k, v)


if __name__ == "__main__":
    main()

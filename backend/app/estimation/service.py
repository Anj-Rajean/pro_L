"""Simulation (RG02), référentiel d'estimation et cycle de vie du modèle de prédiction."""

from __future__ import annotations

import csv
import io
import logging
import uuid
from collections import defaultdict
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Any, Protocol

from pydantic import ValidationError
from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.orm import Session

from app.audit import service as audit
from app.construction.models import ConstructionRequest
from app.core import clock
from app.core.errors import bad_request, conflict, not_found
from app.core.request_meta import ClientInfo
from app.estimation import engine
from app.estimation.defaults import REFERENCES
from app.estimation.models import (
    CostReference,
    Prediction,
    PredictionModel,
    ReferenceProject,
    Simulation,
)
from app.estimation.schemas import (
    CharacteristicsIn,
    EstimateOut,
    ImportResultOut,
    LinkedDemandOut,
    MaterialEstimate,
    PredictionModelOut,
    ReferenceOut,
    ReferenceProjectIn,
    ReferenceProjectOut,
    ReferencesUpdateIn,
    ResourcesOut,
    SimulationIn,
    SimulationOut,
    TrainIn,
)
from app.users.models import User

logger = logging.getLogger("iolty.estimation")

DISCLAIMER = (
    "Estimation indicative, non contractuelle : seul le devis établi par un ingénieur "
    "après étude technique engage les parties."
)
MIN_TRAINING_SAMPLES = 15
MAX_DURATION_MONTHS = 60  # borne de la contrainte SQL duration_range
ALGORITHM = "ridge"


class HasCharacteristics(Protocol):
    @property
    def surface(self) -> Decimal: ...
    @property
    def levels(self) -> int: ...
    @property
    def rooms(self) -> int: ...
    @property
    def construction_type(self) -> str: ...
    @property
    def roof_type(self) -> str: ...
    @property
    def finish_level(self) -> str: ...


def to_characteristics(source: HasCharacteristics) -> engine.Characteristics:
    return engine.Characteristics(
        surface=Decimal(source.surface),
        levels=source.levels,
        rooms=source.rooms,
        construction_type=source.construction_type,
        roof_type=source.roof_type,
        finish_level=source.finish_level,
    )


# --- Référentiel ------------------------------------------------------------------------


def seed_references(db: Session) -> None:
    """Crée les entrées manquantes, sans jamais réécrire une valeur existante."""
    existing = set(db.scalars(select(CostReference.code)))
    for position, ref in enumerate(REFERENCES):
        if ref.code not in existing:
            db.add(
                CostReference(
                    code=ref.code,
                    category=ref.category,
                    label=ref.label,
                    unit=ref.unit,
                    value=ref.value,
                    position=position,
                )
            )
    db.flush()


def reference_values(db: Session) -> dict[str, Decimal]:
    values = {r.code: r.value for r in db.scalars(select(CostReference))}
    # Une entrée absente (base non initialisée) retombe sur la valeur par défaut.
    for ref in REFERENCES:
        values.setdefault(ref.code, ref.value)
    return values


def list_references(db: Session) -> list[ReferenceOut]:
    rows = db.scalars(select(CostReference).order_by(CostReference.position))
    return [ReferenceOut.model_validate(r) for r in rows]


def update_references(
    db: Session, actor: User, body: ReferencesUpdateIn, client: ClientInfo
) -> list[ReferenceOut]:
    refs = {r.code: r for r in db.scalars(select(CostReference).with_for_update())}
    changes: dict[str, list[str]] = {}
    for item in body.items:
        ref = refs.get(item.code)
        if ref is None:
            raise bad_request("unknown_reference", f"Référence inconnue : {item.code}.", "items")
        if ref.unit == "coef." and not (Decimal("0.1") <= item.value <= Decimal(10)):
            raise bad_request(
                "invalid_value", "Un coefficient doit être compris entre 0,1 et 10.", "items"
            )
        if ref.unit == "%" and item.value > 100:
            raise bad_request("invalid_value", "Un pourcentage ne peut dépasser 100.", "items")
        if ref.value != item.value:
            changes[item.code] = [str(ref.value), str(item.value)]
            ref.value = item.value
            ref.updated_at = clock.utcnow()
            ref.updated_by_id = actor.id
    if changes:
        audit.record(
            db,
            "estimation.references_updated",
            actor_id=actor.id,
            client=client,
            details={"changes": changes},
        )
    db.commit()
    return list_references(db)


# --- Estimation -------------------------------------------------------------------------


def active_model(db: Session) -> PredictionModel | None:
    return db.scalar(select(PredictionModel).where(PredictionModel.active.is_(True)))


def _model_estimate(
    model: PredictionModel, c: engine.Characteristics, rules: engine.Estimate
) -> engine.Estimate | None:
    """Coût au m² et durée prédits par le modèle ; ressources recalculées sur ces valeurs."""
    x = engine.features(c)
    try:
        cost_m2 = engine.RidgeModel.from_json(model.parameters["cost_m2"]).predict(x)
        duration = engine.RidgeModel.from_json(model.parameters["duration"]).predict(x)
    except (KeyError, TypeError, ValueError, ArithmeticError):
        # Modèle enregistré dans un format incompatible : l'estimation par règles prend le relais.
        logger.exception("Modèle de prédiction v%s inutilisable", model.version)
        return None
    # Contrôle de cohérence : une prédiction aberrante est écartée (repli sur les règles).
    rules_m2 = float(rules.cost / c.surface)
    if not (0.3 * rules_m2 <= cost_m2 <= 3 * rules_m2) or not (0.5 <= duration <= 60):
        return None
    cost = (Decimal(str(cost_m2)) * c.surface).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    months = Decimal(str(duration)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
    return engine.Estimate(cost=cost, duration_months=months, warnings=list(rules.warnings))


def compute(db: Session, c: engine.Characteristics) -> tuple[str, int | None, engine.Estimate]:
    refs = reference_values(db)
    rules = engine.estimate_rules(c, refs)
    model = active_model(db)
    if model is not None:
        predicted = _model_estimate(model, c, rules)
        if predicted is not None:
            predicted.resources = engine.estimate_resources(
                c, refs, predicted.cost, predicted.duration_months
            )
            return "modele", model.version, predicted
    return "regles", None, rules


def _estimate_out(
    method: str, version: int | None, est: engine.Estimate, surface: Decimal
) -> EstimateOut:
    res = est.resources
    return EstimateOut(
        method=method,
        model_version=version,
        cost=est.cost,
        cost_per_m2=(est.cost / surface).quantize(Decimal("1"), rounding=ROUND_HALF_UP),
        duration_months=est.duration_months,
        resources=ResourcesOut(
            workers=res["workers"],
            worker_days=res["worker_days"],
            materials=[MaterialEstimate.model_validate(m) for m in res["materials"]],
        ),
        warnings=est.warnings,
        disclaimer=DISCLAIMER,
    )


def estimate(db: Session, body: CharacteristicsIn) -> EstimateOut:
    """Simulation d'un visiteur : calculée, jamais enregistrée."""
    c = to_characteristics(body)
    method, version, est = compute(db, c)
    return _estimate_out(method, version, est, c.surface)


def _present(db: Session, sims: list[Simulation]) -> list[SimulationOut]:
    """Simulations avec leur dernière estimation et les demandes qui en sont issues."""
    ids = [s.id for s in sims]
    latest = {
        p.simulation_id: p
        for p in db.scalars(
            select(Prediction)
            .where(Prediction.simulation_id.in_(ids))
            .order_by(Prediction.simulation_id, Prediction.created_at.desc())
            .ext(distinct_on(Prediction.simulation_id))
        )
    }
    linked: dict[uuid.UUID | None, list[LinkedDemandOut]] = defaultdict(list)
    for req in db.scalars(
        select(ConstructionRequest)
        .where(ConstructionRequest.simulation_id.in_(ids))
        .order_by(ConstructionRequest.number)
    ):
        linked[req.simulation_id].append(LinkedDemandOut(id=req.id, reference=req.reference))
    out = []
    for sim in sims:
        prediction = latest[sim.id]  # invariant : créée avec la simulation
        est = engine.Estimate(
            cost=prediction.cost,
            duration_months=prediction.duration_months,
            resources=prediction.resources,
            warnings=list(prediction.resources.get("warnings", [])),
        )
        out.append(
            SimulationOut(
                id=sim.id,
                label=sim.label,
                created_at=sim.created_at,
                estimated_at=prediction.created_at,
                demands=linked[sim.id],
                surface=sim.surface,
                levels=sim.levels,
                rooms=sim.rooms,
                construction_type=sim.construction_type,
                roof_type=sim.roof_type,
                finish_level=sim.finish_level,
                region=sim.region,
                estimate=_estimate_out(
                    prediction.method, prediction.model_version, est, sim.surface
                ),
            )
        )
    return out


def _predict(db: Session, sim: Simulation) -> None:
    method, version, est = compute(db, to_characteristics(sim))
    db.add(
        Prediction(
            kind="simulation",
            simulation_id=sim.id,
            method=method,
            model_version=version,
            cost=est.cost,
            duration_months=est.duration_months,
            resources={**est.resources, "warnings": est.warnings},
            status="informative",
            created_at=clock.utcnow(),
        )
    )


def create_simulation(db: Session, user: User, body: SimulationIn) -> SimulationOut:
    count = db.scalar(
        select(func.count()).select_from(Simulation).where(Simulation.user_id == user.id)
    )
    if (count or 0) >= 200:
        raise conflict("too_many_simulations", "200 simulations au maximum : supprimez-en.")
    sim = Simulation(user_id=user.id, **body.model_dump())
    db.add(sim)
    db.flush()
    _predict(db, sim)
    db.commit()
    return _present(db, [sim])[0]


def own_simulation(db: Session, user: User, sim_id: uuid.UUID) -> Simulation:
    sim = db.get(Simulation, sim_id)
    # Même réponse 404 que la ressource n'existe pas ou appartienne à un autre (pas d'IDOR).
    if sim is None or sim.user_id != user.id:
        raise not_found("Simulation introuvable.")
    return sim


def update_simulation(
    db: Session, user: User, sim_id: uuid.UUID, body: SimulationIn
) -> SimulationOut:
    sim = own_simulation(db, user, sim_id)
    values = body.model_dump()
    # Un simple changement de nom garde l'estimation affichée.
    changed = any(getattr(sim, k) != v for k, v in values.items() if k != "label")
    for key, value in values.items():
        setattr(sim, key, value)
    if changed:
        db.flush()
        _predict(db, sim)
    db.commit()
    return _present(db, [sim])[0]


def refresh_simulation(db: Session, user: User, sim_id: uuid.UUID) -> SimulationOut:
    """Nouvelle estimation avec le référentiel ou le modèle du moment."""
    sim = own_simulation(db, user, sim_id)
    _predict(db, sim)
    db.commit()
    return _present(db, [sim])[0]


def list_simulations(db: Session, user: User) -> list[SimulationOut]:
    sims = db.scalars(
        select(Simulation)
        .where(Simulation.user_id == user.id)
        .order_by(Simulation.created_at.desc())
    )
    return _present(db, list(sims))


def get_simulation(db: Session, user: User, sim_id: uuid.UUID) -> SimulationOut:
    return _present(db, [own_simulation(db, user, sim_id)])[0]


def delete_simulation(db: Session, user: User, sim_id: uuid.UUID) -> None:
    sim = own_simulation(db, user, sim_id)
    db.delete(sim)
    db.commit()


# --- Données de référence (apprentissage) -----------------------------------------------


def list_reference_projects(db: Session) -> list[ReferenceProjectOut]:
    rows = db.scalars(select(ReferenceProject).order_by(ReferenceProject.created_at.desc()))
    return [ReferenceProjectOut.model_validate(r) for r in rows]


def add_reference_project(
    db: Session, actor: User, body: ReferenceProjectIn, client: ClientInfo, source: str = "saisie"
) -> ReferenceProject:
    row = ReferenceProject(source=source, created_by_id=actor.id, **body.model_dump())
    db.add(row)
    db.flush()
    if source == "saisie":
        audit.record(
            db,
            "estimation.reference_added",
            actor_id=actor.id,
            client=client,
            target_type="reference_project",
            target_id=row.id,
        )
    return row


def delete_reference_project(
    db: Session, actor: User, ref_id: uuid.UUID, client: ClientInfo
) -> None:
    row = db.get(ReferenceProject, ref_id)
    if row is None:
        raise not_found("Donnée de référence introuvable.")
    db.delete(row)
    audit.record(
        db,
        "estimation.reference_deleted",
        actor_id=actor.id,
        client=client,
        target_type="reference_project",
        target_id=ref_id,
    )
    db.commit()


CSV_COLUMNS = (
    "surface",
    "levels",
    "rooms",
    "construction_type",
    "roof_type",
    "finish_level",
    "region",
    "cost",
    "duration_months",
    "year",
    "note",
)
MAX_IMPORT_ROWS = 2000


def import_reference_csv(
    db: Session, actor: User, data: bytes, client: ClientInfo
) -> ImportResultOut:
    """Import CSV (séparateur « ; » ou « , »), tout ou rien : la moindre ligne invalide annule."""
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise bad_request("invalid_file", "Le fichier doit être encodé en UTF-8.", "file") from None
    try:
        dialect = csv.Sniffer().sniff(text.splitlines()[0] if text else "", delimiters=";,")
    except csv.Error:
        raise bad_request("invalid_file", "En-tête CSV illisible.", "file") from None
    reader = csv.DictReader(io.StringIO(text), dialect=dialect)
    header = [h.strip() for h in (reader.fieldnames or [])]
    missing = [
        c for c in CSV_COLUMNS if c not in header and c not in ("region", "note", "finish_level")
    ]
    if missing:
        raise bad_request("invalid_file", f"Colonnes manquantes : {', '.join(missing)}.", "file")
    rows: list[ReferenceProjectIn] = []
    errors: list[str] = []
    for line, raw in enumerate(reader, start=2):
        if len(rows) + len(errors) >= MAX_IMPORT_ROWS:
            errors.append(f"Plus de {MAX_IMPORT_ROWS} lignes : fichier tronqué.")
            break
        values: dict[str, Any] = {
            k.strip(): (
                v.strip().replace(",", ".")
                if k.strip() in ("surface", "cost", "duration_months")
                else v.strip()
            )
            for k, v in raw.items()
            if k is not None and v not in (None, "")
        }
        values = {k: v for k, v in values.items() if k in CSV_COLUMNS}
        try:
            rows.append(ReferenceProjectIn.model_validate(values))
        except (ValidationError, InvalidOperation) as exc:
            detail = (
                exc.errors()[0]
                if isinstance(exc, ValidationError)
                else {"loc": ("?",), "msg": str(exc)}
            )
            errors.append(
                f"Ligne {line} ({'.'.join(str(p) for p in detail['loc'])}) : {detail['msg']}"
            )
        if len(errors) >= 20:
            break
    if errors:
        db.rollback()
        return ImportResultOut(imported=0, errors=errors)
    if not rows:
        raise bad_request("invalid_file", "Le fichier ne contient aucune ligne.", "file")
    for row in rows:
        add_reference_project(db, actor, row, client, source="import")
    audit.record(
        db,
        "estimation.references_imported",
        actor_id=actor.id,
        client=client,
        details={"count": len(rows)},
    )
    db.commit()
    return ImportResultOut(imported=len(rows), errors=[])


def record_finished_project(
    db: Session,
    project_id: uuid.UUID,
    source: HasCharacteristics,
    cost: Decimal,
    duration_months: Decimal,
    year: int,
) -> None:
    """Un projet clôturé devient une donnée réelle d'apprentissage (actualisation)."""
    if db.scalar(select(ReferenceProject.id).where(ReferenceProject.project_id == project_id)):
        return
    db.add(
        ReferenceProject(
            surface=source.surface,
            levels=source.levels,
            rooms=source.rooms,
            construction_type=source.construction_type,
            roof_type=source.roof_type,
            finish_level=source.finish_level,
            region=getattr(source, "region", None),
            cost=cost,
            duration_months=max(Decimal("0.1"), duration_months),
            year=year,
            source="projet",
            project_id=project_id,
        )
    )


# --- Modèle de prédiction ---------------------------------------------------------------


def list_models(db: Session) -> list[PredictionModelOut]:
    rows = db.scalars(select(PredictionModel).order_by(PredictionModel.version.desc()))
    return [PredictionModelOut.model_validate(r) for r in rows]


def train(db: Session, actor: User, body: TrainIn, client: ClientInfo) -> PredictionModelOut:
    """Compare la régression ridge aux règles sur le coût et la durée en validation croisée."""
    from app.legal.service import consenting_projects

    # Les chantiers réels des clients ne servent qu'avec leur accord, actuel et facultatif.
    samples = list(
        db.scalars(
            select(ReferenceProject)
            .where(
                or_(
                    # La suppression du projet met sa clé à NULL sans changer sa source.
                    and_(
                        ReferenceProject.project_id.is_(None),
                        ReferenceProject.source.in_(("saisie", "import")),
                    ),
                    ReferenceProject.project_id.in_(consenting_projects()),
                )
            )
            # Le découpage cyclique des blocs répartit ainsi les petites et grandes surfaces.
            .order_by(ReferenceProject.surface, ReferenceProject.id)
        )
    )
    if len(samples) < MIN_TRAINING_SAMPLES:
        raise conflict(
            "not_enough_data",
            f"{MIN_TRAINING_SAMPLES} chantiers de référence au minimum sont nécessaires "
            f"({len(samples)} utilisables, hors chantiers de clients sans accord).",
        )
    chars = [to_characteristics(s) for s in samples]
    x = [engine.features(c) for c in chars]
    y_cost_m2 = [float(s.cost / s.surface) for s in samples]
    y_duration = [float(s.duration_months) for s in samples]
    folds = 5 if len(samples) >= 25 else 3

    cv_m2 = engine.cross_validate(x, y_cost_m2, folds, body.alpha)
    cv_cost = [p * float(c.surface) for p, c in zip(cv_m2, chars, strict=True)]
    cv_duration = engine.cross_validate(x, y_duration, folds, body.alpha)
    actual_cost = [float(s.cost) for s in samples]

    refs = reference_values(db)
    rules = [engine.estimate_rules(c, refs) for c in chars]
    metrics = {
        "folds": folds,
        "alpha": body.alpha,
        "cost": engine.regression_metrics(actual_cost, cv_cost),
        "duration": engine.regression_metrics(y_duration, cv_duration),
        "baseline_rules": {
            "cost": engine.regression_metrics(actual_cost, [float(r.cost) for r in rules]),
            "duration": engine.regression_metrics(
                y_duration, [float(r.duration_months) for r in rules]
            ),
        },
    }
    better = engine.better_than_rules(metrics)
    metrics["better_than_rules"] = better

    version = (db.scalar(select(func.max(PredictionModel.version))) or 0) + 1
    model = PredictionModel(
        version=version,
        algorithm=ALGORITHM,
        sample_count=len(samples),
        parameters={
            "features": list(engine.FEATURE_NAMES),
            "cost_m2": engine.fit_ridge(x, y_cost_m2, body.alpha).to_json(),
            "duration": engine.fit_ridge(x, y_duration, body.alpha).to_json(),
        },
        metrics=metrics,
        active=False,
        trained_by_id=actor.id,
    )
    db.add(model)
    db.flush()
    if body.activate_if_better and better:
        _activate(db, model)
    audit.record(
        db,
        "estimation.model_trained",
        actor_id=actor.id,
        client=client,
        target_type="prediction_model",
        target_id=model.id,
        details={"version": version, "samples": len(samples), "activated": model.active},
    )
    db.commit()
    return PredictionModelOut.model_validate(model)


def _activate(db: Session, model: PredictionModel) -> None:
    db.execute(update(PredictionModel).where(PredictionModel.id != model.id).values(active=False))
    db.flush()
    model.active = True


def activate_model(
    db: Session, actor: User, model_id: uuid.UUID, client: ClientInfo
) -> PredictionModelOut:
    model = db.get(PredictionModel, model_id)
    if model is None:
        raise not_found("Modèle introuvable.")
    _activate(db, model)
    audit.record(
        db,
        "estimation.model_activated",
        actor_id=actor.id,
        client=client,
        target_type="prediction_model",
        target_id=model.id,
        details={"version": model.version},
    )
    db.commit()
    return PredictionModelOut.model_validate(model)


def deactivate_models(db: Session, actor: User, client: ClientInfo) -> None:
    """Retour à la méthode par règles (gestion de l'indisponibilité ou d'une dérive du modèle)."""
    db.execute(update(PredictionModel).values(active=False))
    audit.record(db, "estimation.model_deactivated", actor_id=actor.id, client=client)
    db.commit()

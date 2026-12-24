"""Validation atomique des recommandations, sans engager le client."""

from collections import Counter
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth.deps import AuthContext
from app.construction import matching, service
from app.construction.models import AssignmentScenario, ConstructionRequest, RequestAssignment
from app.core import clock
from app.core.errors import conflict, not_found
from app.optimization import assignment as opt
from app.users.models import EngineerProfile, User


def demands(db: Session, body: opt.Batch) -> list[opt.Demand]:
    query = (
        select(ConstructionRequest)
        .where(
            ConstructionRequest.id.in_(body.requests.keys()),
            ConstructionRequest.status == "soumise",
            ConstructionRequest.engineer_id.is_(None),
            ConstructionRequest.matching_mode == "assisted",
        )
        .order_by(ConstructionRequest.id)
    )
    rows = db.scalars(query).unique().all()
    pending = list(
        db.execute(
            select(RequestAssignment.request_id, RequestAssignment.engineer_id).where(
                RequestAssignment.status == "pending", RequestAssignment.expires_at > clock.utcnow()
            )
        )
    )
    if len(rows) != len(body.requests) or any(i in body.requests for i, _ in pending):
        raise conflict(
            "scenario_stale", "Une demande est indisponible ou possède une invitation en cours."
        )
    reserved = Counter(i for _, i in pending)
    profiles = matching.directory(db)
    config = matching.settings(db)
    result = []
    for req in rows:
        need = body.requests[req.id]
        candidates = []
        for profile in profiles:
            item = profile.model_copy()
            item.open_requests += reserved[item.id]
            if item.open_requests >= item.capacity:
                continue
            if req.region and item.region and item.region.casefold() != req.region.casefold():
                continue
            if any(
                expected.strip().casefold() not in (value or "").casefold()
                for expected, value in (
                    (need.qualification, item.qualification),
                    (need.specialization, item.specialization),
                )
            ):
                continue
            matching.score_profile(item, req, config)
            candidates.append(
                opt.Candidate(
                    id=item.id,
                    name=item.name,
                    score=item.score or 0,
                    load=item.open_requests,
                    capacity=item.capacity,
                    region=item.region,
                    experience=item.years_experience,
                    qualification=item.qualification,
                    specialization=item.specialization,
                )
            )
        result.append(
            opt.Demand(
                id=req.id,
                updated_at=req.updated_at,
                region=req.region,
                title=f"{req.reference} · {req.title}",
                requirements=need,
                candidates=candidates,
            )
        )
    return result


def snapshot(rows: list[opt.Demand]) -> dict[str, Any]:
    return {str(r.id): r.model_dump(mode="json") for r in rows}


def simulate(db: Session, auth: AuthContext, body: opt.Batch) -> opt.Scenario:
    matching.require_admin(auth)
    data = demands(db, body)
    row = AssignmentScenario(
        author_id=auth.user.id,
        snapshot=snapshot(data),
        result=opt.solve(data).model_dump(mode="json"),
    )
    db.add(row)
    db.commit()
    return opt.Scenario.model_validate(row)


def history(db: Session, auth: AuthContext) -> list[opt.Scenario]:
    matching.require_admin(auth)
    return [
        opt.Scenario.model_validate(s)
        for s in db.scalars(
            select(AssignmentScenario).order_by(AssignmentScenario.created_at.desc())
        )
    ]


def apply(db: Session, auth: AuthContext, scenario_id: UUID, body: opt.Selection) -> opt.Scenario:
    matching.require_admin(auth)
    row = db.get(AssignmentScenario, scenario_id, with_for_update=True)
    if row is None:
        raise not_found("Simulation introuvable.")
    if row.applied_at:
        raise conflict("scenario_applied", "Simulation déjà validée.")
    result = opt.Result.model_validate(row.result)
    chosen = {
        p.id: p.candidate.id for p in result.proposals if p.candidate and p.id in body.requests
    }
    if set(chosen) != body.requests:
        raise conflict("invalid_selection", "Sélectionnez uniquement des propositions du scénario.")
    batch = opt.Batch(
        requests={
            UUID(k): opt.Requirements.model_validate(v["requirements"])
            for k, v in row.snapshot.items()
        }
    )
    list(
        db.scalars(
            select(ConstructionRequest.id)
            .where(ConstructionRequest.id.in_(batch.requests.keys()))
            .order_by(ConstructionRequest.id)
            .with_for_update()
        )
    )
    list(
        db.scalars(
            select(User.id).where(User.id.in_(chosen.values())).order_by(User.id).with_for_update()
        )
    )
    list(
        db.scalars(
            select(EngineerProfile.user_id)
            .where(EngineerProfile.user_id.in_(chosen.values()))
            .order_by(EngineerProfile.user_id)
            .with_for_update()
        )
    )
    if snapshot(demands(db, batch)) != row.snapshot:
        raise conflict(
            "scenario_stale", "La charge ou les profils ont changé. Relancez la simulation."
        )
    for key, engineer_id in chosen.items():
        req = db.get_one(ConstructionRequest, key)
        engineer = db.get_one(User, engineer_id)
        if not matching.eligible(db, engineer, req):
            raise conflict("scenario_stale", "Ingénieur devenu indisponible.")
        service.recommend(db, auth, req, engineer)
    result.selected = sorted(chosen)
    row.result = result.model_dump(mode="json")
    row.applied_by_id = auth.user.id
    row.applied_at = clock.utcnow()
    db.commit()
    return opt.Scenario.model_validate(row)

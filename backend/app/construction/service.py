"""Demandes de construction (RG03–RG05) et études techniques (RG06)."""

from __future__ import annotations

import uuid
from datetime import timedelta

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.audit import service as audit
from app.auth.deps import AuthContext
from app.construction.models import ConstructionRequest, RequestEvent, TechnicalStudy
from app.construction.schemas import (
    AssignIn,
    CancelIn,
    EngineerChoiceOut,
    PersonOut,
    QuoteBriefOut,
    RequestCreateIn,
    RequestDetailOut,
    RequestEventOut,
    RequestSummaryOut,
    RequestUpdateIn,
    StudyIn,
    StudyOut,
    StudyValidateIn,
    VisitIn,
)
from app.core import clock
from app.core.errors import bad_request, conflict, forbidden, not_found
from app.core.request_meta import ClientInfo
from app.estimation.models import Simulation
from app.notifications import business
from app.notifications.service import Notifier
from app.rbac.models import Role
from app.users.models import User

OPEN_STATUSES = ("soumise", "affectee", "etude", "faisable", "devis")
ASSIGNABLE = ("soumise", "affectee", "etude")
CANCELLABLE = ("soumise", "affectee", "etude", "faisable", "devis")
_REQUEST_PATH = "/demandes/{id}"


# --- Visibilité (pas d'IDOR : une demande invisible répond 404) --------------------------


def visibility_filter(auth: AuthContext) -> list[object]:
    """Conditions SQL des demandes que l'utilisateur peut voir (vide = aucune)."""
    uid = auth.user.id
    if auth.can("projects.read_all"):
        return [True]
    conditions: list[object] = []
    if auth.can("demands.read_own"):
        conditions.append(ConstructionRequest.client_id == uid)
    if auth.can("demands.read_assigned"):
        conditions.append(ConstructionRequest.engineer_id == uid)
    return conditions


def can_view(auth: AuthContext, req: ConstructionRequest) -> bool:
    uid = auth.user.id
    return (
        auth.can("projects.read_all")
        or (auth.can("demands.read_own") and req.client_id == uid)
        or (auth.can("demands.read_assigned") and req.engineer_id == uid)
    )


def get_visible(
    db: Session, auth: AuthContext, request_id: uuid.UUID, *, lock: bool = False
) -> ConstructionRequest:
    stmt = select(ConstructionRequest).where(ConstructionRequest.id == request_id)
    if lock:
        stmt = stmt.with_for_update(of=ConstructionRequest)
    req = db.scalar(stmt)
    if req is None or not can_view(auth, req):
        raise not_found("Demande introuvable.")
    return req


def require_assigned_engineer(auth: AuthContext, req: ConstructionRequest, permission: str) -> None:
    if not auth.can(permission) or req.engineer_id != auth.user.id:
        raise forbidden("not_assigned", "Seul l'ingénieur responsable peut effectuer cette action.")


def _event(
    db: Session,
    req: ConstructionRequest,
    actor: User | None,
    to_status: str,
    note: str | None = None,
) -> None:
    db.add(
        RequestEvent(
            request_id=req.id,
            actor_id=actor.id if actor else None,
            from_status=req.status if req.status != to_status else None,
            to_status=to_status,
            note=note,
            created_at=clock.utcnow(),
        )
    )
    req.status = to_status


def set_status(
    db: Session,
    req: ConstructionRequest,
    actor: User | None,
    to_status: str,
    note: str | None = None,
) -> None:
    """Point unique de changement de statut, toujours historisé (utilisé aussi par les devis)."""
    _event(db, req, actor, to_status, note)


# --- Lecture ----------------------------------------------------------------------------


def _person(user: User | None) -> PersonOut | None:
    return PersonOut.model_validate(user) if user is not None else None


def _summary_fields(req: ConstructionRequest) -> dict[str, object]:
    return {
        "id": req.id,
        "reference": req.reference,
        "title": req.title,
        "city": req.city,
        "status": req.status,
        "budget": req.budget,
        "created_at": req.created_at,
        "updated_at": req.updated_at,
        "client": _person(req.client),
        "engineer": _person(req.engineer),
        "surface": req.surface,
        "levels": req.levels,
        "rooms": req.rooms,
        "construction_type": req.construction_type,
        "roof_type": req.roof_type,
        "finish_level": req.finish_level,
        "region": req.region,
    }


def list_requests(
    db: Session, auth: AuthContext, status_filter: str | None, query: str | None
) -> list[RequestSummaryOut]:
    conditions = visibility_filter(auth)
    if not conditions:
        return []
    stmt = select(ConstructionRequest)
    if conditions != [True]:
        stmt = stmt.where(or_(*conditions))  # type: ignore[arg-type]
    if status_filter == "ouvertes":
        stmt = stmt.where(ConstructionRequest.status.in_(OPEN_STATUSES))
    elif status_filter:
        stmt = stmt.where(ConstructionRequest.status == status_filter)
    if query:
        like = f"%{query.replace('%', '').replace('_', '')}%"
        stmt = stmt.where(
            or_(ConstructionRequest.title.ilike(like), ConstructionRequest.city.ilike(like))
        )
    stmt = stmt.order_by(ConstructionRequest.created_at.desc()).limit(500)
    return [RequestSummaryOut.model_validate(_summary_fields(r)) for r in db.scalars(stmt)]


def detail(db: Session, auth: AuthContext, request_id: uuid.UUID) -> RequestDetailOut:
    from app.projects.models import Project
    from app.quotes.models import Quote

    req = get_visible(db, auth, request_id)
    events = db.execute(
        select(RequestEvent, User)
        .outerjoin(User, User.id == RequestEvent.actor_id)
        .where(RequestEvent.request_id == req.id)
        .order_by(RequestEvent.created_at, RequestEvent.id)
    ).all()
    study = db.scalar(select(TechnicalStudy).where(TechnicalStudy.request_id == req.id))
    quotes_stmt = select(Quote).where(Quote.request_id == req.id).order_by(Quote.version.desc())
    is_client_only = req.client_id == auth.user.id and not auth.can("projects.read_all")
    quotes: list[Quote] = [
        q for q in db.scalars(quotes_stmt) if not (is_client_only and q.status == "brouillon")
    ]
    project_id = db.scalar(select(Project.id).where(Project.request_id == req.id))
    is_owner = req.client_id == auth.user.id
    return RequestDetailOut.model_validate(
        {
            **_summary_fields(req),
            "description": req.description,
            "address": req.address,
            "land_area": req.land_area,
            "desired_start": req.desired_start,
            "simulation_id": req.simulation_id if is_owner else None,
            "assigned_at": req.assigned_at,
            "cancel_reason": req.cancel_reason,
            "events": [
                RequestEventOut(
                    id=e.id,
                    from_status=e.from_status,
                    to_status=e.to_status,
                    note=e.note,
                    created_at=e.created_at,
                    actor_name=u.full_name if u else None,
                )
                for e, u in events
            ],
            # Le brouillon d'étude n'est visible que de l'ingénieur et de l'administration.
            "study": StudyOut.model_validate(study)
            if study and (study.status == "validee" or not is_client_only)
            else None,
            "visit_planned_at": req.visit_planned_at,
            "quotes": [QuoteBriefOut.model_validate(q) for q in quotes],
            "project_id": project_id,
            "can_edit": is_owner and auth.can("demands.create") and req.status == "soumise",
            "can_cancel": req.status in CANCELLABLE
            and ((is_owner and auth.can("demands.create")) or auth.can("demands.assign")),
        }
    )


# --- Client -----------------------------------------------------------------------------


def create(
    db: Session, auth: AuthContext, body: RequestCreateIn, client: ClientInfo
) -> RequestDetailOut:
    user = auth.user
    open_count = db.scalar(
        select(func.count())
        .select_from(ConstructionRequest)
        .where(
            ConstructionRequest.client_id == user.id, ConstructionRequest.status.in_(OPEN_STATUSES)
        )
    )
    if (open_count or 0) >= 10:
        raise conflict("too_many_requests", "10 demandes en cours au maximum.")
    if body.simulation_id is not None:
        sim = db.get(Simulation, body.simulation_id)
        if sim is None or sim.user_id != user.id:
            raise bad_request("invalid_simulation", "Simulation introuvable.", "simulation_id")
    if body.desired_start is not None and body.desired_start < clock.today():
        raise bad_request("invalid_date", "La date souhaitée est déjà passée.", "desired_start")
    req = ConstructionRequest(client_id=user.id, status="soumise", **body.model_dump())
    db.add(req)
    db.flush()
    db.add(
        RequestEvent(
            request_id=req.id, actor_id=user.id, to_status="soumise", created_at=clock.utcnow()
        )
    )
    audit.record(
        db,
        "demand.created",
        actor_id=user.id,
        client=client,
        target_type="construction_request",
        target_id=req.id,
    )
    db.refresh(req)
    business.notify_holders(
        db,
        "demands.assign",
        "demand_updates",
        "Nouvelle demande à affecter",
        f"La demande {req.reference} « {req.title} » ({req.city}) attend un ingénieur.",
        _REQUEST_PATH.format(id=req.id),
    )
    db.commit()
    return detail(db, auth, req.id)


def update(
    db: Session, auth: AuthContext, request_id: uuid.UUID, body: RequestUpdateIn
) -> RequestDetailOut:
    req = get_visible(db, auth, request_id, lock=True)
    if req.client_id != auth.user.id or not auth.can("demands.create"):
        raise forbidden("not_owner", "Seul le client peut modifier sa demande.")
    if req.status != "soumise":
        raise conflict(
            "not_editable", "La demande est déjà prise en charge : elle n'est plus modifiable."
        )
    if body.desired_start is not None and body.desired_start < clock.today():
        raise bad_request("invalid_date", "La date souhaitée est déjà passée.", "desired_start")
    for key, value in body.model_dump().items():
        setattr(req, key, value)
    db.commit()
    return detail(db, auth, req.id)


def cancel(
    db: Session,
    auth: AuthContext,
    request_id: uuid.UUID,
    body: CancelIn,
    client: ClientInfo,
    notifier: Notifier,
) -> RequestDetailOut:
    req = get_visible(db, auth, request_id, lock=True)
    is_owner = req.client_id == auth.user.id and auth.can("demands.create")
    if not (is_owner or auth.can("demands.assign")):
        raise forbidden("permission_denied", "Vous ne pouvez pas annuler cette demande.")
    if req.status not in CANCELLABLE:
        raise conflict("not_cancellable", "Cette demande ne peut plus être annulée.")
    req.cancel_reason = body.reason
    _event(db, req, auth.user, "annulee", body.reason)
    audit.record(
        db,
        "demand.cancelled",
        actor_id=auth.user.id,
        client=client,
        target_type="construction_request",
        target_id=req.id,
    )
    sentence = f"La demande {req.reference} « {req.title} » a été annulée."
    path = _REQUEST_PATH.format(id=req.id)
    if not is_owner:
        business.notify(
            db, notifier, req.client, "demand_updates", "Demande annulée", sentence, path
        )
    if req.engineer is not None:
        business.notify(
            db, notifier, req.engineer, "demand_updates", "Demande annulée", sentence, path
        )
    db.commit()
    return detail(db, auth, req.id)


# --- Affectation (RG05) -----------------------------------------------------------------


def engineers(db: Session) -> list[EngineerChoiceOut]:
    open_count = (
        select(func.count())
        .select_from(ConstructionRequest)
        .where(
            ConstructionRequest.engineer_id == User.id,
            ConstructionRequest.status.in_(OPEN_STATUSES),
        )
        .scalar_subquery()
    )
    rows = db.execute(
        select(User, open_count)
        .join(Role, Role.id == User.role_id)
        .where(Role.kind == "ENGINEER", User.status == "active")
        .order_by(User.last_name, User.first_name)
    ).all()
    return [
        EngineerChoiceOut(
            id=u.id,
            first_name=u.first_name,
            last_name=u.last_name,
            email=u.email,
            phone=u.phone,
            specialization=u.engineer_profile.specialization if u.engineer_profile else None,
            availability=u.engineer_profile.availability if u.engineer_profile else "available",
            open_requests=count or 0,
        )
        for u, count in rows
    ]


def assign(
    db: Session,
    auth: AuthContext,
    request_id: uuid.UUID,
    body: AssignIn,
    client: ClientInfo,
    notifier: Notifier,
) -> RequestDetailOut:
    req = get_visible(db, auth, request_id, lock=True)
    if req.status not in ASSIGNABLE:
        raise conflict("not_assignable", "Cette demande ne peut plus être réaffectée.")
    engineer = db.get(User, body.engineer_id)
    if engineer is None or engineer.role.kind != "ENGINEER" or not engineer.is_active:
        raise bad_request("invalid_engineer", "Ingénieur introuvable ou inactif.", "engineer_id")
    if req.engineer_id == engineer.id:
        return detail(db, auth, req.id)
    previous = req.engineer
    req.engineer_id = engineer.id
    req.visit_planned_at = None  # rendez-vous du précédent ingénieur : à refixer
    req.assigned_at = clock.utcnow()
    new_status = "affectee" if req.status == "soumise" else req.status
    _event(db, req, auth.user, new_status, f"Ingénieur responsable : {engineer.full_name}")
    study = db.scalar(select(TechnicalStudy).where(TechnicalStudy.request_id == req.id))
    if study is not None:
        study.engineer_id = engineer.id
    audit.record(
        db,
        "demand.assigned",
        actor_id=auth.user.id,
        client=client,
        target_type="construction_request",
        target_id=req.id,
        details={
            "engineer_id": str(engineer.id),
            "previous": str(previous.id) if previous else None,
        },
    )
    db.flush()
    db.refresh(req)
    path = _REQUEST_PATH.format(id=req.id)
    business.notify(
        db,
        notifier,
        engineer,
        "demand_updates",
        "Nouvelle demande attribuée",
        f"La demande {req.reference} « {req.title} » ({req.city}) vous a été attribuée.",
        path,
    )
    if previous is None:
        business.notify(
            db,
            notifier,
            req.client,
            "demand_updates",
            "Votre demande est prise en charge",
            f"{engineer.full_name} est l'ingénieur responsable de votre demande {req.reference}.",
            path,
        )
    db.commit()
    return detail(db, auth, req.id)


# --- Visite technique -------------------------------------------------------------------

VISIT_LENGTH = timedelta(hours=2)


def plan_visit(
    db: Session,
    auth: AuthContext,
    request_id: uuid.UUID,
    body: VisitIn,
    client: ClientInfo,
    notifier: Notifier,
) -> RequestDetailOut:
    """Fixer, reporter ou annuler le rendez-vous ; le client est prévenu à chaque changement."""
    req = get_visible(db, auth, request_id, lock=True)
    require_assigned_engineer(auth, req, "studies.manage")
    if req.status not in ("affectee", "etude"):
        raise conflict("study_closed", "L'étude technique n'est plus modifiable.")
    planned, previous = body.planned_at, req.visit_planned_at
    if planned == previous:
        return detail(db, auth, req.id)
    if planned is not None:
        now = clock.utcnow()
        if not now < planned <= now + timedelta(days=365):
            raise bad_request(
                "invalid_date", "Choisissez une date à venir, dans l'année.", "planned_at"
            )
        # Verrou sur l'ingénieur : deux rendez-vous simultanés ne peuvent pas se chevaucher.
        db.execute(select(User.id).where(User.id == auth.user.id).with_for_update())
        clash = db.scalar(
            select(ConstructionRequest)
            .where(
                ConstructionRequest.engineer_id == auth.user.id,
                ConstructionRequest.id != req.id,
                ConstructionRequest.status.in_(("affectee", "etude")),
                ConstructionRequest.visit_planned_at > planned - VISIT_LENGTH,
                ConstructionRequest.visit_planned_at < planned + VISIT_LENGTH,
            )
            .limit(1)
        )
        if clash is not None:
            raise conflict(
                "visit_conflict",
                f"Vous avez déjà une visite à moins de deux heures ({clash.reference}).",
                "planned_at",
            )
    req.visit_planned_at = planned
    if planned is None:
        subject, note = "Visite technique annulée", "Visite technique annulée"
    else:
        when = planned.astimezone(clock.MADAGASCAR).strftime("%d/%m/%Y à %H:%M")
        subject = "Visite technique reportée" if previous else "Visite technique prévue"
        note = (
            f"{subject} le {when}" if previous is None else f"Visite technique reportée au {when}"
        )
    _event(db, req, auth.user, req.status, note)
    audit.record(
        db,
        "visit.cancelled" if planned is None else "visit.planned",
        actor_id=auth.user.id,
        client=client,
        target_type="construction_request",
        target_id=req.id,
    )
    business.notify(
        db,
        notifier,
        req.client,
        "demand_updates",
        subject,
        f"Demande {req.reference} : {note[0].lower()}{note[1:]}.",
        _REQUEST_PATH.format(id=req.id),
    )
    db.commit()
    return detail(db, auth, req.id)


# --- Étude technique (RG06) -------------------------------------------------------------


def save_study(
    db: Session, auth: AuthContext, request_id: uuid.UUID, body: StudyIn
) -> RequestDetailOut:
    req = get_visible(db, auth, request_id, lock=True)
    require_assigned_engineer(auth, req, "studies.manage")
    if req.status not in ("affectee", "etude"):
        raise conflict("study_closed", "L'étude technique n'est plus modifiable.")
    if body.visit_date is not None and body.visit_date > clock.today():
        raise bad_request(
            "invalid_date", "La visite ne peut pas être datée dans le futur.", "visit_date"
        )
    study = db.scalar(select(TechnicalStudy).where(TechnicalStudy.request_id == req.id))
    if study is None:
        study = TechnicalStudy(request_id=req.id, engineer_id=auth.user.id, status="brouillon")
        db.add(study)
    for key, value in body.model_dump().items():
        setattr(study, key, value)
    if req.status == "affectee":
        _event(db, req, auth.user, "etude", "Étude technique commencée")
    db.commit()
    return detail(db, auth, req.id)


def validate_study(
    db: Session,
    auth: AuthContext,
    request_id: uuid.UUID,
    body: StudyValidateIn,
    client: ClientInfo,
    notifier: Notifier,
) -> RequestDetailOut:
    req = get_visible(db, auth, request_id, lock=True)
    require_assigned_engineer(auth, req, "studies.manage")
    study = db.scalar(select(TechnicalStudy).where(TechnicalStudy.request_id == req.id))
    if req.status != "etude" or study is None or study.status != "brouillon":
        raise conflict("study_not_ready", "Aucune étude en cours à valider.")
    missing = [
        name
        for name, value in (
            ("visit_date", study.visit_date),
            ("soil_type", study.soil_type),
            ("observations", study.observations),
        )
        if not value
    ]
    if missing:
        raise bad_request(
            "study_incomplete",
            "Renseignez la date de visite, le type de sol et les observations avant de valider.",
            missing[0],
        )
    study.feasible = body.feasible
    study.status = "validee"
    study.validated_at = clock.utcnow()
    to_status = "faisable" if body.feasible else "non_faisable"
    _event(db, req, auth.user, to_status, "Étude technique validée")
    audit.record(
        db,
        "study.validated",
        actor_id=auth.user.id,
        client=client,
        target_type="construction_request",
        target_id=req.id,
        details={"feasible": body.feasible},
    )
    verdict = (
        "faisable : un devis va vous être proposé" if body.feasible else "non faisable en l'état"
    )
    business.notify(
        db,
        notifier,
        req.client,
        "demand_updates",
        "Étude technique terminée",
        f"L'étude technique de votre demande {req.reference} conclut que le projet est {verdict}.",
        _REQUEST_PATH.format(id=req.id),
    )
    db.commit()
    return detail(db, auth, req.id)

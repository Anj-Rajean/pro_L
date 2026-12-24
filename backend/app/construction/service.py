"""Demandes de construction (RG03–RG05) et études techniques (RG06)."""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime, time, timedelta

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.audit import service as audit
from app.auth.deps import AuthContext
from app.construction import visits
from app.construction.models import ConstructionRequest, RequestEvent, TechnicalStudy
from app.construction.schemas import (
    MAX_LAND_AREA,
    AssignIn,
    CancelIn,
    EngineerChoiceOut,
    PersonDetailsOut,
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
    VisitAgendaOut,
    VisitBookingOut,
    VisitDayOut,
    VisitIn,
    VisitSlotOut,
)
from app.core import clock
from app.core.errors import bad_request, conflict, forbidden, not_found
from app.core.request_meta import ClientInfo
from app.estimation.models import Simulation
from app.estimation.schemas import check_layout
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
        "matching_mode": req.matching_mode,
        "publication_status": req.publication_status,
        "title": req.title,
        "city": req.city,
        "status": req.status,
        "budget": req.budget,
        "created_at": req.created_at,
        "updated_at": req.updated_at,
        "visit_planned_at": req.visit_planned_at.astimezone(UTC) if req.visit_planned_at else None,
        "client": _person(req.client),
        "engineer": _person(req.engineer),
        "house_model": req.house_model,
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
    visit_ready = _visit_has_started(req)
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
            if study and visit_ready and (study.status == "validee" or not is_client_only)
            else None,
            "quotes": [QuoteBriefOut.model_validate(q) for q in quotes],
            "project_id": project_id,
            "visit_completed_at": req.visit_completed_at,
            "study_available": visit_ready,
            "can_edit": is_owner and auth.can("demands.create") and req.status == "soumise",
            "can_cancel": req.status in CANCELLABLE
            and ((is_owner and auth.can("demands.create")) or auth.can("demands.assign")),
        }
    )


# --- Client -----------------------------------------------------------------------------


def _validate_layout(
    db: Session, body: RequestCreateIn | RequestUpdateIn, simulation_id: uuid.UUID | None
) -> None:
    from app.estimation.service import simulation_parameters

    levels = body.levels
    bathrooms = levels
    if simulation_id:
        simulation = db.get(Simulation, simulation_id)
        parameters = simulation_parameters(db, simulation_id) or {}
        details = parameters.get("details")
        count = details.get("nb_sdb_wc") if isinstance(details, dict) else None
        if simulation and isinstance(count, int) and count > 0:
            bathrooms = (
                count // simulation.levels * levels
                if count % simulation.levels == 0
                else max(count, (levels + 1) // 2)
            )
    try:
        check_layout(float(body.surface), levels, body.rooms - 2, bathrooms)
    except ValueError as error:
        raise bad_request("invalid_layout", str(error), "rooms") from error


def create(
    db: Session,
    auth: AuthContext,
    body: RequestCreateIn,
    client: ClientInfo,
    notifier: Notifier | None = None,
) -> RequestDetailOut:
    from app.construction import matching

    user = auth.user
    if user.role.kind != "CLIENT" or not user.is_active:
        raise forbidden("client_only", "Seul un client actif peut soumettre une demande.")
    # Sérialise la limite et la détection des doublons par client.
    db.scalar(select(User).where(User.id == user.id).with_for_update(of=User))
    duplicate = db.scalar(
        select(ConstructionRequest.id).where(
            ConstructionRequest.client_id == user.id,
            ConstructionRequest.status.in_(OPEN_STATUSES),
            ConstructionRequest.title == body.title,
            ConstructionRequest.address == body.address,
        )
    )
    if duplicate and body.matching_mode == "open":
        raise conflict("duplicate_request", "Une demande identique est déjà en cours.")
    open_count = db.scalar(
        select(func.count())
        .select_from(ConstructionRequest)
        .where(
            ConstructionRequest.client_id == user.id, ConstructionRequest.status.in_(OPEN_STATUSES)
        )
    )
    if (open_count or 0) >= 10:
        raise conflict("too_many_requests", "10 demandes en cours au maximum.")
    fields = body.model_dump(exclude={"selected_engineer_id"})
    if body.simulation_id is not None:
        sim = db.get(Simulation, body.simulation_id)
        if sim is None or sim.user_id != user.id:
            raise bad_request("invalid_simulation", "Simulation introuvable.", "simulation_id")
        if "house_model" not in body.model_fields_set and (
            sim.house_model != "Compacte" or body.levels == 1
        ):
            fields["house_model"] = sim.house_model
    _validate_layout(db, body, body.simulation_id)
    if body.desired_start is not None and body.desired_start < clock.today():
        raise bad_request("invalid_date", "La date souhaitée est déjà passée.", "desired_start")
    req = ConstructionRequest(client_id=user.id, status="soumise", **fields)
    if body.matching_mode == "open":
        req.publication_status = (
            "published" if matching.settings(db).automatic_publication else "review"
        )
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
    matching.notify_created(db, req, notifier)
    if body.selected_engineer_id is not None:
        if body.matching_mode != "direct":
            raise bad_request("invalid_mode", "La sélection initiale est réservée au choix direct.")
        matching.invite(db, auth, req.id, body.selected_engineer_id, notifier, commit=False)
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
    from app.construction.models import RequestAssignment

    if db.scalar(
        select(RequestAssignment.id).where(
            RequestAssignment.request_id == req.id, RequestAssignment.status == "pending"
        )
    ):
        raise conflict("invitation_pending", "Annulez l’invitation avant de modifier la demande.")
    # Préserver les anciennes superficies sans permettre de les augmenter.
    if body.land_area is not None and body.land_area > max(MAX_LAND_AREA, req.land_area or 0):
        raise bad_request(
            "invalid_land_area", "La surface du terrain dépasse le maximum autorisé.", "land_area"
        )
    _validate_layout(db, body, req.simulation_id)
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
    from app.construction import matching
    from app.construction.models import RequestApplication, RequestAssignment

    for proposal in db.scalars(
        select(RequestAssignment).where(
            RequestAssignment.request_id == req.id, RequestAssignment.status == "pending"
        )
    ):
        matching.release(db, req, proposal, "cancelled")
    for application in db.scalars(
        select(RequestApplication).where(
            RequestApplication.request_id == req.id,
            RequestApplication.status.in_(("pending", "selected")),
        )
    ):
        application.status = "rejected"
    req.publication_status = "closed"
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
    from app.construction import matching

    req = get_visible(db, auth, request_id, lock=True)
    if not auth.can("demands.assign"):
        raise forbidden("permission_denied", "Permission insuffisante.")
    if req.status != "soumise":
        raise conflict(
            "not_assignable", "Une prise en charge confirmée ne peut pas être remplacée ici."
        )
    engineer = db.get(User, body.engineer_id)
    if engineer is None or not matching.eligible(db, engineer, req):
        raise bad_request(
            "invalid_engineer", "Ingénieur non disponible ou non vérifié.", "engineer_id"
        )
    recommend(db, auth, req, engineer)
    db.commit()
    return detail(db, auth, req.id)


def recommend(db: Session, auth: AuthContext, req: ConstructionRequest, engineer: User) -> None:
    from app.construction import matching

    req.updated_at = clock.utcnow()
    matching.event(
        db,
        req,
        auth,
        f"L’administration recommande {engineer.full_name} ({engineer.id}). "
        "Le choix appartient au client.",
    )
    matching.notify(
        db,
        req.client,
        f"L’administration vous recommande {engineer.full_name}. "
        "Consultez son profil avant de l’inviter.",
        req,
    )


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
    if req.visit_completed_at is not None:
        raise conflict("visit_completed", "La visite est terminée ; son rendez-vous est conservé.")
    planned = body.planned_at.astimezone(UTC) if body.planned_at is not None else None
    previous = req.visit_planned_at
    if planned == previous:
        return detail(db, auth, req.id)
    if planned is not None:
        now = clock.utcnow()
        if not now < planned <= now + timedelta(days=365):
            raise bad_request(
                "invalid_date", "Choisissez une date à venir, dans l'année.", "planned_at"
            )
        visits.validate_start(planned)
        # Verrou sur l'ingénieur : deux rendez-vous simultanés ne peuvent pas se chevaucher.
        db.execute(select(User.id).where(User.id == auth.user.id).with_for_update())
        clash = db.scalar(
            select(ConstructionRequest)
            .where(
                ConstructionRequest.engineer_id == auth.user.id,
                ConstructionRequest.id != req.id,
                ConstructionRequest.status != "annulee",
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
    _require_visit_started(req)
    visit_date = (
        req.visit_planned_at.astimezone(clock.MADAGASCAR).date()
        if req.visit_planned_at is not None
        else None
    )
    if body.visit_date is not None and body.visit_date != visit_date:
        raise bad_request(
            "visit_date_mismatch", "La date est reprise du rendez-vous de visite.", "visit_date"
        )
    study = db.scalar(select(TechnicalStudy).where(TechnicalStudy.request_id == req.id))
    if study is None:
        study = TechnicalStudy(request_id=req.id, engineer_id=auth.user.id, status="brouillon")
        db.add(study)
    for key, value in body.model_dump(exclude={"visit_date"}).items():
        setattr(study, key, value)
    if visit_date is not None:
        study.visit_date = visit_date
    if study.soil_type and study.observations and req.visit_completed_at is None:
        req.visit_completed_at = clock.utcnow()
        _event(db, req, auth.user, req.status, "Visite terminée : relevés du terrain enregistrés")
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
    _require_visit_started(req)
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


def _visit_has_started(req: ConstructionRequest) -> bool:
    if req.visit_planned_at is not None:
        return req.visit_planned_at <= clock.utcnow()
    return req.visit_completed_at is not None


def _require_visit_started(req: ConstructionRequest) -> None:
    if _visit_has_started(req):
        return
    if req.visit_planned_at is None:
        raise conflict("visit_required", "Planifiez la visite avant de saisir l'étude technique.")
    if req.visit_planned_at > clock.utcnow():
        raise conflict(
            "visit_not_started", "L'étude sera accessible à partir de l'heure de la visite."
        )


def person_details(
    db: Session, auth: AuthContext, request_id: uuid.UUID, kind: str
) -> PersonDetailsOut:
    req = get_visible(db, auth, request_id)
    user = req.client if kind == "client" else req.engineer
    if user is None:
        raise not_found("Aucun ingénieur affecté.")
    profile = user.client_profile if kind == "client" else user.engineer_profile
    data = PersonOut.model_validate(user).model_dump()
    if profile is not None:
        data.update(
            {
                key: getattr(profile, key, None)
                for key in (
                    "address",
                    "city",
                    "region",
                    "specialization",
                    "qualification",
                    "years_experience",
                    "availability",
                )
            }
        )
    return PersonDetailsOut(**data)


def visit_agenda(
    db: Session, auth: AuthContext, request_id: uuid.UUID, start: date, days: int
) -> VisitAgendaOut:
    from app.projects.models import Project

    req = get_visible(db, auth, request_id)
    require_assigned_engineer(auth, req, "studies.manage")
    if not clock.today() - timedelta(days=365) <= start <= clock.today() + timedelta(days=365):
        raise bad_request("invalid_date", "Choisissez une date dans l'année.", "start")
    low = datetime.combine(start, time.min, clock.MADAGASCAR)
    high = low + timedelta(days=days)
    rows = db.execute(
        select(ConstructionRequest, Project.id)
        .outerjoin(Project, Project.request_id == ConstructionRequest.id)
        .where(
            ConstructionRequest.engineer_id == auth.user.id,
            ConstructionRequest.status != "annulee",
            ConstructionRequest.visit_planned_at >= low,
            ConstructionRequest.visit_planned_at < high,
        )
        .order_by(ConstructionRequest.visit_planned_at)
    ).all()
    bookings = [
        VisitBookingOut(
            request_id=r.id,
            reference=r.reference,
            title=r.title,
            address=r.address,
            city=r.city,
            project_id=project_id,
            client=PersonOut.model_validate(r.client),
            engineer=PersonOut.model_validate(auth.user),
            planned_at=r.visit_planned_at,
            end_at=r.visit_planned_at + visits.LENGTH,
            completed_at=r.visit_completed_at,
            editable=r.status in ("affectee", "etude") and r.visit_completed_at is None,
        )
        for r, project_id in rows
        if r.visit_planned_at is not None
    ]
    now = clock.utcnow()
    result = []
    for offset in range(days):
        day = start + timedelta(days=offset)
        appointments = [
            b for b in bookings if b.planned_at.astimezone(clock.MADAGASCAR).date() == day
        ]
        slots = []
        for at in visits.slots(day):
            busy = any(
                b.request_id != req.id and b.planned_at < at + visits.LENGTH and b.end_at > at
                for b in appointments
            )
            reason = (
                "elapsed"
                if at <= now or at > now + timedelta(days=365)
                else "occupied"
                if busy
                else None
            )
            slots.append(
                VisitSlotOut(
                    starts_at=at,
                    ends_at=at + visits.LENGTH,
                    available=reason is None,
                    reason=reason,
                )
            )
        result.append(
            VisitDayOut(
                date=day, working=visits.working_day(day), slots=slots, bookings=appointments
            )
        )
    return VisitAgendaOut(engineer=PersonOut.model_validate(auth.user), server_now=now, days=result)

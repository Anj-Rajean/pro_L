"""Transitions transactionnelles communes aux trois modes de mise en relation."""

from __future__ import annotations

import uuid
from datetime import timedelta

from fastapi import Response
from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session

from app.auth.deps import AuthContext
from app.construction import service
from app.construction.matching_schemas import (
    ApplicationOut,
    AssignmentOut,
    MatchingMessageOut,
    MatchingSettingsIn,
    OpportunityOut,
    ProfessionalIn,
    PublicEngineerOut,
    ReportOut,
    VerificationIn,
)
from app.construction.models import (
    ConstructionRequest,
    MatchingMessage,
    MatchingSettings,
    OpportunityFavorite,
    OpportunityReport,
    RequestApplication,
    RequestAssignment,
)
from app.core import clock
from app.core.errors import bad_request, conflict, forbidden, not_found
from app.notifications import business
from app.notifications.service import Notifier
from app.rbac.models import Role
from app.users.models import EngineerProfile, EngineerVerificationEvent, User


def settings(db: Session) -> MatchingSettings:
    row = db.get(MatchingSettings, 1)
    if row is None:
        row = MatchingSettings(id=1)
        db.add(row)
        db.flush()
    return row


def require_engineer(auth: AuthContext) -> None:
    profile = auth.user.engineer_profile
    if (
        auth.user.role.kind != "ENGINEER"
        or not auth.user.is_active
        or profile is None
        or profile.verification_status != "verified"
    ):
        raise forbidden("engineer_not_verified", "Un compte ingénieur actif et vérifié est requis.")


def owner(db: Session, auth: AuthContext, request_id: uuid.UUID) -> ConstructionRequest:
    req = service.get_visible(db, auth, request_id, lock=True)
    if req.client_id != auth.user.id or not auth.can("demands.create"):
        raise forbidden(
            "client_selection_required", "Le client conserve le choix de son ingénieur."
        )
    return req


def editable(req: ConstructionRequest) -> None:
    if req.status != "soumise" or req.engineer_id is not None:
        raise conflict("matching_closed", "La mise en relation est terminée pour cette demande.")


def workload(db: Session, engineer_id: uuid.UUID) -> int:
    from app.projects.models import Project

    projects = (
        db.scalar(
            select(func.count())
            .select_from(Project)
            .where(
                Project.engineer_id == engineer_id,
                Project.status.in_(("planifie", "en_cours", "suspendu")),
            )
        )
        or 0
    )
    return projects + (
        db.scalar(
            select(func.count())
            .select_from(ConstructionRequest)
            .where(
                ConstructionRequest.engineer_id == engineer_id,
                ConstructionRequest.status.in_(service.OPEN_STATUSES),
            )
        )
        or 0
    )


def eligible(db: Session, user: User | None, req: ConstructionRequest | None = None) -> bool:
    if user is None or not user.is_active or user.role.kind != "ENGINEER":
        return False
    p = user.engineer_profile
    if p is not None:
        db.refresh(p)
    return bool(
        p
        and p.verification_status == "verified"
        and p.availability == "available"
        and workload(db, user.id) < p.capacity
        and (
            req is None
            or not p.intervention_region
            or not req.region
            or p.intervention_region.casefold() == req.region.casefold()
        )
    )


def public_profile(db: Session, user: User | None) -> PublicEngineerOut:
    if user is None:
        raise not_found("Profil professionnel introuvable.")
    p = user.engineer_profile
    if p is None:
        raise not_found("Profil professionnel introuvable.")
    return PublicEngineerOut(
        id=user.id,
        name=user.full_name,
        specialization=p.specialization,
        qualification=p.qualification,
        years_experience=p.years_experience,
        region=p.intervention_region,
        availability=p.availability,
        bio=p.bio,
        verified=p.verification_status == "verified",
        open_requests=workload(db, user.id),
        capacity=p.capacity,
    )


def compatibility(criteria: dict[str, float], weights: dict[str, float]) -> float:
    """Renormalise uniquement les critères renseignés ; aucun avis n'est inventé."""
    denominator = sum(weights.get(key, 0) for key in criteria)
    if not denominator:
        return 0
    return round(
        sum(value * weights.get(key, 0) for key, value in criteria.items()) / denominator, 2
    )


def directory(db: Session, req: ConstructionRequest | None = None) -> list[PublicEngineerOut]:
    config = settings(db)
    weights = {
        key: getattr(config, key)
        for key in (
            "proximity",
            "experience",
            "availability",
            "compatibility",
            "ratings",
            "workload",
        )
    }
    result = []
    candidates = (
        select(User)
        .join(EngineerProfile, EngineerProfile.user_id == User.id)
        .join(Role, Role.id == User.role_id)
        .where(
            User.status == "active",
            Role.kind == "ENGINEER",
            EngineerProfile.verification_status == "verified",
            EngineerProfile.availability == "available",
        )
        .order_by(User.id)
    )
    for user in db.scalars(candidates).unique():
        if not eligible(db, user, req):
            continue
        item = public_profile(db, user)
        if req:
            criteria = {
                "experience": min(item.years_experience / 15, 1) * 100,
                "availability": 100.0,
                "workload": max(0, 1 - item.open_requests / item.capacity) * 100,
            }
            if item.region and req.region:
                criteria["proximity"] = 100.0
            # La spécialité libre ne permet pas de déduire une qualification technique.
            item.missing = [key for key in weights if key not in criteria]
            item.criteria = criteria
            item.score = compatibility(criteria, weights)
        result.append(item)
    if req:
        result.sort(key=lambda item: (-(item.score or 0), str(item.id)))
    return result


def notify(
    db: Session,
    user: User | None,
    text: str,
    req: ConstructionRequest,
    *,
    engineer: bool = False,
    notifier: Notifier | None = None,
    subject: str = "Mise en relation",
) -> None:
    if notifier is not None:
        business.notify(
            db,
            notifier,
            user,
            "demand_updates",
            subject,
            text,
            "/opportunites" if engineer else f"/demandes/{req.id}",
        )
    elif user is not None and user.is_active:
        business.in_app(
            db,
            user,
            "demand_updates",
            subject,
            text,
            "/opportunites" if engineer else f"/demandes/{req.id}",
        )


def event(db: Session, req: ConstructionRequest, auth: AuthContext, text: str) -> None:
    service._event(db, req, auth.user, req.status, text)


def release(
    db: Session, req: ConstructionRequest, assignment: RequestAssignment, state: str
) -> None:
    assignment.status = state
    assignment.decided_at = clock.utcnow()
    for application in db.scalars(
        select(RequestApplication).where(
            RequestApplication.request_id == req.id, RequestApplication.status == "selected"
        )
    ):
        application.status = "pending"
    if (
        req.status == "soumise"
        and req.matching_mode == "open"
        and req.publication_status == "paused"
    ):
        req.publication_status = "published"
    db.flush()


def expire(db: Session, req: ConstructionRequest, notifier: Notifier | None = None) -> None:
    pending = db.scalar(
        select(RequestAssignment).where(
            RequestAssignment.request_id == req.id, RequestAssignment.status == "pending"
        )
    )
    if pending and pending.expires_at and pending.expires_at <= clock.utcnow():
        release(db, req, pending, "expired")
        service._event(
            db, req, None, req.status, "Invitation expirée ; un nouveau choix est possible."
        )
        notify(
            db,
            req.client,
            "Votre invitation a expiré. Vous pouvez choisir un autre ingénieur.",
            req,
            notifier=notifier,
        )
        engineer = db.get(User, pending.engineer_id)
        if engineer:
            notify(db, engineer, "Une invitation a expiré.", req, engineer=True, notifier=notifier)


def invite(
    db: Session,
    auth: AuthContext,
    request_id: uuid.UUID,
    engineer_id: uuid.UUID,
    notifier: Notifier | None = None,
    *,
    commit: bool = True,
) -> AssignmentOut:
    req = owner(db, auth, request_id)
    editable(req)
    expire(db, req, notifier)
    current = db.scalar(
        select(RequestAssignment).where(
            RequestAssignment.request_id == req.id,
            RequestAssignment.status.in_(("pending", "accepted", "legacy")),
        )
    )
    if current:
        if current.engineer_id == engineer_id and current.status == "pending":
            db.commit()
            return assignment_out(current, req)
        raise conflict(
            "invitation_pending", "Annulez la proposition en cours avant un autre choix."
        )
    # Le verrou ingénieur sérialise les confirmations et changements de capacité.
    engineer = db.scalar(select(User).where(User.id == engineer_id).with_for_update(of=User))
    if engineer is None or not eligible(db, engineer, req):
        raise bad_request("invalid_engineer", "Cet ingénieur ne peut pas recevoir cette demande.")
    if req.matching_mode == "open":
        application = db.scalar(
            select(RequestApplication).where(
                RequestApplication.request_id == req.id,
                RequestApplication.engineer_id == engineer_id,
            )
        )
        if application is None or application.status != "pending":
            raise conflict("application_required", "Sélectionnez une candidature en attente.")
        application.status = "selected"
        req.publication_status = "paused"
    proposal = RequestAssignment(
        request_id=req.id,
        engineer_id=engineer_id,
        proposed_by=auth.user.id,
        status="pending",
        expires_at=clock.utcnow() + timedelta(hours=settings(db).invitation_hours),
    )
    db.add(proposal)
    event(db, req, auth, f"Invitation envoyée à {engineer.full_name}.")
    notify(
        db,
        engineer,
        "Une demande attend votre confirmation.",
        req,
        engineer=True,
        notifier=notifier,
    )
    db.flush()
    result = assignment_out(proposal, req)
    if commit:
        db.commit()
    return result


def assignment_out(row: RequestAssignment, req: ConstructionRequest) -> AssignmentOut:
    return AssignmentOut(
        id=row.id,
        request_id=req.id,
        engineer_id=row.engineer_id,
        status=row.status,
        expires_at=row.expires_at,
        created_at=row.created_at,
        title=req.title,
        city=req.city,
    )


def assignments(
    db: Session, auth: AuthContext, request_id: uuid.UUID | None = None
) -> list[AssignmentOut]:
    query = select(ConstructionRequest)
    if request_id:
        query = query.where(ConstructionRequest.id == request_id)
        service.get_visible(db, auth, request_id)
    else:
        require_engineer(auth)
        query = query.where(
            ConstructionRequest.id.in_(
                select(RequestAssignment.request_id).where(
                    RequestAssignment.engineer_id == auth.user.id
                )
            )
        )
    result: list[AssignmentOut] = []
    for req in db.scalars(
        query.order_by(ConstructionRequest.id).with_for_update(of=ConstructionRequest)
    ).unique():
        expire(db, req)
        rows = select(RequestAssignment).where(RequestAssignment.request_id == req.id)
        if not request_id:
            rows = rows.where(RequestAssignment.engineer_id == auth.user.id)
        result.extend(
            assignment_out(row, req)
            for row in db.scalars(rows.order_by(RequestAssignment.created_at.desc()))
        )
    db.commit()
    return result


def decide(  # noqa: PLR0912 - décisions communes aux trois modes
    db: Session,
    auth: AuthContext,
    assignment_id: uuid.UUID,
    decision: str,
    notifier: Notifier | None = None,
) -> AssignmentOut:
    row = db.get(RequestAssignment, assignment_id)
    if row is None or auth.user.id not in (row.engineer_id, row.proposed_by):
        raise not_found("Invitation introuvable.")
    req = db.scalar(
        select(ConstructionRequest)
        .where(ConstructionRequest.id == row.request_id)
        .with_for_update(of=ConstructionRequest)
    )
    if req is None:
        raise not_found("Demande introuvable.")
    db.refresh(row)
    expire(db, req, notifier)
    if row.status != "pending":
        db.commit()  # conserve une expiration constatée, même si la réponse suivante est un conflit
        raise conflict("invitation_closed", "Cette invitation est expirée ou déjà traitée.")
    if decision == "cancel":
        if req.client_id != auth.user.id:
            raise forbidden("client_only", "Seul le client peut annuler cette invitation.")
        release(db, req, row, "cancelled")
    else:
        require_engineer(auth)
        if row.engineer_id != auth.user.id:
            raise not_found("Invitation introuvable.")
        editable(req)
        if decision == "decline":
            release(db, req, row, "declined")
        else:
            user = db.scalar(select(User).where(User.id == auth.user.id).with_for_update(of=User))
            if user is not None:
                db.refresh(user)
            if not eligible(db, user, req):
                raise conflict(
                    "engineer_unavailable", "Votre profil ne permet plus cette prise en charge."
                )
            row.status = "accepted"
            row.decided_at = clock.utcnow()
            req.engineer_id = row.engineer_id
            req.assigned_at = clock.utcnow()
            req.publication_status = "closed"
            service._event(
                db, req, auth.user, "affectee", "Prise en charge confirmée par l’ingénieur."
            )
            for application in db.scalars(
                select(RequestApplication).where(RequestApplication.request_id == req.id)
            ):
                if application.engineer_id == row.engineer_id and application.status == "selected":
                    application.status = "confirmed"
                elif application.engineer_id != row.engineer_id and application.status == "pending":
                    application.status = "rejected"
                    candidate = db.get(User, application.engineer_id)
                    notify(
                        db,
                        candidate,
                        "Un autre ingénieur a confirmé la prise en charge.",
                        req,
                        engineer=True,
                    )
    event(db, req, auth, f"Invitation : {row.status}.")
    notify(
        db,
        req.client,
        {
            "accepted": "L’ingénieur a confirmé sa prise en charge.",
            "declined": (
                "L’ingénieur a refusé l’invitation. Vous pouvez choisir un autre professionnel."
            ),
            "cancelled": "L’invitation a été annulée.",
        }[row.status],
        req,
        notifier=notifier,
        subject="Votre demande est prise en charge"
        if row.status == "accepted"
        else "Invitation clôturée",
    )
    if row.status == "accepted":
        notify(
            db,
            auth.user,
            "Votre prise en charge est confirmée.",
            req,
            engineer=True,
            notifier=notifier,
        )
    result = assignment_out(row, req)
    db.commit()
    return result


def change_mode(db: Session, auth: AuthContext, request_id: uuid.UUID, mode: str) -> None:
    req = owner(db, auth, request_id)
    editable(req)
    if req.matching_mode == mode:
        return
    for row in db.scalars(
        select(RequestAssignment).where(
            RequestAssignment.request_id == req.id, RequestAssignment.status == "pending"
        )
    ):
        release(db, req, row, "cancelled")
    if mode != req.matching_mode:
        for application in db.scalars(
            select(RequestApplication).where(
                RequestApplication.request_id == req.id,
                RequestApplication.status.in_(("pending", "selected")),
            )
        ):
            application.status = "rejected"
    req.matching_mode = mode
    req.publication_status = (
        ("published" if settings(db).automatic_publication else "review")
        if mode == "open"
        else "private"
    )
    event(db, req, auth, f"Mode de mise en relation : {mode}.")
    db.commit()


def opportunity_query() -> Select[ConstructionRequest]:
    return select(ConstructionRequest).where(
        ConstructionRequest.matching_mode == "open",
        ConstructionRequest.publication_status == "published",
        ConstructionRequest.status == "soumise",
    )


def sweep_expired(db: Session, notifier: Notifier | None = None) -> int:
    """Rouvre les annonces même si le client ne consulte plus son dossier."""
    rows = db.scalars(
        select(ConstructionRequest)
        .where(
            ConstructionRequest.id.in_(
                select(RequestAssignment.request_id).where(
                    RequestAssignment.status == "pending",
                    RequestAssignment.expires_at <= clock.utcnow(),
                )
            )
        )
        .order_by(ConstructionRequest.id)
        .limit(100)
        .with_for_update(of=ConstructionRequest, skip_locked=True)
    ).unique()
    count = 0
    for req in rows:
        expire(db, req, notifier)
        count += 1
    db.commit()
    return count


def opportunities(
    db: Session, auth: AuthContext, page: int, q: str | None, region: str | None, view: str
) -> list[OpportunityOut]:
    require_engineer(auth)
    sweep_expired(db)
    query = opportunity_query()
    if q:
        query = query.where(
            ConstructionRequest.title.ilike("%" + q.replace("%", "").replace("_", "") + "%")
        )
    if region:
        query = query.where(ConstructionRequest.region == region)
    profile = auth.user.engineer_profile
    if view == "compatible" and profile and profile.intervention_region:
        query = query.where(ConstructionRequest.region == profile.intervention_region)
    if view == "favorites":
        query = query.where(
            ConstructionRequest.id.in_(
                select(OpportunityFavorite.request_id).where(
                    OpportunityFavorite.engineer_id == auth.user.id
                )
            )
        )
    if view == "applications":
        query = select(ConstructionRequest).where(
            ConstructionRequest.id.in_(
                select(RequestApplication.request_id).where(
                    RequestApplication.engineer_id == auth.user.id
                )
            )
        )
    result = []
    for req in db.scalars(
        query.order_by(ConstructionRequest.created_at.desc(), ConstructionRequest.id)
        .offset((page - 1) * 20)
        .limit(20)
    ).unique():
        application = db.scalar(
            select(RequestApplication).where(
                RequestApplication.request_id == req.id,
                RequestApplication.engineer_id == auth.user.id,
            )
        )
        result.append(
            OpportunityOut(
                id=req.id,
                reference=req.reference,
                title=req.title,
                city=req.city,
                region=req.region,
                construction_type=req.construction_type,
                surface=float(req.surface),
                levels=req.levels,
                created_at=req.created_at,
                favorite=db.get(OpportunityFavorite, (req.id, auth.user.id)) is not None,
                application_status=application.status if application else None,
                application_id=application.id if application else None,
            )
        )
    return result


def apply(
    db: Session,
    auth: AuthContext,
    request_id: uuid.UUID,
    message: str,
    notifier: Notifier | None = None,
) -> None:
    require_engineer(auth)
    req = db.scalar(
        opportunity_query()
        .where(ConstructionRequest.id == request_id)
        .with_for_update(of=ConstructionRequest)
    )
    if req is None:
        raise not_found("Opportunité introuvable.")
    if not eligible(db, auth.user, req):
        raise conflict("engineer_unavailable", "Votre profil ne permet pas cette candidature.")
    if db.scalar(
        select(RequestApplication.id).where(
            RequestApplication.request_id == req.id, RequestApplication.engineer_id == auth.user.id
        )
    ):
        raise conflict("application_exists", "Vous avez déjà candidaté à cette demande.")
    db.add(
        RequestApplication(
            request_id=req.id, engineer_id=auth.user.id, message=message, status="pending"
        )
    )
    event(db, req, auth, "Nouvelle candidature reçue.")
    notify(db, req.client, "Vous avez reçu une nouvelle candidature.", req, notifier=notifier)
    db.commit()


def applications(db: Session, auth: AuthContext, request_id: uuid.UUID) -> list[ApplicationOut]:
    req = owner(db, auth, request_id)
    return [
        ApplicationOut(
            id=row.id,
            request_id=req.id,
            engineer=public_profile(db, db.get(User, row.engineer_id)),
            message=row.message,
            status=row.status,
            created_at=row.created_at,
        )
        for row in db.scalars(
            select(RequestApplication)
            .where(RequestApplication.request_id == req.id)
            .order_by(RequestApplication.created_at)
        )
    ]


def update_settings(db: Session, body: MatchingSettingsIn) -> MatchingSettings:
    weights = body.model_dump(exclude={"invitation_hours", "automatic_publication"})
    if abs(sum(weights.values()) - 1) > 0.000001:
        raise bad_request("invalid_weights", "La somme des pondérations doit être égale à 1.")
    row = settings(db)
    for key, value in body.model_dump().items():
        setattr(row, key, value)
    return row


def search_directory(
    auth: AuthContext, db: Session, q: str | None, region: str | None, page: int
) -> list[PublicEngineerOut]:
    rows = directory(db)
    rows = [
        row
        for row in rows
        if (not q or q.casefold() in (row.name + " " + (row.specialization or "")).casefold())
        and (not region or row.region == region)
    ]
    return rows[(page - 1) * 20 : page * 20]


def favorite(request_id: uuid.UUID, auth: AuthContext, db: Session) -> Response:
    require_engineer(auth)
    if db.scalar(opportunity_query().where(ConstructionRequest.id == request_id)) is None:
        raise not_found("Opportunité introuvable.")
    from sqlalchemy.dialects.postgresql import insert

    db.execute(
        insert(OpportunityFavorite)
        .values(request_id=request_id, engineer_id=auth.user.id)
        .on_conflict_do_nothing()
    )
    db.commit()
    return Response(status_code=204)


def unfavorite(request_id: uuid.UUID, auth: AuthContext, db: Session) -> Response:
    require_engineer(auth)
    row = db.get(OpportunityFavorite, (request_id, auth.user.id))
    if row:
        db.delete(row)
        db.commit()
    return Response(status_code=204)


def application_decision(
    application_id: uuid.UUID, decision: str, auth: AuthContext, db: Session
) -> Response:
    row = db.get(RequestApplication, application_id)
    if row is None:
        raise not_found("Candidature introuvable.")
    if decision == "reject":
        req = owner(db, auth, row.request_id)
    else:
        require_engineer(auth)
        if row.engineer_id != auth.user.id:
            raise not_found("Candidature introuvable.")
        possible_req = db.scalar(
            select(ConstructionRequest)
            .where(ConstructionRequest.id == row.request_id)
            .with_for_update(of=ConstructionRequest)
        )
        if possible_req is None:
            raise not_found("Demande introuvable.")
        req = possible_req
    db.refresh(row)  # la sélection peut avoir évolué pendant l’attente du verrou
    if row.status != "pending":
        raise conflict("application_closed", "Cette candidature ne peut plus être modifiée.")
    row.status = "rejected" if decision == "reject" else "withdrawn"
    event(db, req, auth, "Candidature refusée." if decision == "reject" else "Candidature retirée.")
    if decision == "reject":
        notify(
            db,
            db.get(User, row.engineer_id),
            "Votre candidature n’a pas été retenue.",
            req,
            engineer=True,
        )
    db.commit()
    return Response(status_code=204)


def professional(body: ProfessionalIn, auth: AuthContext, db: Session) -> Response:
    if auth.user.role.kind != "ENGINEER" or auth.user.engineer_profile is None:
        raise not_found("Profil professionnel introuvable.")
    db.scalar(select(User).where(User.id == auth.user.id).with_for_update(of=User))
    for key, value in body.model_dump().items():
        setattr(auth.user.engineer_profile, key, value)
    db.commit()
    return Response(status_code=204)


def require_admin(auth: AuthContext) -> None:
    if not auth.can("demands.assign"):
        raise forbidden("permission_denied", "Permission insuffisante.")


def verify(
    engineer_id: uuid.UUID, body: VerificationIn, auth: AuthContext, db: Session
) -> Response:
    require_admin(auth)
    user = db.scalar(select(User).where(User.id == engineer_id).with_for_update(of=User))
    if user is None or user.role.kind != "ENGINEER" or user.engineer_profile is None:
        raise not_found("Ingénieur introuvable.")
    user.engineer_profile.verification_status = body.status
    user.engineer_profile.verification_reason = body.reason
    user.engineer_profile.verified_at = clock.utcnow() if body.status == "verified" else None
    user.engineer_profile.verified_by = auth.user.id
    db.add(
        EngineerVerificationEvent(
            engineer_id=user.id,
            actor_id=auth.user.id,
            status=body.status,
            reason=body.reason,
            created_at=clock.utcnow(),
        )
    )
    from app.notifications import business

    labels = {
        "verified": "validée",
        "rejected": "refusée",
        "suspended": "suspendue",
        "pending": "en attente",
    }
    business.in_app(
        db,
        user,
        "account_updates",
        "Vérification professionnelle",
        f"Votre vérification professionnelle est {labels[body.status]}."
        + (f" Motif : {body.reason}" if body.reason else ""),
        "/compte/profil-professionnel",
    )
    from app.audit import service as audit

    audit.record(
        db,
        "engineer.verification",
        actor_id=auth.user.id,
        target_type="user",
        target_id=user.id,
        details={"status": body.status},
    )
    db.commit()
    return Response(status_code=204)


def engineer_reviews(db: Session) -> list[dict[str, object]]:
    rows = db.scalars(
        select(User)
        .join(EngineerProfile, EngineerProfile.user_id == User.id)
        .join(Role, Role.id == User.role_id)
        .where(User.status != "deactivated", Role.kind == "ENGINEER")
        .order_by(EngineerProfile.submitted_at.desc().nullslast(), User.created_at.desc())
        .limit(500)
    )
    return [
        {
            "id": user.id,
            "email": user.email,
            "first_name": user.first_name,
            "last_name": user.last_name,
            "qualification": user.engineer_profile.qualification,
            "specialization": user.engineer_profile.specialization,
            "intervention_region": user.engineer_profile.intervention_region,
            "years_experience": user.engineer_profile.years_experience,
            "registration_number": user.engineer_profile.registration_number,
            "verification_status": user.engineer_profile.verification_status,
            "verification_reason": user.engineer_profile.verification_reason,
            "submitted_at": user.engineer_profile.submitted_at,
        }
        for user in rows
        if user.engineer_profile is not None
    ]


def engineer_verification_history(
    db: Session, engineer_id: uuid.UUID
) -> list[EngineerVerificationEvent]:
    user = db.get(User, engineer_id)
    if user is None or user.role.kind != "ENGINEER":
        raise not_found("Ingénieur introuvable.")
    return list(
        db.scalars(
            select(EngineerVerificationEvent)
            .where(EngineerVerificationEvent.engineer_id == engineer_id)
            .order_by(EngineerVerificationEvent.created_at.desc(), EngineerVerificationEvent.id)
        )
    )


def put_settings(body: MatchingSettingsIn, auth: AuthContext, db: Session) -> MatchingSettingsIn:
    require_admin(auth)
    row = update_settings(db, body)
    from app.audit import service as audit

    audit.record(db, "matching.settings", actor_id=auth.user.id, details=body.model_dump())
    db.commit()
    return MatchingSettingsIn.model_validate(row, from_attributes=True)


def moderate(request_id: uuid.UUID, decision: str, auth: AuthContext, db: Session) -> Response:
    require_admin(auth)
    req = service.get_visible(db, auth, request_id, lock=True)
    editable(req)
    if req.matching_mode != "open":
        raise conflict("not_publication", "Cette demande n’est pas une annonce ouverte.")
    if decision == "publish" and req.publication_status == "paused":
        raise conflict("invitation_pending", "Une sélection est déjà en cours.")
    if decision == "reject":
        for proposal in db.scalars(
            select(RequestAssignment).where(
                RequestAssignment.request_id == req.id, RequestAssignment.status == "pending"
            )
        ):
            release(db, req, proposal, "cancelled")
    for report in db.scalars(
        select(OpportunityReport).where(
            OpportunityReport.request_id == req.id, OpportunityReport.resolved_at.is_(None)
        )
    ):
        report.resolved_at = clock.utcnow()
    req.publication_status = "published" if decision == "publish" else "rejected"
    event(
        db,
        req,
        auth,
        "Annonce publiée." if decision == "publish" else "Annonce retirée par la modération.",
    )
    db.commit()
    return Response(status_code=204)


def statistics(auth: AuthContext, db: Session) -> dict[str, object]:
    require_admin(auth)
    counts = dict(
        db.execute(
            select(ConstructionRequest.matching_mode, func.count()).group_by(
                ConstructionRequest.matching_mode
            )
        ).all()
    )
    total = sum(counts.values())
    assigned = (
        db.scalar(
            select(func.count())
            .select_from(ConstructionRequest)
            .where(ConstructionRequest.engineer_id.is_not(None))
        )
        or 0
    )
    accepted = (
        db.scalar(
            select(func.count())
            .select_from(RequestAssignment)
            .where(RequestAssignment.status == "accepted")
        )
        or 0
    )
    answered = (
        db.scalar(
            select(func.count())
            .select_from(RequestAssignment)
            .where(RequestAssignment.status.in_(("accepted", "declined")))
        )
        or 0
    )
    open_count = (
        db.scalar(
            select(func.count())
            .select_from(ConstructionRequest)
            .where(ConstructionRequest.status.in_(service.OPEN_STATUSES))
        )
        or 0
    )
    converted = (
        db.scalar(
            select(func.count())
            .select_from(ConstructionRequest)
            .where(ConstructionRequest.status == "acceptee")
        )
        or 0
    )
    applications_count = db.scalar(select(func.count()).select_from(RequestApplication)) or 0
    unanswered = (
        db.scalar(
            select(func.count())
            .select_from(RequestAssignment)
            .where(RequestAssignment.status.in_(("pending", "expired")))
        )
        or 0
    )
    delay = db.scalar(
        select(
            func.avg(
                func.extract(
                    "epoch", ConstructionRequest.assigned_at - ConstructionRequest.created_at
                )
            )
        ).where(ConstructionRequest.assigned_at.is_not(None))
    )
    return {
        "open": open_count,
        "average_assignment_hours": float(delay) / 3600 if delay is not None else None,
        "average_applications": applications_count / total if total else 0,
        "unanswered_invitations": unanswered,
        "conversion_rate": converted / total if total else 0,
        "by_mode": counts,
        "total": total,
        "assignment_rate": assigned / total if total else 0,
        "invitation_acceptance_rate": accepted / answered if answered else 0,
    }


def conversation(
    db: Session,
    auth: AuthContext,
    request_id: uuid.UUID,
    engineer_id: uuid.UUID,
    *,
    write: bool = False,
) -> ConstructionRequest:
    req = db.scalar(
        select(ConstructionRequest)
        .where(ConstructionRequest.id == request_id)
        .with_for_update(of=ConstructionRequest)
    )
    if req is None or auth.user.id not in (req.client_id, engineer_id):
        raise not_found("Échange introuvable.")
    if auth.user.id == engineer_id:
        require_engineer(auth)
    application = db.scalar(
        select(RequestApplication).where(
            RequestApplication.request_id == req.id, RequestApplication.engineer_id == engineer_id
        )
    )
    proposal = db.scalar(
        select(RequestAssignment)
        .where(RequestAssignment.request_id == req.id, RequestAssignment.engineer_id == engineer_id)
        .order_by(RequestAssignment.created_at.desc())
        .limit(1)
    )
    if application is None and proposal is None:
        raise not_found("Échange introuvable.")
    if write and (
        req.status != "soumise"
        or not (
            (
                proposal
                and proposal.status == "pending"
                and proposal.expires_at is not None
                and proposal.expires_at > clock.utcnow()
            )
            or (application and application.status in ("pending", "selected"))
        )
    ):
        raise conflict("conversation_closed", "Cet échange est désormais en lecture seule.")
    return req


def messages(
    db: Session, auth: AuthContext, request_id: uuid.UUID, engineer_id: uuid.UUID
) -> list[MatchingMessageOut]:
    conversation(db, auth, request_id, engineer_id)
    return [
        MatchingMessageOut.model_validate(row)
        for row in db.scalars(
            select(MatchingMessage)
            .where(
                MatchingMessage.request_id == request_id, MatchingMessage.engineer_id == engineer_id
            )
            .order_by(MatchingMessage.created_at.desc())
            .limit(100)
        )
    ][::-1]


def send_message(
    db: Session,
    auth: AuthContext,
    request_id: uuid.UUID,
    engineer_id: uuid.UUID,
    body: str,
    notifier: Notifier,
) -> None:
    req = conversation(db, auth, request_id, engineer_id, write=True)
    db.add(
        MatchingMessage(
            request_id=request_id, engineer_id=engineer_id, author_id=auth.user.id, body=body
        )
    )
    recipient = req.client if auth.user.id == engineer_id else db.get(User, engineer_id)
    notify(
        db,
        recipient,
        "Vous avez reçu une demande de précisions sur une mise en relation.",
        req,
        engineer=auth.user.id != engineer_id,
        notifier=notifier,
    )
    event(db, req, auth, "Un message privé a été échangé avant prise en charge.")
    db.commit()


def report_opportunity(db: Session, auth: AuthContext, request_id: uuid.UUID, reason: str) -> None:
    require_engineer(auth)
    req = db.scalar(
        opportunity_query()
        .where(ConstructionRequest.id == request_id)
        .with_for_update(of=ConstructionRequest)
    )
    if req is None:
        raise not_found("Opportunité introuvable.")
    if db.scalar(
        select(OpportunityReport.id).where(
            OpportunityReport.request_id == req.id, OpportunityReport.reporter_id == auth.user.id
        )
    ):
        return
    db.add(OpportunityReport(request_id=req.id, reporter_id=auth.user.id, reason=reason))
    business.notify_holders(
        db,
        "demands.assign",
        "demand_updates",
        "Annonce signalée",
        f"La demande {req.reference} nécessite une vérification.",
        "/admin/mise-en-relation",
    )
    event(db, req, auth, "Annonce signalée pour modération.")
    db.commit()


def reports(db: Session, auth: AuthContext) -> list[ReportOut]:
    require_admin(auth)
    return [
        ReportOut.model_validate(row)
        for row in db.scalars(
            select(OpportunityReport)
            .where(OpportunityReport.resolved_at.is_(None))
            .order_by(OpportunityReport.created_at)
            .limit(100)
        )
    ]


def notify_created(db: Session, req: ConstructionRequest, notifier: Notifier | None) -> None:
    if req.matching_mode == "open":
        notify(
            db,
            req.client,
            "Votre annonce est publiée."
            if req.publication_status == "published"
            else "Votre annonce attend la modération.",
            req,
            notifier=notifier,
        )
        if req.publication_status == "published":
            for profile in directory(db, req)[:20]:
                notify(
                    db,
                    db.get(User, profile.id),
                    "Une nouvelle opportunité est disponible dans votre zone.",
                    req,
                    engineer=True,
                    notifier=notifier,
                )
    elif req.matching_mode == "assisted":
        available = directory(db, req)
        notify(
            db,
            req.client,
            "Des recommandations sont disponibles pour votre demande."
            if available
            else "Aucun ingénieur n’est disponible pour le moment. Votre demande est conservée.",
            req,
            notifier=notifier,
        )

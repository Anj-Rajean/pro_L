"""Catalogue des prestations et cycle de vie des devis (RG07–RG10)."""

from __future__ import annotations

import uuid
from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.audit import service as audit
from app.auth.deps import AuthContext
from app.construction import service as demands
from app.construction.models import ConstructionRequest
from app.core import clock
from app.core.errors import bad_request, conflict, forbidden, not_found
from app.core.request_meta import ClientInfo
from app.notifications import business
from app.notifications.service import Notifier
from app.quotes import finance
from app.quotes.models import Quote, QuoteLine, QuoteSettings, Service
from app.quotes.schemas import (
    QuoteCreateIn,
    QuoteDetailsIn,
    QuoteLineOut,
    QuoteOut,
    QuoteResponseIn,
    QuoteSettingsIn,
    QuoteSettingsOut,
    QuoteUpdateIn,
    ServiceIn,
    ServiceOut,
)

DEFAULT_VALIDITY_DAYS = 30
_PATH = "/devis/{id}"


# --- Catalogue des prestations ----------------------------------------------------------


def list_services(db: Session, *, include_inactive: bool) -> list[ServiceOut]:
    stmt = select(Service).order_by(Service.category, Service.designation)
    if not include_inactive:
        stmt = stmt.where(Service.active.is_(True))
    return [ServiceOut.model_validate(s) for s in db.scalars(stmt)]


def save_service(
    db: Session,
    auth: AuthContext,
    body: ServiceIn,
    client: ClientInfo,
    service_id: uuid.UUID | None = None,
) -> ServiceOut:
    if service_id is None:
        service = Service(**body.model_dump())
        db.add(service)
    else:
        found = db.get(Service, service_id)
        if found is None:
            raise not_found("Prestation introuvable.")
        service = found
        for key, value in body.model_dump().items():
            setattr(service, key, value)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise conflict(
            "duplicate", "Une prestation porte déjà cette désignation.", "designation"
        ) from None
    audit.record(
        db,
        "catalog.service_saved",
        actor_id=auth.user.id,
        client=client,
        target_type="service",
        target_id=service.id,
    )
    db.commit()
    return ServiceOut.model_validate(service)


# --- Lecture ----------------------------------------------------------------------------


def _amount(quantity: Decimal, unit_price: Decimal) -> Decimal:
    """RG08 : montant = quantité × prix unitaire, arrondi au centime (comme la contrainte SQL)."""
    return (quantity * unit_price).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def to_out(db: Session, auth: AuthContext, quote: Quote, req: ConstructionRequest) -> QuoteOut:
    from app.projects.models import Project

    project_id = db.scalar(select(Project.id).where(Project.quote_id == quote.id))
    return _out(auth, quote, req, project_id)


def _out(
    auth: AuthContext, quote: Quote, req: ConstructionRequest, project_id: uuid.UUID | None
) -> QuoteOut:
    is_engineer = req.engineer_id == auth.user.id and auth.can("quotes.manage_assigned")
    is_client = req.client_id == auth.user.id and auth.can("quotes.respond")
    details = QuoteDetailsIn.model_validate(quote.details) if quote.details else None
    return QuoteOut(
        details=details,
        tax_rate=quote.tax_rate,
        discount_kind=quote.discount_kind,
        discount_value=quote.discount_value,
        deposit_kind=quote.deposit_kind,
        deposit_value=quote.deposit_value,
        financials=quote.financials,
        proposed_start=quote.proposed_start,
        proposed_end=quote.proposed_end,
        id=quote.id,
        reference=f"DEV-{req.number:05d}-V{quote.version}",
        request_id=req.id,
        request_reference=req.reference,
        request_title=req.title,
        version=quote.version,
        status=quote.status,
        valid_until=quote.valid_until,
        total=quote.total,
        notes=quote.notes,
        client_comment=quote.client_comment,
        sent_at=quote.sent_at,
        responded_at=quote.responded_at,
        created_at=quote.created_at,
        lines=[QuoteLineOut.model_validate(line) for line in quote.lines],
        engineer_name=details.engineer_name
        if details
        else req.engineer.full_name
        if req.engineer
        else "",
        client_name=details.client_name if details else req.client.full_name,
        is_expired=quote.is_expired,
        can_edit=is_engineer
        and quote.status == "brouillon"
        and req.status in ("faisable", "devis"),
        can_respond=is_client
        and quote.status == "envoye"
        and req.status == "devis"
        and not quote.is_expired,
        project_id=project_id,
    )


def _get(
    db: Session, auth: AuthContext, quote_id: uuid.UUID, *, lock: bool = False
) -> tuple[Quote, ConstructionRequest]:
    quote = db.get(Quote, quote_id)
    if quote is None:
        raise not_found("Devis introuvable.")
    req = demands.get_visible(db, auth, quote.request_id, lock=lock)
    # Un brouillon n'existe pas pour le client.
    if (
        quote.status == "brouillon"
        and req.engineer_id != auth.user.id
        and not auth.can("projects.read_all")
    ):
        raise not_found("Devis introuvable.")
    if lock:
        db.refresh(quote, with_for_update=True)
    return quote, req


def get(db: Session, auth: AuthContext, quote_id: uuid.UUID) -> QuoteOut:
    quote, req = _get(db, auth, quote_id)
    return to_out(db, auth, quote, req)


def list_visible(db: Session, auth: AuthContext) -> list[QuoteOut]:
    from app.projects.models import Project

    conditions = demands.visibility_filter(auth)
    if not conditions:
        return []
    stmt = (
        select(Quote, ConstructionRequest, Project.id)
        .join(ConstructionRequest, ConstructionRequest.id == Quote.request_id)
        .outerjoin(Project, Project.quote_id == Quote.id)
        .options(selectinload(Quote.lines))
    )
    if conditions != [True]:
        stmt = stmt.where(or_(*conditions))  # type: ignore[arg-type]
    stmt = stmt.order_by(Quote.updated_at.desc()).limit(500)
    out = []
    for quote, req, project_id in db.execute(stmt).all():
        if (
            quote.status == "brouillon"
            and req.engineer_id != auth.user.id
            and not auth.can("projects.read_all")
        ):
            continue
        out.append(_out(auth, quote, req, project_id))
    return out


# --- Ingénieur --------------------------------------------------------------------------


def create(
    db: Session, auth: AuthContext, request_id: uuid.UUID, body: QuoteCreateIn, client: ClientInfo
) -> QuoteOut:
    req = demands.get_visible(db, auth, request_id, lock=True)
    demands.require_assigned_engineer(auth, req, "quotes.manage_assigned")
    # RG06 : le statut « faisable » n'est atteint qu'après une étude validée et favorable.
    if req.status not in ("faisable", "devis"):
        raise conflict("study_required", "Un devis exige une étude technique validée et faisable.")
    quotes = list(
        db.scalars(select(Quote).where(Quote.request_id == req.id).order_by(Quote.version))
    )
    # Un devis expiré n'attend plus de réponse : il ne bloque pas la version suivante.
    if any(q.status == "brouillon" or (q.status == "envoye" and not q.is_expired) for q in quotes):
        raise conflict(
            "quote_pending", "Un devis est déjà en préparation ou en attente de réponse du client."
        )
    previous = quotes[-1] if quotes else None
    settings = db.get(QuoteSettings, 1)
    quote = Quote(
        tax_rate=settings.default_tax_rate if settings else None,
        details=_details(req),
        proposed_start=req.desired_start,
        discount_kind="percent",
        discount_value=Decimal(0),
        deposit_kind="percent",
        deposit_value=Decimal(0),
        request_id=req.id,
        version=(previous.version + 1) if previous else 1,
        engineer_id=auth.user.id,
        status="brouillon",
        valid_until=clock.today() + timedelta(days=DEFAULT_VALIDITY_DAYS),
        total=Decimal(0),
    )
    if previous is not None and body.copy_previous:
        quote.notes = previous.notes
        for field in (
            "tax_rate",
            "discount_kind",
            "discount_value",
            "deposit_kind",
            "deposit_value",
            "details",
            "proposed_start",
            "proposed_end",
        ):
            setattr(quote, field, getattr(previous, field))
        quote.financials = dict(previous.financials) if previous.financials else None
        quote.total = previous.total
        quote.lines = [
            QuoteLine(
                service_id=line.service_id,
                lot=line.category,
                position=line.position,
                designation=line.designation,
                unit=line.unit,
                quantity=line.quantity,
                unit_price=line.unit_price,
                amount=line.amount,
            )
            for line in previous.lines
        ]
    if not previous or not body.copy_previous:
        quote.financials = {
            k: str(v)
            for k, v in finance.calculate(
                Decimal(0),
                quote.tax_rate,
                quote.discount_kind,
                quote.discount_value,
                quote.deposit_kind,
                quote.deposit_value,
            ).items()
        }
    db.add(quote)
    db.flush()
    audit.record(
        db,
        "quote.created",
        actor_id=auth.user.id,
        client=client,
        target_type="quote",
        target_id=quote.id,
        details={"version": quote.version},
    )
    db.commit()
    db.refresh(quote)
    return to_out(db, auth, quote, req)


def update(db: Session, auth: AuthContext, quote_id: uuid.UUID, body: QuoteUpdateIn) -> QuoteOut:
    quote, req = _get(db, auth, quote_id, lock=True)
    demands.require_assigned_engineer(auth, req, "quotes.manage_assigned")
    if quote.status != "brouillon":
        raise conflict(
            "not_editable", "Un devis transmis n'est plus modifiable : créez une nouvelle version."
        )
    if body.valid_until is not None and body.valid_until < clock.today():
        raise bad_request("invalid_date", "La date de validité est déjà passée.", "valid_until")
    service_ids = {line.service_id for line in body.lines if line.service_id}
    if service_ids:
        known = set(db.scalars(select(Service.id).where(Service.id.in_(service_ids))))
        if service_ids - known:
            raise bad_request("unknown_service", "Prestation inconnue.", "lines")
    for field in (
        "tax_rate",
        "discount_kind",
        "discount_value",
        "deposit_kind",
        "deposit_value",
        "proposed_start",
        "proposed_end",
    ):
        if field in body.model_fields_set:
            setattr(quote, field, getattr(body, field))
    if quote.proposed_start and quote.proposed_end and quote.proposed_end < quote.proposed_start:
        raise bad_request("invalid_dates", "La fin proposée précède le début.", "proposed_end")
    if body.details is not None:
        quote.details = body.details.model_dump(mode="json")
    quote.valid_until = body.valid_until
    quote.notes = body.notes
    quote.lines.clear()
    db.flush()
    total = Decimal(0)
    categories = {
        s.id: s.category for s in db.scalars(select(Service).where(Service.id.in_(service_ids)))
    }
    for position, line in enumerate(body.lines, start=1):
        amount = _amount(line.quantity, line.unit_price)
        total += amount
        quote.lines.append(
            QuoteLine(
                service_id=line.service_id,
                lot=(line.category or "").strip()
                or (
                    categories.get(line.service_id, "Autres prestations")
                    if line.service_id
                    else "Autres prestations"
                ),
                position=position,
                designation=line.designation,
                unit=line.unit,
                quantity=line.quantity,
                unit_price=line.unit_price,
                amount=amount,
            )
        )
    if total >= Decimal("1e13"):
        raise bad_request("total_too_large", "Le montant total est trop élevé.", "lines")
    amounts = finance.calculate(
        total,
        quote.tax_rate,
        quote.discount_kind,
        quote.discount_value,
        quote.deposit_kind,
        quote.deposit_value,
    )
    quote.financials = {k: str(v) for k, v in amounts.items()}
    quote.total = amounts["total_ttc"]
    db.commit()
    db.refresh(quote)
    return to_out(db, auth, quote, req)


def delete(db: Session, auth: AuthContext, quote_id: uuid.UUID) -> None:
    quote, req = _get(db, auth, quote_id, lock=True)
    demands.require_assigned_engineer(auth, req, "quotes.manage_assigned")
    if quote.status != "brouillon":
        raise conflict("not_deletable", "Seul un brouillon peut être supprimé.")
    db.delete(quote)
    db.commit()


def send(
    db: Session, auth: AuthContext, quote_id: uuid.UUID, client: ClientInfo, notifier: Notifier
) -> QuoteOut:
    quote, req = _get(db, auth, quote_id, lock=True)
    demands.require_assigned_engineer(auth, req, "quotes.manage_assigned")
    if quote.status != "brouillon" or req.status not in ("faisable", "devis"):
        raise conflict("not_sendable", "Ce devis ne peut pas être transmis.")
    if not quote.lines:
        raise bad_request("empty_quote", "Ajoutez au moins une prestation.", "lines")
    if quote.valid_until is None or quote.valid_until < clock.today():
        raise bad_request("invalid_date", "Indiquez une date de validité à venir.", "valid_until")
    if quote.tax_rate is None:
        raise bad_request(
            "tax_rate_required", "Renseignez le taux de TVA, y compris 0 si applicable.", "tax_rate"
        )
    if quote.details is None:
        quote.details = _details(req)
    # Les coordonnées et les montants du document ne sont plus relus depuis les profils ensuite.
    now = clock.utcnow()
    for older in db.scalars(
        select(Quote).where(
            Quote.request_id == req.id, Quote.status.in_(("revision_demandee", "envoye"))
        )
    ):
        older.status = "remplace"
    quote.status = "envoye"
    quote.sent_at = now
    demands.set_status(db, req, auth.user, "devis", f"Devis version {quote.version} transmis")
    audit.record(
        db,
        "quote.sent",
        actor_id=auth.user.id,
        client=client,
        target_type="quote",
        target_id=quote.id,
        details={"version": quote.version, "total": str(quote.total)},
    )
    business.notify(
        db,
        notifier,
        req.client,
        "quote_updates",
        "Nouveau devis disponible",
        f"Le devis (version {quote.version}) de votre demande {req.reference} est disponible. "
        "Vous pouvez l'accepter, le refuser ou demander une révision.",
        _PATH.format(id=quote.id),
    )
    db.commit()
    return to_out(db, auth, quote, req)


# --- Client (RG09, RG10) ----------------------------------------------------------------


def respond(
    db: Session,
    auth: AuthContext,
    quote_id: uuid.UUID,
    body: QuoteResponseIn,
    client: ClientInfo,
    notifier: Notifier,
) -> QuoteOut:
    from app.projects import service as projects

    quote, req = _get(db, auth, quote_id, lock=True)
    if req.client_id != auth.user.id or not auth.can("quotes.respond"):
        raise forbidden("not_owner", "Seul le client peut répondre à ce devis.")
    if quote.status != "envoye" or req.status != "devis":
        raise conflict("already_answered", "Ce devis n'attend plus de réponse.")
    if quote.is_expired:
        raise conflict(
            "quote_expired", "Ce devis a expiré : demandez une nouvelle version à l'ingénieur."
        )
    quote.responded_at = clock.utcnow()
    quote.client_comment = body.comment
    if body.decision == "accepter":
        quote.status = "accepte"
        demands.set_status(db, req, auth.user, "acceptee", f"Devis version {quote.version} accepté")
        try:
            db.flush()  # l'index unique partiel garantit RG07 même en cas de requêtes concurrentes
        except IntegrityError:
            db.rollback()
            raise conflict(
                "already_accepted", "Un devis a déjà été accepté pour cette demande."
            ) from None
        project = projects.create_from_quote(db, req, quote)
        subject, sentence = (
            "Devis accepté",
            f"Le client a accepté le devis version {quote.version} de la demande {req.reference}. "
            f"Le projet {project.reference} est créé : vous pouvez le planifier.",
        )
    elif body.decision == "refuser":
        quote.status = "refuse"
        demands.set_status(db, req, auth.user, "devis", f"Devis version {quote.version} refusé")
        subject, sentence = (
            "Devis refusé",
            f"Le client a refusé le devis version {quote.version} de la demande {req.reference}.",
        )
    else:
        quote.status = "revision_demandee"
        demands.set_status(
            db, req, auth.user, "devis", f"Révision du devis version {quote.version} demandée"
        )
        subject, sentence = (
            "Révision de devis demandée",
            f"Le client demande une révision du devis version {quote.version} de la demande "
            f"{req.reference} : « {body.comment} »",
        )
    audit.record(
        db,
        f"quote.{body.decision}",
        actor_id=auth.user.id,
        client=client,
        target_type="quote",
        target_id=quote.id,
        details={"version": quote.version},
    )
    business.notify(
        db, notifier, req.engineer, "quote_updates", subject, sentence, _PATH.format(id=quote.id)
    )
    db.commit()
    return to_out(db, auth, quote, req)


def _details(req: ConstructionRequest) -> dict[str, Any]:
    from app.estimation.schemas import CharacteristicsOut

    if req.engineer is None:
        raise RuntimeError("Devis sans ingénieur affecté.")
    profile = req.client.client_profile
    return QuoteDetailsIn(
        client_name=req.client.full_name,
        client_email=req.client.email,
        client_phone=req.client.phone or "",
        client_address=profile.address or "" if profile else "",
        engineer_name=req.engineer.full_name,
        engineer_email=req.engineer.email,
        engineer_phone=req.engineer.phone or "",
        site_address=req.address,
        site_city=req.city,
        site_region=req.region or "",
        description=req.description,
        characteristics=CharacteristicsOut.model_validate(req),
    ).model_dump(mode="json")


def quote_settings(db: Session, auth: AuthContext) -> QuoteSettingsOut:
    if auth.user.role.kind != "ADMIN":
        raise forbidden("admin_required", "Réglage réservé à l'administration.")
    row = db.get(QuoteSettings, 1)
    return QuoteSettingsOut(default_tax_rate=row.default_tax_rate if row else None)


def update_quote_settings(
    db: Session, auth: AuthContext, body: QuoteSettingsIn, client: ClientInfo
) -> QuoteSettingsOut:
    from sqlalchemy.dialects.postgresql import insert

    if auth.user.role.kind != "ADMIN":
        raise forbidden("admin_required", "Réglage réservé à l'administration.")
    db.execute(
        insert(QuoteSettings)
        .values(id=1, default_tax_rate=body.default_tax_rate)
        .on_conflict_do_update(
            index_elements=["id"], set_={"default_tax_rate": body.default_tax_rate}
        )
    )
    audit.record(
        db,
        "quote.settings_updated",
        actor_id=auth.user.id,
        client=client,
        details={
            "default_tax_rate": str(body.default_tax_rate)
            if body.default_tax_rate is not None
            else None
        },
    )
    db.commit()
    return QuoteSettingsOut(default_tax_rate=body.default_tax_rate)

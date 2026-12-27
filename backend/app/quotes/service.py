"""Catalogue des prestations et cycle de vie des devis (RG07–RG10)."""

from __future__ import annotations

import uuid
from datetime import date, timedelta
from decimal import Decimal
from typing import TYPE_CHECKING, Any

from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.audit import service as audit
from app.auth.deps import AuthContext
from app.construction import service as demands
from app.construction.models import ConstructionRequest, TechnicalStudy
from app.core import clock
from app.core.errors import bad_request, conflict, forbidden, not_found
from app.core.request_meta import ClientInfo
from app.notifications import business
from app.notifications.service import Notifier
from app.quotes import finance
from app.quotes.models import (
    Quote,
    QuoteAmendment,
    QuoteLine,
    QuotePrediction,
    QuoteSettings,
    Service,
)
from app.quotes.schemas import (
    AmendmentDecisionIn,
    AmendmentIn,
    AmendmentOut,
    PredictionIn,
    PredictionOut,
    QuoteCreateIn,
    QuoteDetailsIn,
    QuoteLineOut,
    QuoteOut,
    QuoteResponseIn,
    QuoteSettingsIn,
    QuoteSettingsOut,
    QuoteTerms,
    QuoteUpdateIn,
    ServiceIn,
    ServiceOut,
)

if TYPE_CHECKING:
    from app.projects.models import Project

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


AMENDABLE = ("planifie", "en_cours", "suspendu")


def _revised(quote: Quote, extra: Decimal = Decimal(0)) -> tuple[Decimal | None, Decimal]:
    if not quote.financials or quote.tax_rate is None:
        return None, quote.total
    base = Decimal(quote.financials["total_ht"])
    revised = base + extra + sum(a.amount_ht for a in quote.amendments if a.status == "accepte")
    ttc = revised + finance.money(revised * quote.tax_rate / 100)
    if revised < 0 or ttc >= Decimal("1e13"):
        raise bad_request("invalid_amendment", "Le montant révisé est hors limites.", "amount_ht")
    return revised, ttc


def to_out(db: Session, auth: AuthContext, quote: Quote, req: ConstructionRequest) -> QuoteOut:
    from app.projects.models import Project

    project = db.execute(
        select(Project.id, Project.status).where(Project.quote_id == quote.id)
    ).first()
    return _out(
        auth, quote, req, project.id if project else None, project.status if project else None
    )


def _out(
    auth: AuthContext,
    quote: Quote,
    req: ConstructionRequest,
    project_id: uuid.UUID | None,
    project_status: str | None,
) -> QuoteOut:
    is_engineer = req.engineer_id == auth.user.id and auth.can("quotes.manage_assigned")
    is_client = req.client_id == auth.user.id and auth.can("quotes.respond")
    details = QuoteDetailsIn.model_validate(quote.details) if quote.details else None
    revised_ht, revised_ttc = _revised(quote)
    pending = any(a.status == "envoye" for a in quote.amendments)
    amendable = quote.status == "accepte" and project_status in AMENDABLE and revised_ht is not None
    lines = [QuoteLineOut.model_validate(line) for line in quote.lines]
    if not is_engineer:
        for line in lines:
            line.prediction_id = None
            line.prediction_code = None
    active = is_engineer and req.status == "devis" and quote.status == "envoye"
    return QuoteOut(
        review_state=quote.review_state,
        lots=quote.lots,
        terms=QuoteTerms.model_validate(quote.terms),
        can_revise=active
        or (is_engineer and req.status == "devis" and quote.status == "revision_demandee"),
        can_withdraw=active and not quote.is_expired,
        can_amend=is_engineer and amendable and not pending,
        can_answer_amendment=is_client and amendable and pending,
        amendments=[AmendmentOut.model_validate(a) for a in quote.amendments],
        revised_total_ht=revised_ht,
        revised_total_ttc=revised_ttc,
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
        lines=lines,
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
        and quote.valid_until is not None
        and not quote.is_expired,
        project_id=project_id,
    )


def _get(
    db: Session, auth: AuthContext, quote_id: uuid.UUID, *, lock: bool = False
) -> tuple[Quote, ConstructionRequest]:
    request_id = db.scalar(select(Quote.request_id).where(Quote.id == quote_id))
    if request_id is None:
        raise not_found("Devis introuvable.")
    # Même ordre de verrouillage pour les révisions, retraits, accords et avenants.
    req = demands.get_visible(db, auth, request_id, lock=lock)
    query = select(Quote).where(Quote.id == quote_id)
    if lock:
        query = query.with_for_update(of=Quote).execution_options(populate_existing=True)
    quote = db.scalar(query)
    if quote is None:
        raise not_found("Devis introuvable.")
    # Un brouillon n'existe pas pour le client.
    if (
        quote.status == "brouillon"
        and req.engineer_id != auth.user.id
        and not auth.can("projects.read_all")
    ):
        raise not_found("Devis introuvable.")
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
        select(Quote, ConstructionRequest, Project.id, Project.status)
        .join(ConstructionRequest, ConstructionRequest.id == Quote.request_id)
        .outerjoin(Project, Project.quote_id == Quote.id)
        .options(selectinload(Quote.lines))
    )
    if conditions != [True]:
        stmt = stmt.where(or_(*conditions))  # type: ignore[arg-type]
    stmt = stmt.order_by(Quote.updated_at.desc()).limit(500)
    out = []
    for quote, req, project_id, project_status in db.execute(stmt).all():
        if (
            quote.status == "brouillon"
            and req.engineer_id != auth.user.id
            and not auth.can("projects.read_all")
        ):
            continue
        out.append(_out(auth, quote, req, project_id, project_status))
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
    # Une révision explicite laisse la version envoyée active jusqu'au nouvel envoi.
    if any(
        q.status == "brouillon" or (q.status == "envoye" and not q.is_expired and not body.revision)
        for q in quotes
    ):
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
        quote.lots = previous.lots
        quote.terms = previous.terms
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
                description=line.description,
                discount_kind=line.discount_kind,
                discount_value=line.discount_value,
                prediction_id=line.prediction_id,
                prediction_code=line.prediction_code,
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
    if quote.status != "brouillon" or req.status not in ("faisable", "devis"):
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
    quote.review_state = "brouillon"
    quote.valid_until = body.valid_until
    quote.notes = body.notes
    if "lots" in body.model_fields_set:
        quote.lots = body.lots
    if "terms" in body.model_fields_set:
        quote.terms = body.terms.model_dump(exclude_defaults=True)
    _check_predictions(db, req, body)
    quote.lines.clear()
    db.flush()
    total = Decimal(0)
    categories = {
        s.id: s.category for s in db.scalars(select(Service).where(Service.id.in_(service_ids)))
    }
    for position, line in enumerate(body.lines, start=1):
        amount = finance.line_total(
            line.quantity, line.unit_price, line.discount_kind, line.discount_value
        )
        total += amount
        quote.lines.append(
            QuoteLine(
                description=line.description,
                discount_kind=line.discount_kind,
                discount_value=line.discount_value,
                prediction_id=line.prediction_id,
                prediction_code=line.prediction_code,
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
    _calculate(quote, total)
    audit.record(
        db,
        "quote.saved",
        actor_id=auth.user.id,
        target_type="quote",
        target_id=quote.id,
        details={"total": str(quote.total), "lines": len(quote.lines)},
    )
    db.commit()
    db.refresh(quote)
    return to_out(db, auth, quote, req)


def _calculate(quote: Quote, total: Decimal) -> None:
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
    if quote.review_state == "verification":
        raise conflict("review_pending", "Terminez la vérification avant la transmission.")
    if not quote.lines:
        raise bad_request("empty_quote", "Ajoutez au moins une prestation.", "lines")
    if quote.valid_until is None or quote.valid_until < clock.today():
        raise bad_request("invalid_date", "Indiquez une date de validité à venir.", "valid_until")
    if quote.tax_rate is None:
        raise bad_request(
            "tax_rate_required", "Renseignez le taux de TVA, y compris 0 si applicable.", "tax_rate"
        )
    _study(db, req)
    for line in quote.lines:
        line.amount = finance.line_total(
            line.quantity, line.unit_price, line.discount_kind, line.discount_value
        )
        line.lot = line.category or "Autres prestations"
    _calculate(quote, sum((line.amount for line in quote.lines), Decimal(0)))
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
    if quote.status == "accepte" and body.decision == "accepter" and req.status == "acceptee":
        return to_out(db, auth, quote, req)
    if quote.status != "envoye" or req.status != "devis":
        raise conflict("already_answered", "Ce devis n'attend plus de réponse.")
    if quote.valid_until is None or quote.is_expired:
        raise conflict(
            "quote_expired", "Ce devis a expiré : demandez une nouvelle version à l'ingénieur."
        )
    quote.responded_at = clock.utcnow()
    quote.client_comment = body.comment
    if body.decision == "accepter":
        if quote.engineer_id != req.engineer_id:
            raise conflict("quote_obsolete", "Le responsable a changé. Demandez un nouveau devis.")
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
    db.refresh(quote)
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
            index_elements=["id"], set_={QuoteSettings.default_tax_rate: body.default_tax_rate}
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


def withdraw(
    db: Session, auth: AuthContext, quote_id: uuid.UUID, client: ClientInfo, notifier: Notifier
) -> QuoteOut:
    quote, req = _get(db, auth, quote_id, lock=True)
    demands.require_assigned_engineer(auth, req, "quotes.manage_assigned")
    if quote.status != "envoye" or req.status != "devis" or quote.is_expired:
        raise conflict("not_withdrawable", "Seule une offre en cours peut être retirée.")
    quote.status = "retire"
    demands.set_status(db, req, auth.user, "devis", f"Devis version {quote.version} retiré")
    audit.record(
        db,
        "quote.withdrawn",
        actor_id=auth.user.id,
        client=client,
        target_type="quote",
        target_id=quote.id,
    )
    business.notify(
        db,
        notifier,
        req.client,
        "quote_updates",
        "Devis retiré",
        f"L'ingénieur a retiré la version {quote.version} du devis de la demande {req.reference}.",
        _PATH.format(id=quote.id),
    )
    db.commit()
    return to_out(db, auth, quote, req)


def _study(db: Session, req: ConstructionRequest) -> TechnicalStudy:
    study = db.scalar(select(TechnicalStudy).where(TechnicalStudy.request_id == req.id))
    if not study or study.status != "validee" or not study.feasible:
        raise conflict("study_required", "Une étude validée et favorable est nécessaire.")
    return study


def _check_predictions(db: Session, req: ConstructionRequest, body: QuoteUpdateIn) -> None:
    ids = {line.prediction_id for line in body.lines if line.prediction_id}
    if not ids:
        return
    study = _study(db, req)
    rows = db.scalars(
        select(QuotePrediction).where(
            QuotePrediction.id.in_(ids), QuotePrediction.study_id == study.id
        )
    )
    known = {
        (row.id, item["code"], item["unit"]) for row in rows for item in row.result["quantities"]
    }
    used = set()
    for line in body.lines:
        if line.prediction_id:
            key = (line.prediction_id, line.prediction_code, line.unit)
            if key not in known:
                raise bad_request(
                    "invalid_prediction", "Vérifiez la prédiction et son unité.", "lines"
                )
            if line.prediction_code in used:
                raise bad_request(
                    "duplicate_prediction", "Cette quantité globale figure déjà au devis.", "lines"
                )
            used.add(line.prediction_code)


def predictions(db: Session, auth: AuthContext, quote_id: uuid.UUID) -> list[PredictionOut]:
    _, req = _get(db, auth, quote_id)
    demands.require_assigned_engineer(auth, req, "quotes.manage_assigned")
    rows = db.scalars(
        select(QuotePrediction)
        .join(TechnicalStudy)
        .where(TechnicalStudy.request_id == req.id)
        .order_by(QuotePrediction.created_at.desc())
    )
    return [PredictionOut.model_validate(p) for p in rows]


def predict(
    db: Session, auth: AuthContext, quote_id: uuid.UUID, body: PredictionIn
) -> PredictionOut:
    from app.estimation import service as estimates
    from app.estimation.schemas import CharacteristicsOut

    quote, req = _get(db, auth, quote_id, lock=True)
    demands.require_assigned_engineer(auth, req, "quotes.manage_assigned")
    if quote.status != "brouillon" or req.status not in ("faisable", "devis"):
        raise conflict("not_editable", "Lancez les prédictions depuis un brouillon actif.")
    study = _study(db, req)
    parameters = body.ai_parameters
    if parameters is None:
        parameters = estimates.simulation_parameters(db, req.simulation_id)
    _, _, estimate = estimates.compute(db, req, parameters)
    snapshot = CharacteristicsOut.model_validate(req).model_dump(mode="json", exclude_none=True)
    row = QuotePrediction(
        study_id=study.id,
        engineer_id=auth.user.id,
        parameters={**(parameters or {}), **snapshot},
        result=estimate.resources["ai_result"],
        created_at=clock.utcnow(),
    )
    db.add(row)
    db.flush()
    db.refresh(row)
    output = PredictionOut.model_validate(row)
    db.commit()
    return output


def _set_contract_end(db: Session, auth: AuthContext, project: Project, end: date) -> None:
    """L'avenant fixe l'échéance ; la fin prévue vient du planning dès qu'une tâche est datée."""
    from app.projects.models import Task
    from app.projects.service import set_planned_end

    if project.contract_end_date != end:
        previous = project.contract_end_date
        before = f"{previous:%d/%m/%Y}" if previous else "non renseignée"
        project.contract_end_date = end
        audit.record(
            db,
            "project.contract_end_changed",
            actor_id=auth.user.id,
            target_type="project",
            target_id=project.id,
            details={"note": f"{before} → {end:%d/%m/%Y}"},
        )
    if not db.scalar(
        select(Task.id).where(Task.project_id == project.id, Task.end_date.is_not(None)).limit(1)
    ):
        set_planned_end(db, auth, project, end)


def amend(
    db: Session,
    auth: AuthContext,
    quote_id: uuid.UUID,
    body: AmendmentIn | AmendmentDecisionIn,
    client: ClientInfo,
    notifier: Notifier,
) -> QuoteOut:
    from app.projects.models import Project

    quote, req = _get(db, auth, quote_id, lock=True)
    if isinstance(body, AmendmentIn):
        demands.require_assigned_engineer(auth, req, "quotes.manage_assigned")
    elif req.client_id != auth.user.id or not auth.can("quotes.respond"):
        raise forbidden("not_owner", "Seul le client peut répondre à cet avenant.")
    project = db.scalar(
        select(Project).where(Project.quote_id == quote.id).with_for_update(of=Project)
    )
    if (
        quote.status != "accepte"
        or project is None
        or project.status not in AMENDABLE
        or project.engineer_id != req.engineer_id
        or project.client_id != req.client_id
        or not quote.financials
        or quote.tax_rate is None
    ):
        raise conflict("not_amendable", "Ce contrat ne peut pas recevoir d'avenant.")
    pending = next((a for a in quote.amendments if a.status == "envoye"), None)
    if isinstance(body, AmendmentIn):
        if pending:
            raise conflict("amendment_pending", "Un avenant attend déjà la décision du client.")
        _revised(quote, body.amount_ht)
        if body.proposed_end and body.proposed_end < max(
            clock.today(), project.start_date or clock.today()
        ):
            raise bad_request("invalid_date", "Vérifiez la nouvelle échéance.", "proposed_end")
        amendment = QuoteAmendment(
            **body.model_dump(),
            engineer_id=auth.user.id,
            status="envoye",
            created_at=clock.utcnow(),
        )
        quote.amendments.append(amendment)
        message = "Avenant à examiner"
    else:
        if not pending or pending.id != body.amendment_id:
            raise conflict("amendment_obsolete", "Cet avenant n'attend plus de décision.")
        amendment = pending
        amendment.responded_at = clock.utcnow()
        if body.decision == "accepter":
            if (
                amendment.proposed_end
                and project.start_date
                and amendment.proposed_end < project.start_date
            ):
                raise conflict("invalid_date", "L'échéance précède désormais le début des travaux.")
            amendment.status = "accepte"
            project.budget = _revised(quote)[1]
            if amendment.proposed_end:
                _set_contract_end(db, auth, project, amendment.proposed_end)
            message = "Avenant accepté"
        else:
            amendment.status = "refuse"
            message = "Avenant refusé"
    db.flush()
    audit.record(
        db,
        "quote.amendment",
        actor_id=auth.user.id,
        client=client,
        target_type="quote",
        target_id=quote.id,
        details={"amendment": str(amendment.id), "status": amendment.status},
    )
    business.notify(
        db,
        notifier,
        req.client if isinstance(body, AmendmentIn) else req.engineer,
        "quote_updates",
        message,
        f"{message} pour le projet {project.reference}.",
        _PATH.format(id=quote.id),
    )
    db.commit()
    return to_out(db, auth, quote, req)


def review(db: Session, auth: AuthContext, quote_id: uuid.UUID, state: str) -> QuoteOut:
    quote, req = _get(db, auth, quote_id, lock=True)
    demands.require_assigned_engineer(auth, req, "quotes.manage_assigned")
    if quote.status != "brouillon" or req.status not in ("faisable", "devis"):
        raise conflict("not_editable", "Seul un brouillon actif peut être vérifié.")
    transitions = {
        "brouillon": {"verification"},
        "verification": {"brouillon", "pret"},
        "pret": {"brouillon"},
    }
    if state not in transitions[quote.review_state]:
        raise conflict(
            "invalid_review_transition", "Cette transition de vérification est impossible."
        )
    if state == "pret":
        if not quote.lines or quote.tax_rate is None:
            raise bad_request("incomplete_quote", "Ajoutez les prestations et renseignez la TVA.")
        if quote.valid_until is None or quote.valid_until < clock.today():
            raise bad_request("invalid_date", "Indiquez une date de validité à venir.")
    previous = quote.review_state
    quote.review_state = state
    audit.record(
        db,
        "quote.reviewed",
        actor_id=auth.user.id,
        target_type="quote",
        target_id=quote.id,
        details={"from": previous, "to": state},
    )
    db.commit()
    return to_out(db, auth, quote, req)

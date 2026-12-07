"""Cycle de vie des documents juridiques, acceptations et choix de confidentialité.

La version en vigueur est la dernière publiée dont la date d'effet est atteinte. Elle est calculée
à la lecture : une publication programmée s'applique à l'heure dite sans tâche de fond. Le statut
enregistré est remis à jour à la publication suivante ; `status_of` donne toujours le statut réel.
"""

from __future__ import annotations

import hashlib
import uuid
from collections.abc import Iterable
from datetime import datetime
from pathlib import Path

from sqlalchemy import Select, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, defer

from app.audit import service as audit
from app.core import clock
from app.core.errors import bad_request, conflict, not_found, validation_failed
from app.core.request_meta import ClientInfo
from app.core.schemas import PageParams
from app.legal import markdown
from app.legal.models import (
    PURPOSES,
    LegalDocument,
    LegalDocumentVersion,
    UserLegalAcceptance,
    UserPrivacyPreference,
    UserPrivacyPreferenceHistory,
)
from app.legal.schemas import (
    AcceptanceOut,
    AdminAcceptanceOut,
    AdminDocumentOut,
    AdminVersionDetailOut,
    AdminVersionOut,
    DocumentIn,
    DocumentOut,
    LegalStatisticsOut,
    LegalStatusOut,
    PendingOut,
    PreferenceDecisionOut,
    PrivacyPreferenceIn,
    PrivacyPreferenceOut,
    PublishIn,
    VersionIn,
    VersionOut,
    VersionPatchIn,
    VersionSummaryOut,
)
from app.notifications.service import Notifier
from app.users.models import User

TERMS = "terms"
PRIVACY = "privacy"
LANGUAGE = "fr"

DEFAULT_DOCUMENTS = (
    (TERMS, "Conditions générales d'utilisation", "TERMS_OF_SERVICE", True),
    (PRIVACY, "Politique de confidentialité", "PRIVACY_POLICY", False),
    ("notice", "Mentions légales", "LEGAL_NOTICE", False),
    ("licenses", "Licences des logiciels tiers", "THIRD_PARTY_LICENSES", False),
)
CONTENT_DIR = Path(__file__).parent / "content"


def content_hash(content: str) -> str:
    return hashlib.sha256(content.encode()).hexdigest()


def seed_documents(db: Session) -> None:
    """Crée les documents manquants, en brouillon. Rien n'est publié ni réécrit."""
    known = set(db.scalars(select(LegalDocument.code)))
    for code, title, kind, requires in DEFAULT_DOCUMENTS:
        if code in known:
            continue
        document = LegalDocument(code=code, title=title, document_type=kind)
        db.add(document)
        db.flush()
        content = (CONTENT_DIR / f"{code}.md").read_text(encoding="utf-8").strip()
        db.add(
            LegalDocumentVersion(
                document_id=document.id,
                version="1.0",
                content=content,
                content_hash=content_hash(content),
                requires_acceptance=requires,
            )
        )


# --- Version en vigueur -----------------------------------------------------------------------


def _is_current(version: LegalDocumentVersion, now: datetime) -> bool:
    """Candidate à la version en vigueur : publiée, date atteinte, non retirée."""
    return (
        version.status in ("SCHEDULED", "PUBLISHED")
        and version.effective_at is not None
        and version.effective_at <= now
    )


def _current_of(versions: Iterable[LegalDocumentVersion]) -> LegalDocumentVersion | None:
    now = clock.utcnow()
    due = [v for v in versions if _is_current(v, now)]
    return max(due, key=lambda v: v.effective_at or now, default=None)


def status_of(version: LegalDocumentVersion, current: LegalDocumentVersion | None) -> str:
    if version.status in ("DRAFT", "ARCHIVED"):
        return version.status
    if version.effective_at and version.effective_at > clock.utcnow():
        return "SCHEDULED"
    return "PUBLISHED" if current is not None and version.id == current.id else "ARCHIVED"


def _document(db: Session, code: str) -> LegalDocument:
    document = db.scalar(select(LegalDocument).where(LegalDocument.code == code))
    if document is None:
        raise not_found("Document introuvable.")
    return document


def _lock(db: Session, document_id: uuid.UUID, *, shared: bool = False) -> None:
    """Sérialise publications et acceptations d'un même document."""
    db.execute(
        select(LegalDocument.id).where(LegalDocument.id == document_id).with_for_update(read=shared)
    )


def _versions(db: Session, document_id: uuid.UUID | None = None) -> list[LegalDocumentVersion]:
    stmt = (
        select(LegalDocumentVersion)
        .where(LegalDocumentVersion.language == LANGUAGE)
        .options(defer(LegalDocumentVersion.content))
        .order_by(LegalDocumentVersion.created_at.desc())
        .execution_options(populate_existing=True)
    )
    if document_id is not None:
        stmt = stmt.where(LegalDocumentVersion.document_id == document_id)
    return list(db.scalars(stmt))


def current_version(db: Session, code: str) -> LegalDocumentVersion | None:
    document = db.scalar(select(LegalDocument).where(LegalDocument.code == code))
    return _current_of(_versions(db, document.id)) if document else None


# --- Consultation publique --------------------------------------------------------------------


def list_documents(db: Session) -> list[DocumentOut]:
    versions = _versions(db)
    result = []
    for document in db.scalars(select(LegalDocument).order_by(LegalDocument.created_at)):
        current = _current_of(v for v in versions if v.document_id == document.id)
        result.append(
            DocumentOut(
                code=document.code,
                title=document.title,
                document_type=document.document_type,
                current_version=current.version if current else None,
                effective_at=current.effective_at if current else None,
            )
        )
    return result


def _summary(
    version: LegalDocumentVersion, current: LegalDocumentVersion | None
) -> dict[str, object]:
    return {
        "version": version.version,
        "language": version.language,
        "status": status_of(version, current),
        "change_summary": version.change_summary,
        "requires_acceptance": version.requires_acceptance,
        "effective_at": version.effective_at,
        "published_at": version.published_at,
    }


def list_public_versions(db: Session, code: str) -> list[VersionSummaryOut]:
    versions = _versions(db, _document(db, code).id)
    current = _current_of(versions)
    public = [v for v in versions if v.status != "DRAFT" and v.published_at is not None]
    public.sort(key=lambda v: v.effective_at or v.created_at, reverse=True)
    return [VersionSummaryOut.model_validate(_summary(v, current)) for v in public]


def public_version(db: Session, code: str, number: str | None = None) -> LegalDocumentVersion:
    """Version en vigueur, ou version publiée demandée. Un brouillon répond 404."""
    document = _document(db, code)
    versions = _versions(db, document.id)
    if number is None:
        found = _current_of(versions)
        if found is None:
            raise not_found("Ce document n'est pas encore publié.")
        return found
    for version in versions:
        if version.version == number and version.status != "DRAFT" and version.published_at:
            return version
    raise not_found("Version introuvable.")


def version_out(db: Session, version: LegalDocumentVersion) -> VersionOut:
    current = _current_of(_versions(db, version.document_id))
    return VersionOut.model_validate(
        {
            **_summary(version, current),
            "id": version.id,
            "code": version.document.code,
            "title": version.document.title,
            "content": version.content,
            "content_hash": version.content_hash,
            "is_current": current is not None and current.id == version.id,
        }
    )


# --- Acceptations -----------------------------------------------------------------------------


def pending(db: Session, user: User) -> list[PendingOut]:
    """Documents à accepter.

    Une acceptation reste valable tant qu'aucune version plus récente n'en exige une nouvelle.
    Une correction mineure publiée ensuite n'efface pas une exigence restée sans réponse.
    """
    now = clock.utcnow()
    applied = [
        v
        for v in _versions(db)
        if v.status != "DRAFT" and v.published_at and v.effective_at and v.effective_at <= now
    ]
    if not any(v.requires_acceptance for v in applied):
        return []
    accepted: dict[uuid.UUID, datetime] = {}
    for document_id, effective_at in db.execute(
        select(LegalDocumentVersion.document_id, func.max(LegalDocumentVersion.effective_at))
        .join(
            UserLegalAcceptance, UserLegalAcceptance.document_version_id == LegalDocumentVersion.id
        )
        .where(UserLegalAcceptance.user_id == user.id)
        .group_by(LegalDocumentVersion.document_id)
    ).all():
        if effective_at is not None:
            accepted[document_id] = effective_at
    result: list[PendingOut] = []
    for document_id in {v.document_id for v in applied if v.requires_acceptance}:
        own = [v for v in applied if v.document_id == document_id]
        current = _current_of(own)
        required = max(v.effective_at for v in own if v.requires_acceptance and v.effective_at)
        last = accepted.get(document_id)
        if current is None or current.effective_at is None or (last and last >= required):
            continue
        result.append(
            PendingOut(
                version_id=current.id,
                code=current.document.code,
                title=current.document.title,
                version=current.version,
                effective_at=current.effective_at,
                change_summary=current.change_summary,
                first_acceptance=last is None,
            )
        )
    return sorted(result, key=lambda p: p.code)


def legal_status(db: Session, user: User) -> LegalStatusOut:
    waiting = pending(db, user)
    return LegalStatusOut(up_to_date=not waiting, pending=waiting)


def _record(db: Session, user: User, version: LegalDocumentVersion, source: str) -> bool:
    """Enregistre l'acceptation ; renvoie faux si elle existait déjà (RG15)."""
    now = clock.utcnow()
    created = db.scalar(
        insert(UserLegalAcceptance)
        .values(
            id=uuid.uuid4(),
            user_id=user.id,
            document_version_id=version.id,
            accepted_at=now,
            acceptance_source=source,
            content_hash=version.content_hash,
        )
        .on_conflict_do_nothing(constraint="uq_user_legal_acceptances_once")
        .returning(UserLegalAcceptance.id)
    )
    if created and version.document.code == TERMS:
        user.terms_accepted_at = now
    return created is not None


def accept(
    db: Session, user: User, version_id: uuid.UUID, source: str, client: ClientInfo
) -> AcceptanceOut:
    version = db.get(LegalDocumentVersion, version_id)
    if version is None or version.status == "DRAFT" or version.published_at is None:
        raise not_found("Version introuvable.")  # RG14 : un brouillon n'est pas révélé
    _lock(db, version.document_id, shared=True)
    current = _current_of(_versions(db, version.document_id))
    if current is None or current.id != version.id:
        raise conflict(
            "version_not_current", "Cette version n'est pas en vigueur. Relisez le document actuel."
        )
    if _record(db, user, version, source):
        audit.record(
            db,
            "legal.accepted",
            actor_id=user.id,
            target_type="legal_version",
            target_id=version.id,
            client=client,
            details={"document": version.document.code, "version": version.version},
        )
    db.commit()
    row = db.scalar(
        select(UserLegalAcceptance).where(
            UserLegalAcceptance.user_id == user.id,
            UserLegalAcceptance.document_version_id == version.id,
        )
    )
    assert row is not None  # noqa: S101 - créée ci-dessus ou déjà présente
    return _acceptance_out(row)


def _acceptance_out(row: UserLegalAcceptance) -> AcceptanceOut:
    return AcceptanceOut(
        id=row.id,
        code=row.version.document.code,
        title=row.version.document.title,
        version=row.version.version,
        accepted_at=row.accepted_at,
        acceptance_source=row.acceptance_source,
        content_hash=row.content_hash,
    )


def list_acceptances(db: Session, user: User) -> list[AcceptanceOut]:
    rows = db.scalars(
        select(UserLegalAcceptance)
        .where(UserLegalAcceptance.user_id == user.id)
        .order_by(UserLegalAcceptance.accepted_at.desc())
    )
    return [_acceptance_out(r) for r in rows]


def terms_for_registration(
    db: Session, accepted: bool, version_id: uuid.UUID | None
) -> LegalDocumentVersion | None:
    """Contrôle l'acceptation à la création d'un compte (RG02).

    Tant qu'aucune version n'est publiée, il n'y a rien à accepter : le compte est créé sans
    acceptation, et l'accord sera demandé dès la publication.
    """
    current = current_version(db, TERMS)
    if current is None:
        return None
    if not accepted or version_id is None:
        raise validation_failed("accept_terms", "Vous devez accepter les conditions d'utilisation.")
    if version_id != current.id:
        raise conflict(
            "terms_outdated",
            "Les conditions d'utilisation viennent de changer. Relisez-les avant de continuer.",
        )
    return current


def record_registration(db: Session, user: User, version: LegalDocumentVersion | None) -> None:
    if version is not None:
        _record(db, user, version, "REGISTRATION")


# --- Choix de confidentialité -----------------------------------------------------------------


def preferences(db: Session, user: User) -> list[PrivacyPreferenceOut]:
    chosen = {
        p.purpose: p
        for p in db.scalars(
            select(UserPrivacyPreference).where(UserPrivacyPreference.user_id == user.id)
        )
    }
    history = db.execute(
        select(UserPrivacyPreferenceHistory, LegalDocumentVersion.version)
        .outerjoin(
            LegalDocumentVersion,
            LegalDocumentVersion.id == UserPrivacyPreferenceHistory.notice_version_id,
        )
        .where(UserPrivacyPreferenceHistory.user_id == user.id)
        .order_by(UserPrivacyPreferenceHistory.decided_at.desc())
    ).all()
    can_grant = current_version(db, PRIVACY) is not None
    return [
        PrivacyPreferenceOut(
            purpose=purpose,
            is_granted=purpose in chosen and chosen[purpose].is_granted,
            updated_at=chosen[purpose].updated_at if purpose in chosen else None,
            can_grant=can_grant,
            history=[
                PreferenceDecisionOut(
                    is_granted=h.is_granted, decided_at=h.decided_at, notice_version=number
                )
                for h, number in history
                if h.purpose == purpose
            ],
        )
        for purpose in PURPOSES
    ]


def set_preference(
    db: Session, user: User, body: PrivacyPreferenceIn, client: ClientInfo
) -> list[PrivacyPreferenceOut]:
    notice = current_version(db, PRIVACY)
    if body.is_granted and notice is None:
        raise conflict(
            "notice_unavailable",
            "Cet accord sera possible après la publication de la politique de confidentialité.",
        )
    db.execute(select(User.id).where(User.id == user.id).with_for_update())
    row = db.scalar(
        select(UserPrivacyPreference)
        .where(
            UserPrivacyPreference.user_id == user.id, UserPrivacyPreference.purpose == body.purpose
        )
        .execution_options(populate_existing=True)
    )
    if (row.is_granted if row else False) != body.is_granted:
        now = clock.utcnow()
        if row is None:
            row = UserPrivacyPreference(user_id=user.id, purpose=body.purpose)
            db.add(row)
        row.is_granted = body.is_granted
        row.notice_version_id = notice.id if notice else None
        row.updated_at = now
        db.add(
            UserPrivacyPreferenceHistory(
                user_id=user.id,
                purpose=body.purpose,
                is_granted=body.is_granted,
                notice_version_id=row.notice_version_id,
                decided_at=now,
            )
        )
        audit.record(
            db,
            "privacy.consent_granted" if body.is_granted else "privacy.consent_withdrawn",
            actor_id=user.id,
            target_type="user",
            target_id=user.id,
            client=client,
            details={"purpose": body.purpose},
        )
    db.commit()
    return preferences(db, user)


# --- Administration ---------------------------------------------------------------------------


def _admin_version(
    version: LegalDocumentVersion,
    current: LegalDocumentVersion | None,
    counts: dict[uuid.UUID, int],
    names: dict[uuid.UUID, str],
) -> dict[str, object]:
    return {
        **_summary(version, current),
        "id": version.id,
        "is_current": current is not None and current.id == version.id,
        "content_hash": version.content_hash,
        "created_at": version.created_at,
        "created_by_name": names.get(version.created_by) if version.created_by else None,
        "acceptances": counts.get(version.id, 0),
    }


def _context(
    db: Session, versions: list[LegalDocumentVersion]
) -> tuple[dict[uuid.UUID, int], dict[uuid.UUID, str]]:
    counts = {
        version_id: int(n)
        for version_id, n in db.execute(
            select(UserLegalAcceptance.document_version_id, func.count()).group_by(
                UserLegalAcceptance.document_version_id
            )
        ).all()
    }
    authors = {v.created_by for v in versions if v.created_by}
    names = {
        u.id: f"{u.first_name} {u.last_name}"
        for u in db.scalars(select(User).where(User.id.in_(authors)))
    }
    return counts, names


def admin_documents(db: Session) -> list[AdminDocumentOut]:
    versions = _versions(db)
    counts, names = _context(db, versions)
    result = []
    for document in db.scalars(select(LegalDocument).order_by(LegalDocument.created_at)):
        own = [v for v in versions if v.document_id == document.id]
        current = _current_of(own)
        result.append(
            AdminDocumentOut(
                id=document.id,
                code=document.code,
                title=document.title,
                document_type=document.document_type,
                versions=[
                    AdminVersionOut.model_validate(_admin_version(v, current, counts, names))
                    for v in own
                ],
            )
        )
    return result


def _get_version(db: Session, version_id: uuid.UUID, *, lock: bool = False) -> LegalDocumentVersion:
    version = db.get(LegalDocumentVersion, version_id)
    if version is None:
        raise not_found("Version introuvable.")
    if lock:
        _lock(db, version.document_id)
        db.refresh(version)
    return version


def admin_version(db: Session, version_id: uuid.UUID) -> AdminVersionDetailOut:
    version = _get_version(db, version_id)
    current = _current_of(_versions(db, version.document_id))
    counts, names = _context(db, [version])
    return AdminVersionDetailOut.model_validate(
        {
            **_admin_version(version, current, counts, names),
            "document_id": version.document_id,
            "code": version.document.code,
            "title": version.document.title,
            "content": version.content,
        }
    )


def _audit(
    db: Session, action: str, actor: User, version: LegalDocumentVersion, client: ClientInfo
) -> None:
    audit.record(
        db,
        action,
        actor_id=actor.id,
        target_type="legal_version",
        target_id=version.id,
        client=client,
        details={
            "document": version.document.code,
            "version": version.version,
            "sha256": version.content_hash,
        },
    )


def create_document(
    db: Session, actor: User, body: DocumentIn, client: ClientInfo
) -> AdminDocumentOut:
    document = LegalDocument(**body.model_dump())
    db.add(document)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise conflict("code_taken", "Un document utilise déjà ce code.") from None
    audit.record(
        db,
        "legal.document_created",
        actor_id=actor.id,
        target_type="legal_document",
        target_id=document.id,
        client=client,
        details={"document": document.code},
    )
    db.commit()
    return AdminDocumentOut(
        id=document.id,
        code=document.code,
        title=document.title,
        document_type=document.document_type,
        versions=[],
    )


def _save(db: Session) -> None:
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise conflict("version_exists", "Ce numéro de version existe déjà.") from None


def create_version(
    db: Session, actor: User, document_id: uuid.UUID, body: VersionIn, client: ClientInfo
) -> AdminVersionDetailOut:
    document = db.get(LegalDocument, document_id)
    if document is None:
        raise not_found("Document introuvable.")
    version = LegalDocumentVersion(
        document_id=document.id,
        content_hash=content_hash(body.content),
        created_by=actor.id,
        status="DRAFT",
        language=LANGUAGE,
        **body.model_dump(),
    )
    db.add(version)
    _save(db)
    _audit(db, "legal.version_created", actor, version, client)
    db.commit()
    return admin_version(db, version.id)


def update_version(
    db: Session, actor: User, version_id: uuid.UUID, body: VersionPatchIn, client: ClientInfo
) -> AdminVersionDetailOut:
    version = _get_version(db, version_id, lock=True)
    if version.status != "DRAFT":
        raise conflict(
            "version_immutable",
            "Une version publiée ne se modifie pas : créez une nouvelle version.",
        )
    changes = body.model_dump(exclude_unset=True)
    for field in ("version", "content", "requires_acceptance"):
        if field in changes and changes[field] is None:
            raise validation_failed(field, "Ce champ est obligatoire.")
    for field, value in changes.items():
        setattr(version, field, value)
    version.content_hash = content_hash(version.content)
    _save(db)
    _audit(db, "legal.version_updated", actor, version, client)
    db.commit()
    return admin_version(db, version.id)


def _number(version: str) -> tuple[int, ...]:
    parts = [int(p) for p in version.split(".")]
    return tuple(parts + [0] * (3 - len(parts)))


def _settle(db: Session, document_id: uuid.UUID) -> None:
    """Aligne les statuts enregistrés : une version en vigueur, les précédentes archivées."""
    now = clock.utcnow()
    versions = _versions(db, document_id)
    current = _current_of(versions)
    for version in versions:
        if _is_current(version, now) and version is not current:
            version.status = "ARCHIVED"
    db.flush()  # libère l'index unique avant de désigner la nouvelle version en vigueur
    if current is not None:
        current.status = "PUBLISHED"
        db.flush()


def publish(
    db: Session,
    actor: User,
    version_id: uuid.UUID,
    body: PublishIn,
    client: ClientInfo,
    notifier: Notifier,
) -> AdminVersionDetailOut:
    if not body.legal_review_confirmed:
        raise bad_request(
            "review_required",
            "Confirmez que ce texte a été validé juridiquement.",
            "legal_review_confirmed",
        )
    version = _get_version(db, version_id, lock=True)
    if version.status != "DRAFT":
        raise conflict("already_published", "Cette version n'est plus un brouillon.")
    if version.content_hash != body.content_hash:
        raise conflict(
            "content_changed", "Le texte a été modifié depuis votre relecture. Relisez-le."
        )
    if markdown.PLACEHOLDER in version.content:
        raise conflict(
            "document_incomplete",
            f"Le texte contient encore des passages « {markdown.PLACEHOLDER} ».",
        )
    now = clock.utcnow()
    others = _versions(db, version.document_id)
    current = _current_of(others)
    if current is not None and _number(version.version) <= _number(current.version):
        raise conflict(
            "version_too_low",
            f"Le numéro doit être supérieur à celui de la version en vigueur ({current.version}).",
        )
    # Pas d'effet rétroactif : une date absente ou passée devient la date de publication.
    version.effective_at = max(version.effective_at or now, now)
    if any(
        v.status == "SCHEDULED" and v.effective_at == version.effective_at
        for v in others
        if v.id != version.id
    ):
        raise conflict("date_taken", "Une autre version est déjà programmée à cette date.")
    version.published_at = now
    version.status = "SCHEDULED"
    _audit(db, "legal.version_published", actor, version, client)
    db.flush()
    _settle(db, version.document_id)
    db.commit()
    if version.requires_acceptance:
        for email, first_name in db.execute(
            select(User.email, User.first_name).where(User.status == "active")
        ).all():
            notifier.legal_update(
                email,
                first_name,
                version.document.title,
                version.version,
                version.effective_at,
                version.change_summary,
                f"/legal/{version.document.code}/versions/{version.version}",
            )
    return admin_version(db, version.id)


def archive(
    db: Session, actor: User, version_id: uuid.UUID, client: ClientInfo
) -> AdminVersionDetailOut:
    """Abandonne un brouillon ou annule une publication programmée."""
    version = _get_version(db, version_id, lock=True)
    current = _current_of(_versions(db, version.document_id))
    status = status_of(version, current)
    if status == "PUBLISHED":
        raise conflict(
            "version_in_force",
            "La version en vigueur sera archivée par la publication de la suivante.",
        )
    if status == "ARCHIVED":
        raise conflict("already_archived", "Cette version est déjà archivée.")
    version.status = "ARCHIVED"
    version.published_at = None  # jamais entrée en vigueur : elle ne reste pas publique
    _audit(db, "legal.version_archived", actor, version, client)
    db.commit()
    return admin_version(db, version.id)


def version_acceptances(
    db: Session, version_id: uuid.UUID, page: PageParams
) -> tuple[list[AdminAcceptanceOut], int]:
    _get_version(db, version_id)
    where = UserLegalAcceptance.document_version_id == version_id
    total = db.scalar(select(func.count()).select_from(UserLegalAcceptance).where(where)) or 0
    rows = db.execute(
        select(UserLegalAcceptance, User)
        .join(User, User.id == UserLegalAcceptance.user_id)
        .where(where)
        .order_by(UserLegalAcceptance.accepted_at.desc(), UserLegalAcceptance.id)
        .offset(page.offset)
        .limit(page.page_size)
    ).all()
    return [
        AdminAcceptanceOut(
            user_id=user.id,
            user_name=f"{user.first_name} {user.last_name}",
            email=user.email,
            accepted_at=row.accepted_at,
            acceptance_source=row.acceptance_source,
        )
        for row, user in rows
    ], total


def statistics(db: Session) -> list[LegalStatisticsOut]:
    active = db.scalar(select(func.count()).select_from(User).where(User.status == "active")) or 0
    versions = _versions(db)
    now = clock.utcnow()
    result = []
    for document in db.scalars(select(LegalDocument).order_by(LegalDocument.created_at)):
        own = [
            v
            for v in versions
            if v.document_id == document.id
            and v.status != "DRAFT"
            and v.published_at
            and v.effective_at
            and v.effective_at <= now
        ]
        required = [v.effective_at for v in own if v.requires_acceptance and v.effective_at]
        if not required:
            continue  # rien à accepter : un taux n'aurait pas de sens
        up_to_date = (
            db.scalar(
                select(func.count(func.distinct(UserLegalAcceptance.user_id)))
                .join(User, User.id == UserLegalAcceptance.user_id)
                .join(
                    LegalDocumentVersion,
                    LegalDocumentVersion.id == UserLegalAcceptance.document_version_id,
                )
                .where(
                    User.status == "active",
                    LegalDocumentVersion.document_id == document.id,
                    LegalDocumentVersion.effective_at >= max(required),
                )
            )
            or 0
        )
        current = _current_of(own)
        result.append(
            LegalStatisticsOut(
                code=document.code,
                title=document.title,
                current_version=current.version if current else None,
                active_users=active,
                up_to_date=up_to_date,
                pending=active - up_to_date,
                rate=round(up_to_date / active, 4) if active else 0.0,
            )
        )
    return result


def consenting_projects() -> Select[uuid.UUID]:
    """Projets dont le client accepte l'usage pour l'amélioration des modèles (RG08)."""
    from app.projects.models import Project

    return (
        select(Project.id)
        .join(UserPrivacyPreference, UserPrivacyPreference.user_id == Project.client_id)
        .where(
            UserPrivacyPreference.purpose == "AI_MODEL_IMPROVEMENT",
            UserPrivacyPreference.is_granted.is_(True),
        )
    )

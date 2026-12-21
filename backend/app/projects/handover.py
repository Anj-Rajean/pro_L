"""Réception et remise. Chaque écriture sérialise les décisions sur le projet verrouillé."""

from __future__ import annotations

import base64
import logging
import uuid
from copy import deepcopy
from datetime import UTC, date, datetime, timedelta
from html import escape
from io import BytesIO
from typing import Annotated, Any, Literal

from pydantic import AwareDatetime, BeforeValidator, Field, StringConstraints, model_validator
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import service as audit
from app.auth.deps import AuthContext
from app.construction.models import ConstructionRequest
from app.core import clock
from app.core.errors import bad_request, conflict, forbidden, not_found
from app.core.request_meta import ClientInfo
from app.core.schemas import InputModel
from app.core.validation import clean_text
from app.notifications import business
from app.notifications.service import Notifier
from app.projects import service
from app.projects.models import HandoverEvent, Project
from app.projects.schemas import ProjectDetailOut, ReceptionIn
from app.users.models import User

type Data = dict[str, Any]
type Text = Annotated[
    str,
    StringConstraints(min_length=1, max_length=1000),
    BeforeValidator(lambda v: clean_text(v, max_length=1000, multiline=True) if isinstance(v, str) else v),
]


class Command(InputModel):
    revision: int = Field(ge=0)


class Prepare(Command):
    action: Literal["prepare"]
    controls: Text
    balance_checked: Literal[True]
    document: Text
    annex: str | None = Field(default=None, max_length=4_194_304)


class Reserve(Command):
    action: Literal["reserve"]
    note: Text
    place: Text
    responsible: Text
    due: date


class Check(Command):
    action: Literal["correct", "verify", "reopen"]
    index: int = Field(ge=0)
    note: Text


class Defect(Command):
    action: Literal["defect"]
    note: Text
    place: Text


class Propose(Command):
    action: Literal["propose"]
    at: AwareDatetime
    place: Text
    minutes: int = Field(ge=1, le=1440)
    note: Text | None = None
    private_note: Text | None = None


class Counter(Command):
    action: Literal["counter"]
    at: AwareDatetime
    note: Text | None = None


class Decide(Command):
    action: Literal["confirm", "acknowledge", "resend"]


class Explain(Command):
    action: Literal["missed", "cancel", "dispute", "claim"]
    note: Text


class Delivery(Command):
    action: Literal["deliver", "rectify"]
    at: AwareDatetime
    recipient: Text
    place: Text
    keys: int | None = Field(default=None, ge=1, le=999)
    no_keys_reason: Text | None = None
    visited: Literal[True]
    documents: Literal[True]
    equipment: Text
    note: Text | None = None

    @model_validator(mode="after")
    def check_keys(self) -> Delivery:
        if (self.keys is None) == (self.no_keys_reason is None):
            raise ValueError("Précisez le nombre de clés ou le motif de leur absence.")
        if self.no_keys_reason is not None and not any(c.isalpha() for c in self.no_keys_reason):
            raise ValueError("La justification doit contenir au moins une lettre.")
        return self


type Action = Annotated[
    Prepare | Reserve | Check | Defect | Propose | Counter | Decide | Explain | Delivery,
    Field(discriminator="action"),
]

LABELS = {
    "prepare": "Contrôles et bilan validés, dossier publié",
    "reserve": "Réserve ouverte",
    "correct": "Correction signalée",
    "verify": "Réserve vérifiée",
    "reopen": "Réserve rouverte",
    "defect": "Défaut signalé",
    "dispute": "Dossier contesté",
    "propose": "Rendez-vous proposé",
    "counter": "Autre créneau demandé",
    "confirm": "Rendez-vous confirmé",
    "missed": "Rendez-vous non effectué",
    "cancel": "Rendez-vous annulé",
    "deliver": "Remise enregistrée",
    "rectify": "Remise rectifiée",
    "acknowledge": "Remise confirmée par le client",
    "accept": "Dossier accepté",
    "final": "Projet clôturé, PV disponible",
    "claim": "Réclamation après clôture",
    "failed": "PV à générer",
    "resend": "Notification de clôture renvoyée",
}


def view(db: Session, p: Project, auth: AuthContext) -> Data:
    state = {"revision": 0, "version": 0, "reserves": [], **p.handover}
    state["manage"] = p.engineer_id == auth.user.id and auth.can("projects.manage_assigned")
    state["owner"] = p.client_id == auth.user.id and auth.can("projects.receive")
    state["address"] = db.scalar(
        select(ConstructionRequest.address).where(ConstructionRequest.id == p.request_id)
    )
    events = db.scalars(
        select(HandoverEvent)
        .where(HandoverEvent.project_id == p.id)
        .order_by(HandoverEvent.revision.desc())
    )
    state["history"] = [
        {
            "revision": ev.revision,
            "version": ev.version,
            "label": LABELS[ev.action],
            "at": ev.created_at,
            "actor": "Client" if ev.actor_id == p.client_id else "Ingénieur",
            "details": {
                k: v for k, v in ev.details.items() if k != "private_note" or state["manage"]
            },
        }
        for ev in events
    ]
    return state


TRACKED_CHANGES = (
    "version",
    "controls",
    "document",
    "has_annex",
    "prepared_at",
    "acknowledged_at",
    "accepted_at",
    "dispute",
    "delta_days",
    "appointment",
    "delivery",
    "reserves",
)


def _flatten(value: Any, prefix: str = "") -> dict[str, Any]:
    if isinstance(value, dict):
        flat: dict[str, Any] = {}
        for key, item in value.items():
            if key == "private_note":
                continue
            flat.update(_flatten(item, f"{prefix}.{key}" if prefix else key))
        return flat
    if isinstance(value, list):
        flat = {}
        for index, item in enumerate(value):
            flat.update(_flatten(item, f"{prefix}[{index}]"))
        return flat
    return {prefix: value}


def _changes(before: Data, after: Data) -> list[Data]:
    def flat(state: Data) -> dict[str, Any]:
        collected: dict[str, Any] = {}
        for key in TRACKED_CHANGES:
            if key in state:
                collected.update(_flatten(state[key], key))
        return collected

    old, new = flat(before), flat(after)
    return [
        {"field": key, "before": old.get(key), "after": new.get(key)}
        for key in sorted(old.keys() | new.keys())
        if old.get(key) != new.get(key)
    ]


def record(
    db: Session,
    p: Project,
    auth: AuthContext,
    state: Data,
    action: str,
    details: Data,
    pdf: bytes | None = None,
    annex: bytes | None = None,
) -> None:
    changes = _changes(p.handover or {}, state)
    if changes:
        details = {**details, "changes": changes}
    state["revision"] = state.get("revision", 0) + 1
    p.handover = deepcopy(state)
    db.add(
        HandoverEvent(
            project_id=p.id,
            revision=state["revision"],
            version=state.get("version", 0),
            action=action,
            actor_id=auth.user.id,
            details=details,
            created_at=clock.utcnow(),
            pdf=pdf,
            annex=annex,
        )
    )


def local(value: str) -> datetime:
    return datetime.fromisoformat(value).astimezone(clock.MADAGASCAR)


def display(value: str) -> str:
    return local(value).strftime("%d/%m/%Y à %H h %M")


def render_pdf(p: Project, state: Data, *, final: bool) -> bytes:
    output = BytesIO()
    styles = getSampleStyleSheet()
    title = "Procès-verbal de réception" if final else "Projet de procès-verbal · Brouillon"
    lines = [
        f"{p.reference} · {p.name} · Version {state['version']}",
        f"Client — {p.client.full_name}",
        f"Ingénieur — {p.engineer.full_name}",
        f"Fin des travaux — {p.actual_end_date}",
        f"Contrôles — {state['controls']}",
        f"Bilan vérifié le {display(state['prepared_at'])}",
        f"Pièces — {state['document']}",
        f"Réserves vérifiées — {len(state['reserves'])}",
    ]
    for r in state["reserves"]:
        lines.append(f"{r['place']} — {r['note']} · {r['correction']} · {r['verification']}")
    lines.append("Remise du projet")
    slot = state.get("appointment") or {}
    if slot:
        code = str(slot.get("status", ""))
        status = {
            "proposed": "Proposé",
            "confirmed": "Confirmé",
            "counter": "Autre date proposée",
            "missed": "Non effectué",
            "cancelled": "Annulé",
            "delivered": "Remise effectuée",
        }.get(code, code)
        lines.append(
            f"Date prévue de remise — {display(slot['at'])}, {slot['place']}, "
            f"{slot['minutes']} minutes · {status}"
        )
    else:
        lines.append("Date prévue de remise — non planifiée")
    d = state.get("delivery")
    if d:
        lines.extend(
            [
                f"Date effective de remise — {display(d['at'])}, {d['place']} · {d['recipient']}",
                f"Clés — {d.get('keys') or d.get('no_keys_reason')}",
                f"Visite effectuée et documents remis · Équipements — {d['equipment']}",
            ]
        )
        if d.get("note"):
            lines.append(d["note"])
    else:
        lines.append("Date effective de remise — non renseignée")
    if state.get("acknowledged_at"):
        lines.append(f"Remise confirmée par le client le {display(state['acknowledged_at'])}")
    else:
        lines.append("Confirmation de remise — non renseignée")
    if state.get("accepted_at"):
        lines.append(f"Accord sur la version {state['version']} le {display(state['accepted_at'])}")
    else:
        lines.append("Acceptation finale du client — non renseignée")
    if final and p.reception_note:
        lines.append(p.reception_note)
    lines.append("Heures locales de Madagascar (UTC+3)")
    SimpleDocTemplate(output, title=title).build(
        [
            Paragraph(title, styles["Title"]),
            *[Paragraph(escape(line), styles["BodyText"]) for line in lines],
        ]
    )
    return output.getvalue()


def get_file(
    db: Session, auth: AuthContext, project_id: uuid.UUID, kind: str, version: int | None
) -> bytes:
    p = service.get_visible(db, auth, project_id)
    number = version or p.handover.get("version", 0)
    final = kind == "pv" and p.status == "cloture"
    data = db.scalar(
        select(HandoverEvent.annex if kind == "annex" else HandoverEvent.pdf).where(
            HandoverEvent.project_id == p.id,
            HandoverEvent.version == number,
            HandoverEvent.action == ("final" if final else "prepare"),
        )
    )
    if not data:
        raise not_found("Pièce de réception introuvable.")
    return data


def ensure_ready(db: Session, p: Project, state: Data) -> None:
    if not p.actual_end_date or service.work_blockers(db, p):
        raise conflict("tasks_unfinished", "Vérifiez les travaux restant à valider.")
    if not state.get("prepared_at") or any(r["status"] != "verified" for r in state["reserves"]):
        raise conflict("not_prepared", "Validez les contrôles, les réserves et le bilan.")


def prepare(db: Session, p: Project, state: Data, body: Prepare) -> tuple[bytes, bytes | None]:
    if any(r["status"] != "verified" for r in state["reserves"]):
        raise conflict("open_reserve", "Vérifiez toutes les réserves avant de publier.")
    annex = None
    if body.annex:
        try:
            annex = base64.b64decode(body.annex, validate=True)
        except ValueError as exc:
            raise bad_request("invalid_pdf", "Annexe illisible.") from exc
        if not annex.startswith(b"%PDF-") or b"%%EOF" not in annex[-1024:]:
            raise bad_request("invalid_pdf", "Annexe PDF attendue.")
    state.update(
        version=state.get("version", 0) + 1,
        controls=body.controls,
        document=body.document,
        has_annex=bool(annex),
        prepared_at=clock.utcnow().isoformat(),
        accepted_at=None,
        dispute=None,
    )
    ensure_ready(db, p, state)
    return render_pdf(p, state, final=False), annex


def reservation(state: Data, body: Reserve | Defect | Check, p: Project) -> None:
    items = state["reserves"]
    if isinstance(body, Reserve | Defect):
        if isinstance(body, Defect) and not state.get("delivery"):
            raise conflict("handover_required", "La remise doit avoir eu lieu.")
        items.append(
            {
                "place": body.place,
                "note": body.note,
                "status": "open",
                "responsible": body.responsible
                if isinstance(body, Reserve)
                else p.engineer.full_name,
                "due": body.due.isoformat() if isinstance(body, Reserve) else None,
            }
        )
    else:
        if body.index >= len(items):
            raise not_found("Réserve introuvable.")
        item = items[body.index]
        expected = {
            "correct": ["open"],
            "verify": ["corrected"],
            "reopen": ["corrected", "verified"],
        }
        if item["status"] not in expected[body.action]:
            raise conflict(
                "reserve_status", "Cette décision ne convient pas à l’état de la réserve."
            )
        item["status"] = {"correct": "corrected", "verify": "verified", "reopen": "open"}[
            body.action
        ]
        item["correction" if body.action == "correct" else "verification"] = body.note
    state["prepared_at"] = None


def check_slot(db: Session, p: Project, slot: Data) -> None:
    start = local(slot["at"])
    if start <= clock.utcnow():
        raise bad_request("invalid_slot", "Choisissez un créneau futur.")
    end = start + timedelta(minutes=slot["minutes"])
    # Deux projets d’un même ingénieur ne peuvent confirmer le même créneau en parallèle.
    db.scalar(select(User.id).where(User.id == p.engineer_id).with_for_update())
    other_slots = db.scalars(
        select(Project.handover).where(
            Project.engineer_id == p.engineer_id, Project.id != p.id, Project.status == "termine"
        )
    )
    for other in other_slots:
        confirmed = other.get("appointment", {})
        if confirmed.get("status") == "confirmed":
            begins = local(confirmed["at"])
            if begins < end and begins + timedelta(minutes=confirmed["minutes"]) > start:
                raise conflict("slot_conflict", "Un autre rendez-vous de remise est déjà confirmé.")


def appointment(db: Session, p: Project, state: Data, body: Action) -> None:
    if state.get("delivery"):
        raise conflict("already_delivered", "La remise a déjà eu lieu.")
    slot = state.get("appointment", {})
    status = slot.get("status")
    if isinstance(body, Propose):
        if status in ("confirmed", "missed") and not body.note:
            raise bad_request(
                "reason_required", "Justifiez la replanification du rendez-vous."
            )
        slot = {
            "at": body.at.astimezone(UTC).isoformat(),
            "minutes": body.minutes,
            "place": body.place,
            "note": body.note,
            "status": "proposed",
        }
    elif isinstance(body, Counter) and status in ("proposed", "confirmed"):
        slot.update(at=body.at.astimezone(UTC).isoformat(), note=body.note, status="counter")
    elif body.action == "confirm" and status in ("proposed", "counter"):
        slot.update(status="confirmed", confirmed_at=clock.utcnow().isoformat())
    elif body.action == "cancel" and status in ("proposed", "confirmed", "counter"):
        slot["status"] = "cancelled"
        return
    elif body.action == "missed" and status == "confirmed":
        if local(slot["at"]) > clock.utcnow():
            raise conflict("appointment_pending", "Ce rendez-vous n’a pas encore eu lieu.")
        slot["status"] = "missed"
        return
    else:
        raise conflict("appointment_status", "Ce rendez-vous ne peut plus être modifié ainsi.")
    ensure_ready(db, p, state)
    check_slot(db, p, slot)
    state["appointment"] = slot


def deliver(db: Session, p: Project, state: Data, body: Delivery, values: Data) -> None:
    ensure_ready(db, p, state)
    slot = state.get("appointment", {})
    correction = body.action == "rectify"
    if correction != bool(state.get("delivery")) or slot.get("status") != (
        "delivered" if correction else "confirmed"
    ):
        raise conflict("appointment_required", "Un rendez-vous confirmé est nécessaire.")
    at = body.at.astimezone(clock.MADAGASCAR)
    if (
        at > clock.utcnow()
        or not p.actual_end_date
        or at.date() < p.actual_end_date
        or at < local(str(state.setdefault("technical_at", state["prepared_at"])))
    ):
        raise bad_request(
            "invalid_delivery", "La remise doit suivre la validation et ne peut être future."
        )
    if (correction or at.date() != local(slot["at"]).date()) and not body.note:
        raise bad_request("reason_required", "Justifiez la correction ou le changement de date.")
    slot["status"] = "delivered"
    state.update(
        delivery=values,
        acknowledged_at=None,
        delta_days=(at.date() - local(slot["at"]).date()).days,
    )
    if correction:
        state["prepared_at"] = None


def notify(db: Session, p: Project, auth: AuthContext, notifier: Notifier, action: str) -> None:
    recipient = p.engineer if p.client_id == auth.user.id else p.client
    business.notify(
        db,
        notifier,
        recipient,
        "project_updates",
        LABELS[action],
        f"{p.reference} · {LABELS[action]}.",
        f"/projets/{p.id}/reception",
    )


def authorize(auth: AuthContext, p: Project, state: Data, body: Action) -> None:
    action = body.action
    owner = action in ("counter", "acknowledge", "defect", "dispute", "claim") or (
        action == "confirm" and state.get("appointment", {}).get("status") != "counter"
    )
    if owner:
        if p.client_id != auth.user.id or not auth.can("projects.receive"):
            raise forbidden("not_owner", "Décision réservée au client du projet.")
    else:
        service._require(auth, p, "projects.manage_assigned", editable=False)
    if body.revision != state.get("revision", 0):
        raise conflict(
            "handover_stale", "Le dossier a changé. Actualisez la page avant de continuer."
        )
    if action in ("claim", "resend"):
        if p.status != "cloture":
            raise conflict("not_closed", "Utilisez le signalement avant la clôture.")
    elif p.status not in ("termine", "receptionne") or (
        p.status == "receptionne" and not state.get("accepted_at")
    ):
        raise conflict("not_finished", "Terminez les travaux avant la réception.")


def process(
    db: Session, auth: AuthContext, project_id: uuid.UUID, body: Action, notifier: Notifier
) -> ProjectDetailOut:
    p = service.get_visible(db, auth, project_id, lock=True)
    state = deepcopy(p.handover)
    state.setdefault("reserves", [])
    action = body.action
    authorize(auth, p, state, body)
    values = body.model_dump(
        mode="json", exclude={"revision", "action", "annex"}, exclude_none=True
    )
    if "at" in values:
        values["at"] = local(values["at"]).astimezone(UTC).isoformat()
    pdf = annex = None
    if isinstance(body, Prepare):
        pdf, annex = prepare(db, p, state, body)
    elif isinstance(body, Reserve | Defect | Check):
        reservation(state, body, p)
    elif isinstance(body, Delivery):
        deliver(db, p, state, body, values)
    elif action in ("acknowledge", "dispute"):
        if not state.get("delivery"):
            raise conflict("handover_required", "La remise effective est requise.")
        if action == "acknowledge":
            if state.get("acknowledged_at"):
                raise conflict("already_confirmed", "Remise déjà confirmée.")
            state["acknowledged_at"] = clock.utcnow().isoformat()
        else:
            state.update(dispute=values["note"], prepared_at=None)
    elif action not in ("claim", "resend"):
        appointment(db, p, state, body)
    if p.status == "receptionne":
        p.status = "termine"
        p.reception_validated_at = None
        p.reception_note = None
        state.update(accepted_at=None, pdf_error=False)
    record(db, p, auth, state, action, values, pdf, annex)
    notify(db, p, auth, notifier, action)
    db.commit()
    return service.detail(db, auth, p.id)


def finalize(
    db: Session, p: Project, auth: AuthContext, client: ClientInfo, notifier: Notifier
) -> ProjectDetailOut:
    state = deepcopy(p.handover)
    if p.status == "cloture":
        return service.detail(db, auth, p.id)
    if not state.get("accepted_at") or not p.reception_validated_at or p.status != "receptionne":
        raise conflict(
            "reception_required", "L’accord du client sur la version en cours est requis."
        )
    ensure_ready(db, p, state)
    if not state.get("acknowledged_at") or state.get("dispute"):
        raise conflict("handover_required", "Confirmation de remise requise.")
    try:
        pdf = render_pdf(p, state, final=True)
    except Exception:
        logging.getLogger(__name__).exception("Échec du PV de %s", p.reference)
        state["pdf_error"] = True
        record(db, p, auth, state, "failed", {})
        notify(db, p, auth, notifier, "failed")
    else:
        state["pdf_error"] = False
        p.status = "cloture"
        p.closed_at = clock.utcnow()
        record(db, p, auth, state, "final", {}, pdf)
        audit.record(
            db,
            "project.closed",
            actor_id=auth.user.id,
            client=client,
            target_type="project",
            target_id=p.id,
        )
        notify(db, p, auth, notifier, "final")
    db.commit()
    return service.detail(db, auth, p.id)


def accept(
    db: Session,
    auth: AuthContext,
    project_id: uuid.UUID,
    body: ReceptionIn,
    client: ClientInfo,
    notifier: Notifier,
) -> ProjectDetailOut:
    p = service.get_visible(db, auth, project_id, lock=True)
    if p.client_id != auth.user.id or not auth.can("projects.receive"):
        raise forbidden("not_owner", "Seul le client peut accepter ce dossier.")
    state = deepcopy(p.handover)
    if (
        not state.get("delivery")
        or not state.get("acknowledged_at")
        or not state.get("prepared_at")
    ):
        raise conflict("handover_required", "Confirmez la remise et traitez les signalements.")
    if body.version != state["version"]:
        raise conflict("stale_version", "Consultez la dernière version du dossier.")
    if p.status in ("receptionne", "cloture"):
        return service.detail(db, auth, p.id)
    if p.status != "termine":
        raise conflict("not_finished", "Travaux non terminés.")
    ensure_ready(db, p, state)
    p.status = "receptionne"
    p.reception_validated_at = clock.utcnow()
    p.reception_note = body.note
    state["accepted_at"] = p.reception_validated_at.isoformat()
    record(db, p, auth, state, "accept", {"note": body.note})
    audit.record(
        db,
        "project.received",
        actor_id=auth.user.id,
        client=client,
        target_type="project",
        target_id=p.id,
    )
    return finalize(db, p, auth, client, notifier)

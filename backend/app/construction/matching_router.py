"""API de mise en relation ; projections sans coordonnées privées."""

import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Response

from app.auth.deps import Auth, AuthContext, DbSession, NotifierDep, require_permission
from app.construction import assignment_scenarios, matching
from app.construction.matching_schemas import (
    ApplicationIn,
    ApplicationOut,
    AssignmentOut,
    DecisionIn,
    EngineerReviewOut,
    EngineerVerificationEventOut,
    InviteIn,
    MatchingMessageOut,
    MatchingSettingsIn,
    ModeIn,
    OpportunityOut,
    ProfessionalIn,
    PublicEngineerOut,
    ReportOut,
    VerificationIn,
)
from app.optimization import assignment as opt

router = APIRouter(tags=["Mise en relation"])
Admin = Annotated[AuthContext, Depends(require_permission("demands.assign"))]


@router.get("/matching/engineers", response_model=list[PublicEngineerOut])
def directory(
    auth: Auth,
    db: DbSession,
    q: Annotated[str | None, Query(max_length=100)] = None,
    region: Annotated[str | None, Query(max_length=60)] = None,
    page: Annotated[int, Query(ge=1)] = 1,
) -> list[PublicEngineerOut]:
    return matching.search_directory(auth, db, q, region, page)


@router.get("/demands/{request_id}/recommendations", response_model=list[PublicEngineerOut])
def recommendations(request_id: uuid.UUID, auth: Auth, db: DbSession) -> list[PublicEngineerOut]:
    req = matching.owner(db, auth, request_id)
    return matching.directory(db, req)[:5] if req.status == "soumise" else []


@router.post("/demands/{request_id}/change-mode", status_code=204)
def change_mode(request_id: uuid.UUID, body: ModeIn, auth: Auth, db: DbSession) -> Response:
    matching.change_mode(db, auth, request_id, body.mode)
    return Response(status_code=204)


@router.post("/demands/{request_id}/invitations", response_model=AssignmentOut)
def invite(
    request_id: uuid.UUID, body: InviteIn, auth: Auth, db: DbSession, notifier: NotifierDep
) -> AssignmentOut:
    return matching.invite(db, auth, request_id, body.engineer_id, notifier)


@router.get("/demands/{request_id}/invitations", response_model=list[AssignmentOut])
def request_invitations(request_id: uuid.UUID, auth: Auth, db: DbSession) -> list[AssignmentOut]:
    return matching.assignments(db, auth, request_id)


@router.get("/matching/invitations", response_model=list[AssignmentOut])
def invitations(auth: Auth, db: DbSession) -> list[AssignmentOut]:
    return matching.assignments(db, auth)


@router.post("/matching/invitations/{assignment_id}/respond", response_model=AssignmentOut)
def respond(
    assignment_id: uuid.UUID, body: DecisionIn, auth: Auth, db: DbSession, notifier: NotifierDep
) -> AssignmentOut:
    return matching.decide(db, auth, assignment_id, body.decision, notifier)


@router.get("/matching/opportunities", response_model=list[OpportunityOut])
def opportunities(
    auth: Auth,
    db: DbSession,
    page: Annotated[int, Query(ge=1)] = 1,
    q: Annotated[str | None, Query(max_length=100)] = None,
    region: Annotated[str | None, Query(max_length=60)] = None,
    view: Literal["all", "compatible", "favorites", "applications"] = "all",
) -> list[OpportunityOut]:
    return matching.opportunities(db, auth, page, q, region, view)


@router.post("/matching/opportunities/{request_id}/apply", status_code=201)
def apply(
    request_id: uuid.UUID, body: ApplicationIn, auth: Auth, db: DbSession, notifier: NotifierDep
) -> dict[str, str]:
    matching.apply(db, auth, request_id, body.message, notifier)
    return {"message": "Votre candidature a été envoyée."}


@router.put("/matching/opportunities/{request_id}/favorite", status_code=204)
def favorite(request_id: uuid.UUID, auth: Auth, db: DbSession) -> Response:
    return matching.favorite(request_id, auth, db)


@router.delete("/matching/opportunities/{request_id}/favorite", status_code=204)
def unfavorite(request_id: uuid.UUID, auth: Auth, db: DbSession) -> Response:
    return matching.unfavorite(request_id, auth, db)


@router.get("/demands/{request_id}/applications", response_model=list[ApplicationOut])
def applications(request_id: uuid.UUID, auth: Auth, db: DbSession) -> list[ApplicationOut]:
    return matching.applications(db, auth, request_id)


@router.post("/matching/applications/{application_id}/{decision}", status_code=204)
def application_decision(
    application_id: uuid.UUID, decision: Literal["reject", "withdraw"], auth: Auth, db: DbSession
) -> Response:
    return matching.application_decision(application_id, decision, auth, db)


@router.put("/matching/profile", status_code=204)
def professional(body: ProfessionalIn, auth: Auth, db: DbSession) -> Response:
    return matching.professional(body, auth, db)


@router.put("/admin/matching/engineers/{engineer_id}/verification", status_code=204)
def verify(engineer_id: uuid.UUID, body: VerificationIn, auth: Admin, db: DbSession) -> Response:
    return matching.verify(engineer_id, body, auth, db)


@router.get("/admin/matching/engineers/reviews", response_model=list[EngineerReviewOut])
def engineer_reviews(auth: Admin, db: DbSession) -> list[EngineerReviewOut]:
    return [EngineerReviewOut.model_validate(item) for item in matching.engineer_reviews(db)]


@router.get(
    "/admin/matching/engineers/{engineer_id}/verification/history",
    response_model=list[EngineerVerificationEventOut],
)
def engineer_verification_history(
    engineer_id: uuid.UUID, auth: Admin, db: DbSession
) -> list[EngineerVerificationEventOut]:
    return [
        EngineerVerificationEventOut.model_validate(item)
        for item in matching.engineer_verification_history(db, engineer_id)
    ]


@router.get("/admin/matching/settings", response_model=MatchingSettingsIn)
def get_settings(auth: Admin, db: DbSession) -> MatchingSettingsIn:
    return MatchingSettingsIn.model_validate(matching.settings(db), from_attributes=True)


@router.put("/admin/matching/settings", response_model=MatchingSettingsIn)
def put_settings(body: MatchingSettingsIn, auth: Admin, db: DbSession) -> MatchingSettingsIn:
    return matching.put_settings(body, auth, db)


@router.post("/demands/{request_id}/moderation/{decision}", status_code=204)
def moderate(
    request_id: uuid.UUID, decision: Literal["publish", "reject"], auth: Admin, db: DbSession
) -> Response:
    return matching.moderate(request_id, decision, auth, db)


@router.get("/admin/matching/statistics")
def statistics(auth: Admin, db: DbSession) -> dict[str, object]:
    return matching.statistics(auth, db)


@router.post("/admin/matching/expire")
def expire_invitations(auth: Admin, db: DbSession, notifier: NotifierDep) -> dict[str, int]:
    return {"expired": matching.sweep_expired(db, notifier)}


@router.get(
    "/matching/discussions/{request_id}/{engineer_id}", response_model=list[MatchingMessageOut]
)
def messages(
    request_id: uuid.UUID, engineer_id: uuid.UUID, auth: Auth, db: DbSession
) -> list[MatchingMessageOut]:
    return matching.messages(db, auth, request_id, engineer_id)


@router.post("/matching/discussions/{request_id}/{engineer_id}", status_code=204)
def send_message(
    request_id: uuid.UUID,
    engineer_id: uuid.UUID,
    body: ApplicationIn,
    auth: Auth,
    db: DbSession,
    notifier: NotifierDep,
) -> Response:
    matching.send_message(db, auth, request_id, engineer_id, body.message, notifier)
    return Response(status_code=204)


@router.post("/matching/opportunities/{request_id}/report", status_code=204)
def report(request_id: uuid.UUID, body: ApplicationIn, auth: Auth, db: DbSession) -> Response:
    matching.report_opportunity(db, auth, request_id, body.message)
    return Response(status_code=204)


@router.get("/admin/matching/reports", response_model=list[ReportOut])
def reports(auth: Admin, db: DbSession) -> list[ReportOut]:
    return matching.reports(db, auth)


@router.get("/admin/matching/scenarios")
def scenario_history(db: DbSession, auth: Admin) -> list[opt.Scenario]:
    return assignment_scenarios.history(db, auth)


@router.post("/admin/matching/scenarios", status_code=201)
def simulate_assignments(body: opt.Batch, db: DbSession, auth: Admin) -> opt.Scenario:
    return assignment_scenarios.simulate(db, auth, body)


@router.post("/admin/matching/scenarios/{scenario_id}/apply")
def apply_assignments(
    scenario_id: uuid.UUID, body: opt.Selection, db: DbSession, auth: Admin
) -> opt.Scenario:
    return assignment_scenarios.apply(db, auth, scenario_id, body)

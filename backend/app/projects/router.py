"""Routes des projets, de la planification et du suivi des travaux."""

from __future__ import annotations

import uuid
from datetime import date, timedelta
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, File, Form, Response, UploadFile, status
from fastapi.responses import FileResponse

from app.auth import rate_limit
from app.auth.deps import Auth, AuthContext, Client, DbSession, NotifierDep, require_permission
from app.core.validation import clean_text
from app.optimization import scheduling as rcpsp
from app.projects import (
    estimates,
    handover,
    report,
    scenarios,
    service,
    stage_forecast,
    timeline,
)
from app.projects.schemas import (
    BlockIn,
    CriticalPathOut,
    DependenciesIn,
    LaborIn,
    MaterialIn,
    PhotoOut,
    PlanningPredictionIn,
    PredictionReviewIn,
    ProgressIn,
    ProgressUpdateOut,
    ProjectCancelIn,
    ProjectDetailOut,
    ProjectEventOut,
    ProjectSummaryOut,
    ProjectUpdateIn,
    ReceptionIn,
    ScheduleIn,
    StageDelayIn,
    StageIn,
    TaskDatesIn,
    TaskDatesOut,
    TaskIn,
    TransitionIn,
)

router = APIRouter(tags=["Projets et suivi des travaux"])

ManageAuth = Annotated[AuthContext, Depends(require_permission("projects.manage_assigned"))]
TaskDatesAuth = Annotated[AuthContext, Depends(require_permission("projects.read_assigned"))]
TaskCreateAuth = Annotated[AuthContext, Depends(require_permission("tasks.create"))]
TaskUpdateAuth = Annotated[AuthContext, Depends(require_permission("tasks.update"))]
PredictAuth = Annotated[AuthContext, Depends(require_permission("predictions.validate"))]
ReceiveAuth = Annotated[AuthContext, Depends(require_permission("projects.receive"))]


@router.get("/projects", response_model=list[ProjectSummaryOut], summary="Projets visibles")
def list_projects(auth: Auth, db: DbSession) -> list[ProjectSummaryOut]:
    return service.list_projects(db, auth)


@router.get("/projects/{project_id}", response_model=ProjectDetailOut, summary="Détail d'un projet")
def detail(project_id: uuid.UUID, auth: Auth, db: DbSession) -> ProjectDetailOut:
    return service.detail(db, auth, project_id)


@router.get(
    "/projects/{project_id}/critical-path",
    response_model=CriticalPathOut,
    summary="Chemin critique (CPM) sur les durées validées",
)
def critical_path(project_id: uuid.UUID, auth: Auth, db: DbSession) -> CriticalPathOut:
    return service.critical_path(db, auth, project_id)


@router.get(
    "/projects/{project_id}/history",
    response_model=list[ProjectEventOut],
    summary="Historique du projet",
    description="Événements communicables au client, du plus récent au plus ancien.",
)
def project_history(project_id: uuid.UUID, auth: Auth, db: DbSession) -> list[ProjectEventOut]:
    return timeline.project_history(db, auth, project_id)


@router.put("/projects/{project_id}", response_model=ProjectDetailOut, summary="Modifier le projet")
def update_project(
    project_id: uuid.UUID,
    body: ProjectUpdateIn,
    auth: ManageAuth,
    db: DbSession,
    client: Client,
    notifier: NotifierDep,
) -> ProjectDetailOut:
    return service.update_project(db, auth, project_id, body, client, notifier)


@router.post(
    "/projects/{project_id}/transition",
    response_model=ProjectDetailOut,
    summary="Démarrer, suspendre, reprendre, terminer ou rouvrir les travaux",
)
def transition(
    project_id: uuid.UUID,
    body: TransitionIn,
    auth: ManageAuth,
    db: DbSession,
    client: Client,
    notifier: NotifierDep,
) -> ProjectDetailOut:
    return service.transition(db, auth, project_id, body, client, notifier)


@router.post(
    "/projects/{project_id}/reception",
    response_model=ProjectDetailOut,
    summary="Valider la réception (client)",
)
def receive(
    project_id: uuid.UUID,
    body: ReceptionIn,
    auth: ReceiveAuth,
    db: DbSession,
    client: Client,
    notifier: NotifierDep,
) -> ProjectDetailOut:
    return handover.accept(db, auth, project_id, body, client, notifier)


@router.post(
    "/projects/{project_id}/close",
    response_model=ProjectDetailOut,
    summary="Clôturer le projet (RG17)",
)
def close(
    project_id: uuid.UUID, auth: ManageAuth, db: DbSession, client: Client, notifier: NotifierDep
) -> ProjectDetailOut:
    project = service.get_visible(db, auth, project_id, lock=True)
    service._require(auth, project, "projects.manage_assigned", editable=False)
    return handover.finalize(db, project, auth, client, notifier)


@router.post("/projects/{project_id}/handover", response_model=ProjectDetailOut)
def handover_action(
    project_id: uuid.UUID, body: handover.Action, auth: Auth, db: DbSession, notifier: NotifierDep
) -> ProjectDetailOut:
    return handover.process(db, auth, project_id, body, notifier)


@router.get("/projects/{project_id}/handover/pdf")
def handover_pdf(
    project_id: uuid.UUID,
    auth: Auth,
    db: DbSession,
    kind: Literal["pv", "draft", "annex"] = "pv",
    version: int | None = None,
) -> Response:
    return Response(
        handover.get_file(db, auth, project_id, kind, version),
        media_type="application/pdf",
        headers={
            "Content-Disposition": 'attachment; filename="reception.pdf"',
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


# --- Étapes et tâches -------------------------------------------------------------------


@router.post(
    "/projects/{project_id}/stages",
    response_model=ProjectDetailOut,
    status_code=status.HTTP_201_CREATED,
    summary="Ajouter une étape",
)
def add_stage(
    project_id: uuid.UUID, body: StageIn, auth: TaskCreateAuth, db: DbSession
) -> ProjectDetailOut:
    return service.add_stage(db, auth, project_id, body)


@router.post(
    "/projects/{project_id}/stages/{stage_id}/delay",
    response_model=ProjectDetailOut,
    summary="Signaler ou résoudre un retard sur les travaux d’une étape",
)
def stage_delay(
    project_id: uuid.UUID,
    stage_id: uuid.UUID,
    body: StageDelayIn,
    auth: TaskUpdateAuth,
    db: DbSession,
) -> ProjectDetailOut:
    return service.stage_delay(db, auth, project_id, stage_id, body)


@router.put(
    "/projects/{project_id}/stages/{stage_id}",
    response_model=ProjectDetailOut,
    summary="Modifier une étape",
)
def update_stage(
    project_id: uuid.UUID, stage_id: uuid.UUID, body: StageIn, auth: TaskCreateAuth, db: DbSession
) -> ProjectDetailOut:
    return service.update_stage(db, auth, project_id, stage_id, body)


@router.delete(
    "/projects/{project_id}/stages/{stage_id}",
    response_model=ProjectDetailOut,
    summary="Supprimer une étape",
)
def delete_stage(
    project_id: uuid.UUID, stage_id: uuid.UUID, auth: TaskCreateAuth, db: DbSession
) -> ProjectDetailOut:
    return service.delete_stage(db, auth, project_id, stage_id)


@router.post(
    "/projects/{project_id}/planning/preview-dates",
    response_model=TaskDatesOut,
    summary="Prévisualiser les dates ouvrées d’une tâche sans modifier le planning",
)
def preview_task_dates(
    project_id: uuid.UUID, body: TaskDatesIn, auth: TaskDatesAuth, db: DbSession
) -> TaskDatesOut:
    return service.preview_task_dates(db, auth, project_id, body)


@router.post(
    "/projects/{project_id}/tasks",
    response_model=ProjectDetailOut,
    status_code=status.HTTP_201_CREATED,
    summary="Ajouter une tâche ou une sous-tâche",
)
def add_task(
    project_id: uuid.UUID, body: TaskIn, auth: TaskCreateAuth, db: DbSession
) -> ProjectDetailOut:
    return service.add_task(db, auth, project_id, body)


@router.put("/tasks/{task_id}", response_model=ProjectDetailOut, summary="Modifier une tâche")
def update_task(
    task_id: uuid.UUID, body: TaskIn, auth: TaskUpdateAuth, db: DbSession
) -> ProjectDetailOut:
    return service.update_task(db, auth, task_id, body)


@router.delete("/tasks/{task_id}", response_model=ProjectDetailOut, summary="Supprimer une tâche")
def delete_task(task_id: uuid.UUID, auth: TaskCreateAuth, db: DbSession) -> ProjectDetailOut:
    return service.delete_task(db, auth, task_id)


@router.put(
    "/tasks/{task_id}/dependencies",
    response_model=ProjectDetailOut,
    summary="Définir les tâches préalables",
    description="Refuse toute dépendance circulaire (RG13).",
)
def set_dependencies(
    task_id: uuid.UUID, body: DependenciesIn, auth: TaskUpdateAuth, db: DbSession
) -> ProjectDetailOut:
    return service.set_dependencies(db, auth, task_id, body)


@router.put(
    "/tasks/{task_id}/schedule",
    response_model=ProjectDetailOut,
    summary="Déplacer ou redimensionner une tâche (jours ouvrés)",
)
def schedule_task(
    task_id: uuid.UUID, body: ScheduleIn, auth: TaskUpdateAuth, db: DbSession
) -> ProjectDetailOut:
    return service.schedule_task(db, auth, task_id, body)


@router.put(
    "/tasks/{task_id}/blocked",
    response_model=ProjectDetailOut,
    summary="Signaler ou lever un blocage (historisé)",
)
def set_blocked(
    task_id: uuid.UUID, body: BlockIn, auth: TaskUpdateAuth, db: DbSession
) -> ProjectDetailOut:
    return service.set_blocked(db, auth, task_id, body)


@router.post(
    "/projects/{project_id}/planning/recalculate",
    response_model=ProjectDetailOut,
    summary="Recalculer les dates des tâches non commencées",
)
def recalculate(
    project_id: uuid.UUID, auth: TaskUpdateAuth, db: DbSession, client: Client
) -> ProjectDetailOut:
    return service.recalculate(db, auth, project_id, client)


@router.post(
    "/tasks/{task_id}/progress",
    response_model=ProjectDetailOut,
    summary="Saisir l'avancement (0 à 100 %, historisé)",
)
def record_progress(
    task_id: uuid.UUID, body: ProgressIn, auth: TaskUpdateAuth, db: DbSession, notifier: NotifierDep
) -> ProjectDetailOut:
    return service.record_progress(db, auth, task_id, body, notifier)


@router.get(
    "/tasks/{task_id}/history",
    response_model=list[ProgressUpdateOut],
    summary="Historique d'avancement",
)
def history(task_id: uuid.UUID, auth: Auth, db: DbSession) -> list[ProgressUpdateOut]:
    return service.history(db, auth, task_id)


# --- Photos -----------------------------------------------------------------------------


@router.post(
    "/tasks/{task_id}/photos",
    response_model=PhotoOut,
    status_code=status.HTTP_201_CREATED,
    summary="Ajouter une photo de chantier",
)
async def add_photo(
    task_id: uuid.UUID,
    auth: TaskUpdateAuth,
    db: DbSession,
    file: Annotated[UploadFile, File()],
    caption: Annotated[str | None, Form(max_length=400)] = None,
) -> PhotoOut:
    rate_limit.hit(db, f"photo:user:{auth.user.id}", limit=60, window=timedelta(hours=1))
    data = await file.read(9 * 1024 * 1024)
    text = (clean_text(caption, max_length=255) or None) if caption else None
    return service.add_photo(db, auth, task_id, data, text)


@router.get(
    "/projects/{project_id}/photos", response_model=list[PhotoOut], summary="Photos du chantier"
)
def list_photos(project_id: uuid.UUID, auth: Auth, db: DbSession) -> list[PhotoOut]:
    return service.list_photos(db, auth, project_id)


@router.get(
    "/projects/{project_id}/photos/{photo_id}/file",
    response_class=FileResponse,
    summary="Fichier d'une photo (accès contrôlé)",
)
def photo_file(
    project_id: uuid.UUID, photo_id: uuid.UUID, auth: Auth, db: DbSession
) -> FileResponse:
    path = service.photo_file(db, auth, project_id, photo_id)
    return FileResponse(
        path, media_type="image/webp", headers={"Cache-Control": "private, max-age=3600"}
    )


@router.delete(
    "/projects/{project_id}/photos/{photo_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Supprimer une photo",
)
def delete_photo(
    project_id: uuid.UUID, photo_id: uuid.UUID, auth: TaskUpdateAuth, db: DbSession
) -> Response:
    service.delete_photo(db, auth, project_id, photo_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Matériaux --------------------------------------------------------------------------


@router.post(
    "/projects/{project_id}/materials",
    response_model=ProjectDetailOut,
    status_code=status.HTTP_201_CREATED,
    summary="Ajouter un matériau",
)
def add_material(
    project_id: uuid.UUID, body: MaterialIn, auth: ManageAuth, db: DbSession
) -> ProjectDetailOut:
    return service.add_material(db, auth, project_id, body)


@router.put(
    "/projects/{project_id}/materials/{material_id}",
    response_model=ProjectDetailOut,
    summary="Modifier un matériau",
)
def update_material(
    project_id: uuid.UUID, material_id: uuid.UUID, body: MaterialIn, auth: ManageAuth, db: DbSession
) -> ProjectDetailOut:
    return service.update_material(db, auth, project_id, material_id, body)


@router.delete(
    "/projects/{project_id}/materials/{material_id}",
    response_model=ProjectDetailOut,
    summary="Supprimer un matériau",
)
def delete_material(
    project_id: uuid.UUID, material_id: uuid.UUID, auth: ManageAuth, db: DbSession
) -> ProjectDetailOut:
    return service.delete_material(db, auth, project_id, material_id)


# --- Prédiction de planning -------------------------------------------------------------


@router.post(
    "/projects/{project_id}/planning/propose",
    response_model=ProjectDetailOut,
    summary="Proposer un planning (module de prédiction)",
)
def propose(
    project_id: uuid.UUID,
    auth: TaskCreateAuth,
    db: DbSession,
    client: Client,
    body: PlanningPredictionIn | None = None,
) -> ProjectDetailOut:
    return service.propose_planning(
        db, auth, project_id, client, body.ai_parameters if body else None
    )


@router.post(
    "/projects/{project_id}/predictions/{prediction_id}/review",
    response_model=ProjectDetailOut,
    summary="Valider ou rejeter une prédiction (RG15)",
)
def review(
    project_id: uuid.UUID,
    prediction_id: uuid.UUID,
    body: PredictionReviewIn,
    auth: PredictAuth,
    db: DbSession,
    client: Client,
) -> ProjectDetailOut:
    return service.review_prediction(db, auth, project_id, prediction_id, body, client)


CancelAuth = Annotated[AuthContext, Depends(require_permission("projects.cancel"))]


@router.post(
    "/projects/{project_id}/cancel",
    response_model=ProjectDetailOut,
    summary="Annuler définitivement un projet avant démarrage (administrateur)",
)
def cancel_project(
    project_id: uuid.UUID,
    body: ProjectCancelIn,
    auth: CancelAuth,
    db: DbSession,
    client: Client,
    notifier: NotifierDep,
) -> ProjectDetailOut:
    return service.cancel_project(db, auth, project_id, body, client, notifier)


# Estimations ML04–ML06 contextualisées ; l’ancienne API sans projet reste compatible.
@router.get("/projects/{project_id}/estimates", response_model=list[estimates.EstimateOut])
def list_estimates(project_id: uuid.UUID, auth: Auth, db: DbSession) -> list[estimates.EstimateOut]:
    return estimates.list_estimates(db, auth, project_id)


@router.get(
    "/projects/{project_id}/stage-forecast",
    response_model=stage_forecast.ProjectForecastOut,
    summary="Durée et matériaux prévus par étape (modèle relationnel, lecture seule)",
)
def project_stage_forecast(
    project_id: uuid.UUID, auth: Auth, db: DbSession
) -> stage_forecast.ProjectForecastOut:
    return stage_forecast.project_forecast(db, auth, project_id)


@router.post(
    "/projects/{project_id}/estimates", response_model=estimates.EstimateOut, status_code=201
)
def create_estimate(
    project_id: uuid.UUID,
    body: estimates.EstimateIn,
    auth: TaskCreateAuth,
    db: DbSession,
    client: Client,
) -> estimates.EstimateOut:
    return estimates.create_estimate(db, auth, project_id, body, client)


@router.post(
    "/projects/{project_id}/estimates/{estimate_id}/apply", response_model=ProjectDetailOut
)
def apply_estimate(
    project_id: uuid.UUID,
    estimate_id: uuid.UUID,
    body: estimates.ApplyEstimateIn,
    auth: PredictAuth,
    db: DbSession,
    client: Client,
) -> ProjectDetailOut:
    return estimates.apply_estimate(db, auth, project_id, estimate_id, body, client)


@router.put("/tasks/{task_id}/labor", summary="Ajouter ou modifier une affectation")
def save_labor(
    task_id: uuid.UUID, body: LaborIn, auth: TaskUpdateAuth, db: DbSession
) -> ProjectDetailOut:
    return service.save_labor(db, auth, task_id, body)


@router.delete("/tasks/{task_id}/labor/{assignment_id}", summary="Retirer une affectation")
def delete_labor(
    task_id: uuid.UUID, assignment_id: uuid.UUID, auth: TaskUpdateAuth, db: DbSession
) -> ProjectDetailOut:
    return service.delete_labor(db, auth, task_id, assignment_id)


@router.get(
    "/projects/{project_id}/observations", summary="Exporter les quantités mesurées et vérifiées"
)
def observations(project_id: uuid.UUID, auth: ManageAuth, db: DbSession) -> list[dict[str, Any]]:
    return service.observations(db, auth, project_id)


@router.get("/projects/{project_id}/planning/scenarios", summary="Historique des optimisations")
def planning_scenarios(
    project_id: uuid.UUID, auth: TaskUpdateAuth, db: DbSession
) -> list[scenarios.ScenarioOut]:
    return scenarios.history(db, auth, project_id)


@router.post(
    "/projects/{project_id}/planning/scenarios",
    status_code=201,
    summary="Simuler un planning sous contraintes",
)
def simulate_planning(
    project_id: uuid.UUID, body: rcpsp.Options, auth: TaskUpdateAuth, db: DbSession
) -> scenarios.ScenarioOut:
    return scenarios.simulate(db, auth, project_id, body)


@router.post(
    "/projects/{project_id}/planning/scenarios/{scenario_id}/apply",
    summary="Valider les dates d’un scénario",
)
def apply_scenario(
    project_id: uuid.UUID,
    scenario_id: uuid.UUID,
    auth: TaskUpdateAuth,
    db: DbSession,
    client: Client,
) -> ProjectDetailOut:
    return scenarios.apply(db, auth, project_id, scenario_id, client)


@router.get("/projects/{project_id}/progress-report", summary="Suivi du chantier à une date donnée")
def progress_report(
    project_id: uuid.UUID, auth: Auth, db: DbSession, day: date | None = None
) -> report.Report:
    return report.build(db, auth, project_id, day)


@router.get(
    "/projects/{project_id}/progress-report/pdf",
    summary="Rapport d’avancement du chantier",
    response_class=Response,
    responses={200: {"content": {"application/pdf": {}}}},
)
def progress_pdf(
    project_id: uuid.UUID, auth: Auth, db: DbSession, day: date | None = None
) -> Response:
    result = report.build(db, auth, project_id, day)
    return Response(
        report.pdf(result),
        media_type="application/pdf",
        headers={
            "Cache-Control": "no-store",
            "Content-Disposition": f'attachment; filename="avancement-{result.summary.day}.pdf"',
        },
    )

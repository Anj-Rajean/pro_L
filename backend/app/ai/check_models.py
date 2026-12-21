"""Contrôle de l'image de production sans connexion à la base de données."""

import os
import secrets

from app.ai import catalog, predictor, v03, v2, v2_catalog
from app.ai.schemas import ProjectAiOut, ProjectV2In, StageAiIn, TaskAiIn


def main() -> None:
    # Paramètres temporaires du processus de vérification, jamais écrits dans l'image.
    os.environ.update(
        DATABASE_URL="sqlite://",
        JWT_SECRET=secrets.token_hex(32),
        MFA_ENCRYPTION_KEY=secrets.token_urlsafe(32) + "=",
        COOKIE_SECURE="true",
        EMAIL_BACKEND="smtp",
    )
    project = ProjectV2In.model_validate({**v2_catalog.DEFAULTS, "zone_cyclonique": False})
    result = ProjectAiOut.model_validate(v2.predict_project(project))
    if not (result.cost_mga > 0 and result.duration_total_days > 0 and result.quantities):
        raise RuntimeError("Prédiction de contrôle incomplète.")
    if not (result.material_costs and result.relational and result.relational.materials):
        raise RuntimeError(f"Matériaux indisponibles : {result.warnings}")
    v03.project(project)
    predictor.predict_stage(
        StageAiIn(engine="v03", stage_code="E03", tasks=3, surface_m2=150, num_floors=2)
    )
    predictor.predict_task(
        TaskAiIn(engine="v03", task_type="T03", material_type="béton armé M25", work_quantity=10)
    )
    for code in catalog.MODEL_DIRS:
        predictor.load(code)
    print(f"Modèles IA validés pour {project.surface_habitable_m2} m² : {result.cost_mga} Ar")


if __name__ == "__main__":
    main()

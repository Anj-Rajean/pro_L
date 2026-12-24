"""Affectation globale des demandes assistées, avant décision administrative."""

from datetime import datetime
from uuid import UUID

from ortools.sat.python import cp_model
from pydantic import Field

from app.core.errors import conflict
from app.core.schemas import InputModel, OutputModel


class Requirements(InputModel):
    qualification: str = Field(default="", max_length=120)
    specialization: str = Field(default="", max_length=120)


class Batch(InputModel):
    requests: dict[UUID, Requirements] = Field(min_length=1, max_length=500)


class Selection(InputModel):
    requests: set[UUID] = Field(min_length=1, max_length=500)


class Candidate(OutputModel):
    id: UUID
    name: str
    score: float
    load: int
    capacity: int
    experience: int
    region: str | None
    qualification: str | None
    specialization: str | None


class Demand(OutputModel):
    updated_at: datetime | None = None
    region: str | None = None
    id: UUID
    title: str
    requirements: Requirements
    candidates: list[Candidate]


class Proposal(OutputModel):
    id: UUID
    title: str
    candidate: Candidate | None
    reason: str


class Result(OutputModel):
    proposals: list[Proposal]
    optimal: bool
    elapsed_seconds: float
    selected: list[UUID] = Field(default_factory=list)


class Scenario(OutputModel):
    id: UUID
    created_at: datetime
    author_id: UUID | None
    applied_at: datetime | None
    applied_by_id: UUID | None
    result: Result


def solve(demands: list[Demand]) -> Result:
    model = cp_model.CpModel()
    pools: dict[UUID, list[cp_model.IntVar]] = {}
    limits: dict[UUID, int] = {}
    variables = {}
    terms = []
    # Une affectation de plus vaut davantage que tous les points possibles du lot.
    bonus = len(demands) * 10000 + 1
    for d in demands:
        choices = []
        for c in d.candidates:
            x = model.new_bool_var("")
            variables[d.id, c.id] = x
            choices.append(x)
            pools.setdefault(c.id, []).append(x)
            limits[c.id] = c.capacity - c.load
            terms.append((bonus + round(c.score * 100)) * x)
        model.add_at_most_one(choices)
    for key, pool in pools.items():
        model.add(sum(pool) <= limits[key])
    model.maximize(sum(terms))
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 5
    solver.parameters.num_search_workers = 1
    status = solver.solve(model)
    if status == cp_model.UNKNOWN:
        raise conflict("assignment_timeout", "Aucune proposition dans le temps imparti.")
    if status not in (cp_model.FEASIBLE, cp_model.OPTIMAL):
        raise conflict("assignment_infeasible", "Impossible de calculer les affectations.")
    rows = []
    for d in demands:
        engineer = next((c for c in d.candidates if solver.value(variables[d.id, c.id])), None)
        reason = "Capacité partagée entre plusieurs demandes."
        if engineer:
            reason = "Profil admissible selon les critères du dossier et la charge disponible."
        elif not d.candidates:
            reason = "Aucun profil vérifié disponible pour cette région et ces exigences."
        rows.append(Proposal(id=d.id, title=d.title, candidate=engineer, reason=reason))
    return Result(
        proposals=rows, optimal=status == cp_model.OPTIMAL, elapsed_seconds=solver.wall_time
    )

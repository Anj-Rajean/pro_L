"""Tests unitaires du moteur d'estimation et du générateur de planning (sans base)."""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime
from decimal import Decimal

import pytest

from app.estimation import engine
from app.estimation.defaults import REFERENCES
from app.estimation.schemas import PredictionModelOut
from app.projects import cpm, planning

REFS = {r.code: r.value for r in REFERENCES}


def chars(**overrides: object) -> engine.Characteristics:
    values: dict[str, object] = {
        "surface": Decimal(100),
        "levels": 1,
        "rooms": 5,
        "construction_type": "maconnerie_briques",
        "roof_type": "tole",
        "finish_level": "standard",
    }
    values.update(overrides)
    return engine.Characteristics(**values)  # type: ignore[arg-type]


class TestRules:
    def test_base_case_is_surface_times_unit_cost(self) -> None:
        est = engine.estimate_rules(chars(), REFS)
        assert est.cost == Decimal(100) * REFS["cost_m2.maconnerie_briques"]
        # 2 mois + 2,5 mois par 100 m²
        assert est.duration_months == Decimal("4.5")
        assert est.warnings == []

    def test_monotonic_in_surface_levels_and_finish(self) -> None:
        small = engine.estimate_rules(chars(surface=Decimal(80)), REFS)
        big = engine.estimate_rules(chars(surface=Decimal(160)), REFS)
        two_levels = engine.estimate_rules(chars(surface=Decimal(160), levels=2), REFS)
        luxury = engine.estimate_rules(chars(finish_level="haut_standing"), REFS)
        cheap = engine.estimate_rules(chars(finish_level="economique"), REFS)
        assert small.cost < big.cost < two_levels.cost
        assert small.duration_months < big.duration_months < two_levels.duration_months
        assert cheap.cost < engine.estimate_rules(chars(), REFS).cost < luxury.cost

    def test_resources(self) -> None:
        est = engine.estimate_rules(chars(), REFS)
        codes = {m["code"] for m in est.resources["materials"]}
        assert {"ciment", "sable", "gravillon", "acier", "briques", "tole", "bois"} == codes
        assert est.resources["workers"] >= 2
        concrete = engine.estimate_rules(
            chars(construction_type="beton_arme", roof_type="dalle"), REFS
        )
        concrete_codes = {m["code"] for m in concrete.resources["materials"]}
        assert "briques" not in concrete_codes and "tole" not in concrete_codes

    @pytest.mark.parametrize(
        ("overrides", "fragment"),
        [
            ({"surface": Decimal(30), "rooms": 10}, "Moins de 6 m²"),
            ({"surface": Decimal(400), "rooms": 2}, "Plus de 80 m²"),
            ({"surface": Decimal(20), "levels": 3, "rooms": 2}, "par niveau"),
            ({"construction_type": "bois", "levels": 3, "surface": Decimal(150)}, "ossature bois"),
            ({"construction_type": "bois", "roof_type": "dalle"}, "toiture-terrasse"),
        ],
    )
    def test_coherence_warnings(self, overrides: dict[str, object], fragment: str) -> None:
        warnings = engine.coherence_warnings(chars(**overrides))
        assert any(fragment in w for w in warnings), warnings


class TestRidge:
    @pytest.mark.parametrize(
        ("cost", "duration", "eligible"),
        [
            (20, 42, False),  # le coût s'améliore mais la durée se dégrade
            (20, 15, True),
            (20, 12, True),
            (24, 10, False),
            (25, 10, False),
            (20, None, False),
        ],
    )
    def test_auto_activation(self, cost: int, duration: int | None, eligible: bool) -> None:
        metrics = {
            "cost": {"mape": cost},
            "duration": {"mape": duration},
            "baseline_rules": {"cost": {"mape": 24}, "duration": {"mape": 15}},
        }
        assert engine.better_than_rules(metrics) is eligible

    def test_current_criteria_on_historical_model(self) -> None:
        metrics = {
            "cost": {"mape": 20},
            "duration": {"mape": 42},
            "baseline_rules": {"cost": {"mape": 24}, "duration": {"mape": 15}},
            "better_than_rules": True,
        }
        model = PredictionModelOut(
            id=uuid.uuid4(),
            version=1,
            algorithm="ridge",
            sample_count=40,
            metrics=metrics,
            active=True,
            created_at=datetime.now(UTC),
        )
        assert model.metrics["better_than_rules"] is False
        assert model.active and metrics["better_than_rules"] is True
        assert not engine.better_than_rules({"better_than_rules": True})

    def test_recovers_linear_relation(self) -> None:
        x = [[float(i), float(i % 3)] for i in range(1, 30)]
        y = [3 * a + 7 * b + 11 for a, b in x]
        model = engine.fit_ridge(x, y, alpha=1e-6)
        assert model.predict([10.0, 2.0]) == pytest.approx(3 * 10 + 7 * 2 + 11, rel=1e-4)
        restored = engine.RidgeModel.from_json(model.to_json())
        assert restored.predict([4.0, 1.0]) == pytest.approx(model.predict([4.0, 1.0]))

    def test_constant_feature_and_metrics(self) -> None:
        x = [[float(i), 1.0] for i in range(10)]
        y = [2.0 * i for i in range(10)]
        predicted = engine.cross_validate(x, y, folds=5, alpha=1e-6)
        metrics = engine.regression_metrics(y[1:], predicted[1:])
        assert metrics["r2"] > 0.99
        assert engine.regression_metrics([1.0, 1.0], [1.0, 1.0])["r2"] == 0.0

    def test_singular_system(self) -> None:
        with pytest.raises(ValueError, match="singulier"):
            engine._solve([[0.0, 0.0], [0.0, 0.0]], [1.0, 1.0])

    def test_features_one_hot(self) -> None:
        row = engine.features(
            chars(construction_type="bois", roof_type="dalle", finish_level="economique")
        )
        assert len(row) == len(engine.FEATURE_NAMES)
        named = dict(zip(engine.FEATURE_NAMES, row, strict=True))
        assert named["type.bois"] == 1.0 and named["roof.dalle"] == 1.0
        assert named["finish.economique"] == 1.0 and named["finish.haut_standing"] == 0.0


class TestPlanning:
    def test_proposal_and_schedule(self) -> None:
        c = chars(levels=2, surface=Decimal(160))
        est = engine.estimate_rules(c, REFS)
        proposal = planning.propose(c, est.duration_months, est.resources, REFS)
        names = [s["name"] for s in proposal["stages"]]
        assert names[0] == "Installation et terrassement" and names[-1] == "Finitions"
        assert any(
            t["name"] == "Dalles et escaliers" for s in proposal["stages"] for t in s["tasks"]
        )
        assert all(Decimal(m["unit_price"]) > 0 for m in proposal["materials"])

        start = date(2027, 3, 1)
        scheduled = planning.schedule(proposal, start)
        flat = [t for s in scheduled for t in s["tasks"]]
        assert flat[0]["start_date"] == start and flat[0]["depends_on"] == []
        by_index = {t["index"]: t for t in flat}
        for task in flat:
            assert task["end_date"] >= task["start_date"]
            for dep in task["depends_on"]:
                # Toute tâche commence après la fin de ses tâches préalables.
                assert task["start_date"] > by_index[dep]["end_date"]
        second = next(s for s in scheduled if s["name"] == "Second œuvre")
        starts = {t["start_date"] for t in second["tasks"]}
        assert len(starts) == 1  # tâches parallèles
        finitions = next(s for s in scheduled if s["name"] == "Finitions")
        assert set(finitions["tasks"][0]["depends_on"]) == {t["index"] for t in second["tasks"]}

        # Les dates appliquées sont celles que le chemin critique recalcule.
        total, slots = cpm.compute(
            cpm.Activity(t["index"], Decimal(t["duration_days"]), depends_on=tuple(t["depends_on"]))
            for t in flat
        )
        calendar = cpm.WorkCalendar(start)
        for key, slot in slots.items():
            assert calendar.span(slot.early_start, slot.early_finish) == (
                by_index[key]["start_date"],
                by_index[key]["end_date"],
            )
        # La conversion en jours ouvrés garde l'ordre de grandeur de la durée estimée.
        assert abs(int(total) * 7 / 5 - proposal["total_days"]) <= len(flat)

    def test_roof_slab_template(self) -> None:
        c = chars(roof_type="dalle", construction_type="beton_arme")
        assert any(s.name == "Toiture-terrasse" for s in planning.template(c))

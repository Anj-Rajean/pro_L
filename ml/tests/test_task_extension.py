"""Barème des tâches T13–T19 : cohérence avec les consommations et provenance déclarée."""

from features.task_extension import CONSUMPTION, NEW_TARGETS, RATES, observed_quantities


def test_chaque_tarif_a_une_consommation_et_une_source():
    pairs = {(r.task_type, r.material_type) for r in RATES.itertuples()}
    assert pairs <= set(CONSUMPTION)
    assert {t for t, _ in pairs} == {f"T{i}" for i in range(13, 20)}
    assert (RATES.days_per_unit > 0).all()
    assert RATES[["provenance", "reference", "source"]].notna().all().all()


def test_consommations_positives_et_cibles_toutes_utilisees():
    used = {target for values in CONSUMPTION.values() for target in values}
    assert set(NEW_TARGETS) <= used
    assert all(v > 0 for values in CONSUMPTION.values() for v in values.values())


def test_quantites_observees_sur_des_projets_malgaches():
    rows = observed_quantities()
    assert rows.project_id.str.startswith("MG-").all()
    assert (rows.work_quantity > 0).all()
    assert set(rows.activity_id) == {"E04-T14", "E05-T16"}

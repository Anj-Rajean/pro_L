import pytest

from planning_cpm import Activity, CycleError, schedule


def by_id(activities):
    return schedule(activities).set_index("id")


def test_cpm_chain_with_lag():
    s = by_id([Activity("A", 2, []), Activity("B", 1, [("A", 3)]), Activity("C", 2, [("B", 0)])])
    assert list(s.es) == [0, 5, 6]
    assert s.ef.max() == 8
    assert s.critical.all()


def test_cpm_parallel_float():
    s = by_id([Activity("A", 4, []), Activity("B", 1, []), Activity("C", 2, [("A", 0), ("B", 0)])])
    assert s.loc["B", "total_float"] == 3
    assert s.loc["A", "total_float"] == 0
    assert not s.loc["B", "critical"]


def test_cpm_rejects_cycle():
    with pytest.raises(CycleError):
        schedule([Activity("A", 1, [("B", 0)]), Activity("B", 1, [("A", 0)])])


def test_cpm_rejects_unknown_predecessor():
    with pytest.raises(ValueError, match="Z"):
        schedule([Activity("A", 1, [("Z", 0)])])

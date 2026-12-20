"""Generated shortcut histories preserve order, uniqueness and revision checks."""

import re
from pathlib import Path

import pytest
from foundry_lite.application.ports.workspace_navigation_repository import NavigationRow
from foundry_lite.application.services.workspace_navigation import APP_IDS, ShortcutChange
from foundry_lite.domain.errors import ConflictDetected
from hypothesis import given
from hypothesis import strategies as st


def test_shortcut_allowlist_matches_the_application_catalog() -> None:
    screens = Path("apps/foundry/src/lib/screens.ts").read_text()
    assert APP_IDS == set(re.findall(r'^    id: "([a-z-]+)",', screens, re.M))


@given(st.lists(st.tuples(st.integers(0, 9), st.booleans()), max_size=60))
def test_favoriting_twice_moves_one_key_to_the_front(operations: list[tuple[int, bool]]) -> None:
    state = NavigationRow(tenant_id="t", actor_user_id="a", version=0, app_ids=["code"], object_refs=[], updated_at="")
    latest: dict[int, int] = {}
    for index, (key, add) in enumerate(operations):
        change = ShortcutChange("favorite" if add else "unfavorite", index, object_type="Order", object_id=str(key))
        change.validate()
        change.apply(state)
        if add:
            latest[key] = index
        else:
            latest.pop(key, None)
        with pytest.raises(ConflictDetected):
            change.apply(state)
    assert [r["objectId"] for r in state["object_refs"]] == [
        str(i) for i in sorted(latest, key=latest.__getitem__, reverse=True)
    ]
    assert state["app_ids"] == ["code"] and state["version"] == len(operations)

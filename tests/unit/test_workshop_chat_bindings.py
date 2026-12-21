"""Selection and widget policies are testable without executing model or Ontology calls."""

from unittest.mock import Mock

import pytest
from foundry_lite.application.services.aip.studio_selections import bind_selections, declared
from foundry_lite.application.services.workshop_chat import Launch, validate_layout
from foundry_lite.application.services.workshop_chat_bindings import validate, widgets
from foundry_lite.domain.context import demo_admin_context
from foundry_lite.domain.errors import ValidationFailed

SLOT = {"name": "selection", "kind": "selection", "objectType": "Order", "limit": 3, "properties": ["amount"]}
TABLE = {"id": "orders", "kind": "objectTable", "config": {"objectApiName": "Order"}}
CFG = {"sourceRef": "bot", "selections": {"selection": {"tableId": "orders", "output": "selected"}}}
WIDGET = {"id": "chat", "kind": "aipChatbot", "config": {"chatbot": CFG}}


def _layout(*pages: list[dict]) -> dict:
    return {"pages": [{"sections": [{"widgets": items}]} for items in pages]}


def test_legacy_widgets_are_inert_without_a_connection() -> None:
    layout = _layout([{"id": "inert", "kind": "aipChatbot", "config": {"title": "Assistant"}}])
    catalog = Mock()
    repo = Mock()
    validate_layout(Mock(), demo_admin_context(), catalog, repo, layout)
    assert not catalog.mock_calls and not repo.mock_calls
    assert not widgets(layout)


def test_selection_discloses_only_the_slot_name_type_and_size_limit() -> None:
    definition = {"variables": [SLOT, {"kind": "sum", "source": "selection", "property": "amount", "name": "total"}]}
    assert declared(definition) == [{"name": "selection", "objectType": "Order", "limit": 3}]
    assert bind_selections(definition, None) == {"selection": ()}
    assert bind_selections(definition, {"selection": ["b", "a"]}) == {"selection": ("b", "a")}
    for group in [["a", "b", "c", "d"], ["a", "a"], [" a "], [{"id": "a"}], [True]]:
        with pytest.raises(ValidationFailed):
            bind_selections(definition, {"selection": group})


def test_widget_does_not_bind_to_a_table_on_another_page_or_to_ambiguous_rows() -> None:
    valid = widgets(_layout([TABLE, WIDGET]))["chat"]
    assert validate(valid, {"variables": [SLOT]}) == set()
    for layout in [
        _layout([TABLE], [WIDGET]),
        _layout([TABLE, WIDGET], [TABLE]),
        _layout([WIDGET]),
        _layout([{**TABLE, "config": {"objectApiName": "Order", "enableMultiSelect": False}}, WIDGET]),
    ]:
        with pytest.raises(ValidationFailed):
            validate(widgets(layout)["chat"], {"variables": [SLOT]})
    with pytest.raises(ValidationFailed):
        widgets(_layout([TABLE, WIDGET], [WIDGET]))
    with pytest.raises(ValidationFailed):
        validate(valid, {"variables": [{**SLOT, "objectType": "Payment"}]})


def test_launch_payload_never_inherits_user_supplied_edit_permissions() -> None:
    base = {"version": 1, "widgetId": "support", "sourceRef": "inbox"}
    assert not Launch.read(base).is_preview
    for other in [{"isPreview": "yes"}, {"canEdit": True}, {"version": True}, {"version": 0}, {"definition": {}}]:
        with pytest.raises(ValidationFailed):
            Launch.read({**base, **other})

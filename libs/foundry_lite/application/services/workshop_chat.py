"""Authorize Workshop, its chatbot widget and the selected chatbot publication independently."""

from __future__ import annotations

from dataclasses import dataclass

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.aip_studio_repository import AipStudioRepository
from foundry_lite.application.ports.workshop_repository import WorkshopRepository
from foundry_lite.application.services import workshop_access, workshop_versions
from foundry_lite.application.services import workshop_chat_bindings as bindings
from foundry_lite.application.services.aip import studio_access as access
from foundry_lite.application.services.aip.studio_validation import Payload, json_record, number, records, text
from foundry_lite.application.services.resource_catalog_service import ResourceCatalogService
from foundry_lite.application.services.workshop_definitions import require_ref
from foundry_lite.domain.context import RequestContext
from foundry_lite.domain.errors import ConflictDetected, NotFound, PermissionDenied, ValidationFailed


def validate_layout(
    conn: TransactionContext,
    ctx: RequestContext,
    catalog: ResourceCatalogService,
    repo: AipStudioRepository,
    layout: Payload,
) -> None:
    """Check all activated references on each save, restore and publication."""
    targets: dict[tuple[str, int | None], access.Binding] = {}
    writes: set[str] = set()
    for widget in bindings.widgets(layout).values():
        key = (widget.ref, widget.version)
        if key not in targets:
            row = access.read_file(catalog, conn, ctx, widget.ref)
            target = access.read_binding(repo, conn, row, widget.version)
            access.require_channel(target, "workshop")
            targets[key] = target
        outputs = bindings.validate(widget, targets[key].snapshot["definition"])
        if outputs & writes:
            raise ValidationFailed("Do not share a textbox or output variable between chatbots")
        writes.update(outputs)


@dataclass(frozen=True)
class Launch:
    """Actor-supplied selection. No permission flags or embedded module definitions."""

    source: str
    widget: str
    version: int
    is_preview: bool

    @classmethod
    def read(cls, raw: object) -> Launch:
        spec = json_record(raw, "Workshop session", fields={"sourceRef", "widgetId", "version", "isPreview"})
        source = text(spec.get("sourceRef"), "sourceRef", maximum=200)
        require_ref(source)
        preview = spec.get("isPreview", False)
        if not isinstance(preview, bool):
            raise ValidationFailed("Use a boolean for isPreview")
        return cls(
            source, text(spec.get("widgetId"), "widgetId", maximum=200), number(spec.get("version"), "version"), preview
        )


@dataclass(frozen=True)
class WorkshopChatAccess:
    """Resolve the current module on the same transaction as the Studio event."""

    catalog: ResourceCatalogService
    repository: WorkshopRepository

    def _module(self, conn: TransactionContext, ctx: RequestContext, launch: Launch) -> tuple[Payload, Payload]:
        row = workshop_access.resource(self.catalog, conn, ctx, launch.source)
        if row is None:
            raise NotFound("Workshop module unavailable")
        # may_edit first enforces viewer access and the live resource state, then returns
        # the extra editor capability. The read check must run for published apps too.
        can_edit = workshop_access.may_edit(self.catalog, conn, ctx, row)
        module = workshop_versions.read_module(self.repository, conn, row)
        if launch.is_preview and not can_edit:
            raise PermissionDenied("Workshop preview requires editor access")
        if not launch.is_preview and module.state["published_version"] != launch.version:
            raise ConflictDetected("Reload the published Workshop application")
        layout = module.version(self.repository, conn, launch.version)["definition"]
        return layout, {"rid": row["rid"], "projectId": row["project_id"]}

    def authorize(
        self, conn: TransactionContext, ctx: RequestContext, raw: object, pin: access.Binding, *, is_starting: bool
    ) -> Payload:
        """A latest binding resolves once. A subsequent release cannot change a session in progress."""
        launch = Launch.read(raw)
        layout, identity = self._module(conn, ctx, launch)
        widget = bindings.widgets(layout).get(launch.widget)
        if widget is None or widget.ref != pin.row["source_ref"]:
            raise PermissionDenied("This widget is not configured for the selected chatbot")
        configured = widget.version
        if configured is None and is_starting:
            configured = number(pin.row["metadata"].get("publishedVersion"), "publishedVersion")
        if configured is not None and configured != pin.version:
            raise ConflictDetected("Refresh the chatbot to use the configured publication")
        bindings.validate(widget, pin.snapshot["definition"])
        return identity

    def recheck(self, conn: TransactionContext, ctx: RequestContext, first: Payload, pin: access.Binding) -> None:
        """Fail closed if the application moved or the declared binding is no longer valid."""
        try:
            identity = self.authorize(conn, ctx, first.get("workshop"), pin, is_starting=False)
        except ValidationFailed as exc:
            raise ConflictDetected("Workshop configuration changed") from exc
        if identity != first.get("workshopIdentity"):
            raise ConflictDetected("Workshop location changed")


def widget_history_entry(first: Payload, pin: access.Binding) -> Payload:
    """Return only the actor's starting inputs, never derived values, document text or object properties."""
    variables = json_record(first.get("variables"), "variables")
    ids: dict[str, str] = {}
    for source in records(first, "sources", limit=32):
        if source.get("object") is not None:
            obj = json_record(source["object"], "object")
            ids[text(source.get("contextId"), "contextId")] = text(obj.get("objectId"), "objectId", maximum=500)
    selections = {}
    for field in records(pin.snapshot["definition"], "variables"):
        if field.get("kind") == "selection":
            name = text(field.get("name"), "variable name")
            keys = variables.get(name)
            if not isinstance(keys, list) or not all(isinstance(k, str) and k in ids for k in keys):
                raise ConflictDetected("Selected objects are no longer available")
            selections[name] = [ids[key] for key in keys]
    return {"inputs": first.get("inputs", {}), "selections": selections}

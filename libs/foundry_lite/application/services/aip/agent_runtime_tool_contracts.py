"""Model pin and tool manifest required for every brokered turn, including follow-ups."""

from collections.abc import Mapping
from typing import Protocol

from foundry_lite.application.services.aip.tool_broker import ToolSpec


class AgentRuntimeToolRequest(Protocol):
    @property
    def expected_model_id(self) -> str | None: ...

    @property
    def expected_model_revision(self) -> str | None: ...

    @property
    def temperature(self) -> float: ...

    @property
    def timeout_seconds(self) -> int: ...

    @property
    def model_alias(self) -> str: ...

    @property
    def environment(self) -> str: ...

    @property
    def output_schema(self) -> Mapping[str, object] | None: ...

    @property
    def max_output_tokens(self) -> int: ...

    @property
    def agent_run_id(self) -> str: ...

    @property
    def data_classification(self) -> str: ...

    @property
    def region_requirement(self) -> str | None: ...

    @property
    def max_tool_calls(self) -> int: ...

    @property
    def max_tool_output_bytes(self) -> int: ...

    @property
    def tool_manifest(self) -> tuple[ToolSpec, ...]: ...

    @property
    def agent_allowed_tools(self) -> tuple[str, ...]: ...

    @property
    def allowed_classifications(self) -> tuple[str, ...] | None: ...


class AgentRuntimeActionProposalRequest(AgentRuntimeToolRequest, Protocol):
    @property
    def agent_allowed_actions(self) -> tuple[str, ...]: ...

    @property
    def policy_version(self) -> str: ...


class AgentRuntimeFdeToolRequest(AgentRuntimeToolRequest, Protocol):
    @property
    def branch_id(self) -> str | None: ...

    @property
    def fde_scope_ref(self) -> str | None: ...

    @property
    def tool_catalog(self) -> tuple[ToolSpec, ...]: ...

    @property
    def approved_tool_ids(self) -> tuple[str, ...]: ...

    @property
    def state_json(self) -> Mapping[str, object]: ...

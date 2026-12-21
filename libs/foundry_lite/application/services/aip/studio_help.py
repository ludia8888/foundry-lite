"""Small first-party workspace guides for the platform and developer modes in Assist."""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass

from foundry_lite.application.ports.context_provider import RetrievedContextItem
from foundry_lite.application.services.aip.studio_validation import Payload, Values
from foundry_lite.domain.errors import ConflictDetected


@dataclass(frozen=True)
class Guide:
    screen: str
    title: str
    link: str
    keywords: str
    body: str
    is_developer: bool = False

    @property
    def ref(self) -> str:
        return "guide://foundry-lite/" + self.link

    def weight(self, query: str, current: str) -> int:
        score = sum(4 for phrase in self.keywords.split() if phrase in query)
        words = re.findall(r"[a-z0-9]{3,}", self.title.lower())
        return score + sum(2 for word in words if word in query) + int(self.screen == current)

    def item(self, partition: str, score: float) -> RetrievedContextItem:
        """Keep the reviewed guide text and original official reference together."""
        content = self.title + "\n" + self.body
        digest = hashlib.sha256(content.encode()).hexdigest()
        return RetrievedContextItem(
            context_id="help-" + digest[:12],
            kind="document",
            text=content,
            source_ref=self.ref,
            source_version="1",
            content_hash="sha256:" + digest,
            relevance_score=score,
            retrieval_method="workspace_guide",
            security_partition=partition,
            token_estimate=max(1, len(content.encode()) // 2),
        )


GUIDES = (
    Guide(
        "aip",
        "AIP Assist",
        "assist/overview",
        "도움말 단축키 모드 도움 assist shortcut",
        "왼쪽 탐색 아래 AIP Assist를 누르거나 Ctrl+Shift+U, Mac에서는 ⌘+Shift+U를 누릅니다. "
        "모드에서 기본 안내, 제품 문서, 개발자 안내 또는 읽을 권한이 있는 공개 챗봇을 고르세요. "
        "기본 도움말은 앱 종류만 알고 작업 중인 데이터나 코드는 자동으로 읽지 않습니다.",
    ),
    Guide(
        "chatbot-studio",
        "AIP Chatbot Studio",
        "chatbot-studio/getting-started",
        "챗봇 채팅 만들 chatbot 추천질문",
        "Chatbot Studio에서 New AIP Chatbot을 누르고 이름과 프로젝트를 지정합니다. "
        "모델과 System prompt를 설정하고 Conversation settings에서 환영 문구와 추천 질문을 추가합니다. "
        "오른쪽 대화창에서 저장 전에도 시험할 수 있습니다. Save로 "
        "저장한 뒤 Publish로 사용자가 볼 버전을 공개하세요.",
    ),
    Guide(
        "chatbot-studio",
        "AIP Assist에 챗봇 연결",
        "assist/agents-in-aip-assist",
        "공개 노출 연결 배포 publish enable usage",
        "편집기에서 저장한 챗봇을 Publish로 공개합니다. Usage를 "
        "열어 해당 공개본의 Enable in AIP Assist를 켭니다. "
        "사용자는 공개본 프로젝트의 읽기 권한과 모델, 원본 자료에 대한 접근 권한이 필요합니다. "
        "새 대화는 최신 공개 버전을 사용합니다. 작업 중인 변경은 다시 공개해야 반영됩니다.",
    ),
    Guide(
        "chatbot-studio",
        "Chatbot monitoring",
        "chatbot-studio/overview",
        "통계 사용량 평가 현황 모니터링 피드백",
        "Monitoring에서 미리보기 또는 공개본과 기간을 "
        "고릅니다. 사용자와 대화 수, 도움이 된 대화 비율을 구분합니다. "
        "여기에서는 대화마다 남은 마지막 평가 하나를 사용합니다. "
        "Usage에는 대화를 시작한 앱별 집계가 있습니다.",
    ),
    Guide(
        "agent-builder",
        "Agent Builder",
        "agent-builder/getting-started",
        "에이전트 입력 변수 지침 프롬프트 도구 tools prompt input",
        "Agent Builder에서 New agent로 파일을 만듭니다. 입력값과 미리 계산할 변수, 도구를 정의하고 "
        "System prompt에서 /를 입력해 값을 연결합니다. Preview에서 "
        "실제 입력과 인용 출처를 확인한 뒤 저장하고 Publish합니다.",
    ),
    Guide(
        "agent-manager",
        "Agent Manager",
        "agent-manager/overview",
        "버전 세션 기록 대화 인용 근거 출처 session trace",
        "Agent Manager에서 공개 파일과 버전을 고르고 대화를 시작합니다. 답변의 출처를 눌러 확인하세요. "
        "Sessions에서 자신의 대화와 실제 모델 호출, 도구 사용, 실행 시점을 확인할 수 있습니다. "
        "업무 변경은 별도 검토 요청과 승인이 필요합니다.",
    ),
    Guide(
        "projects",
        "Compass",
        "compass/overview",
        "프로젝트 폴더 파일 권한 공유 project share role 접근",
        "파일 탐색의 Projects에서 프로젝트와 폴더를 선택합니다. "
        "공유할 리소스의 권한과 프로젝트 멤버를 확인하세요. "
        "읽기 권한은 공개 파일 조회에 필요하며 편집본 수정에는 편집 "
        "권한이 필요합니다. 다른 위치로 옮기면 접근권한을 다시 확인하세요.",
    ),
    Guide(
        "datasets",
        "Dataset Preview",
        "dataset-preview/overview",
        "데이터셋 열 행 필터 표 미리보기 스키마 column row schema",
        "데이터셋을 선택하고 미리보기에서 열과 행을 확인합니다. "
        "필터나 정렬로 표본을 좁히고 열별 통계와 형식을 확인하세요. "
        "표본에 보이는 값만으로 전체 분포를 단정하지 마세요.",
    ),
    Guide(
        "lineage",
        "Data Lineage",
        "data-lineage/overview",
        "계보 파생 흐름 원본 upstream downstream",
        "Data Lineage에서 기준 데이터셋을 찾은 뒤 입력 "
        "방향은 원본을, 출력 방향은 영향을 받을 파생 자료를 따라갑니다. "
        "관심 노드를 선택해 세부 정보를 확인하고 필요한 그래프를 저장합니다.",
    ),
    Guide(
        "pipelines",
        "Pipeline Builder",
        "pipeline-builder/overview",
        "파이프라인 변환 조인 집계 transform join build",
        "Pipeline Builder에서 입력 자료를 선택하고 필요한 "
        "변환 단계를 연결합니다. 각 단계의 미리보기에서 열, 누락 값, 결과 행을 "
        "확인한 뒤 출력 대상을 지정합니다. 실행 전에 입력과 출력 권한을 확인하세요.",
    ),
    Guide(
        "ontology",
        "Ontology Manager",
        "ontology-manager/overview",
        "온톨로지 속성 매핑 기본키 유형 형식 property",
        "Ontology Manager에서 업무 개념에 맞는 객체 유형, 고유 키, 속성과 개체 간 링크를 정의합니다. "
        "원본의 열과 속성이 올바르게 연결되는지 확인하고 Object Explorer에서 예시 객체를 점검합니다.",
    ),
    Guide(
        "objects",
        "Object Explorer",
        "object-explorer/overview",
        "객체 조회 검색 링크 찾기 관계 filter search",
        "Object Explorer에서 객체 유형을 선택합니다. 검색어나 "
        "속성 필터로 결과 집합을 좁힌 후 하나를 열어 속성과 연결 객체를 확인합니다. "
        "검색할 수 있는 범위와 표시되는 속성은 사용자 권한에 따라 달라집니다.",
    ),
    Guide(
        "actions",
        "Actions",
        "action-types/overview",
        "승인 변경 액션 실행 수정 approve approval",
        "대상 객체에서 실행할 작업을 선택하고 필수 인수와 영향 범위를 "
        "검토합니다. 승인이 필요한 제안은 검토함에서 독립적인 검토를 거칩니다. "
        "AI의 제안이나 승인 요청만으로 원본 데이터가 바뀌지 않습니다.",
    ),
    Guide(
        "workshop",
        "Workshop",
        "workshop/overview",
        "워크숍 워크샵 화면 위젯 widget module",
        "Workshop에서 업무 앱을 구성합니다. 표시할 객체 집합과 변수를 정하고 위젯에 연결합니다. "
        "실제 사용자 권한으로 미리보기를 검토하고, 편집본과 공개본을 구분합니다.",
    ),
    Guide(
        "code",
        "SQL 변경 영향 분석",
        "code-repositories/analyze-impact",
        "코드 브랜치 영향 리뷰 변경 병합 충돌 sql diff branch review",
        "Code Repositories에서 작업 브랜치를 만들고 SQL을 수정합니다. 표본 결과를 점검하고 변경안을 열어 "
        "영향 분석에서 고정된 입력으로 변경 전후 출력, 열과 품질을 "
        "비교합니다. 검토자에게 요청하고 충돌은 병합 전에 해결합니다.",
        True,
    ),
    Guide(
        "developer",
        "Ontology SDK",
        "ontology-sdk/overview",
        "sdk api 개발자 타입 연동 클라이언트",
        "개발자 도구에서 실제 사용할 객체 유형, 속성, 작업에 한정해 권한을 설정하세요. "
        "이 제품의 웹 앱은 생성된 TypeScript SDK를 통해 서버에 요청합니다. "
        "쓰기 요청은 동일 작업의 재시도에 동일한 Idempotency-Key를 씁니다. "
        "실제 제공되는 경로와 타입은 이 제품의 SDK에서 확인하세요.",
        True,
    ),
    Guide(
        "developer",
        "Object sets",
        "functions/api-object-sets",
        "함수 오브젝트세트 집합 조건 objectset function",
        "객체 집합은 조건을 만족하는 객체들을 표현합니다. 객체 유형과 검색 가능한 속성부터 확인한 뒤 "
        "필터를 좁혀 조회하고 결과 수가 많으면 필요한 열과 집계만 읽으세요. 호출자의 권한이 적용됩니다.",
        True,
    ),
    Guide(
        "developer",
        "Chatbot APIs",
        "chatbot-studio/foundry-apis",
        "api 세션 대화 요청 중복 idempotency",
        "이 제품에서는 client.aip.studio.get(ref)로 허용된 공개 버전을 읽습니다. "
        "studio.start에 버전과 입력값, 사용처, 중복 방지 키를 보낸 뒤 "
        "studio.update에 대화 ID와 expectedRevision을 전달합니다. "
        "공식 Foundry API와 경로 및 응답 타입이 다릅니다.",
        True,
    ),
)
SCREENS = {g.screen for g in GUIDES} | {
    "home",
    "approvals",
    "data-connection",
    "security",
    "marketplace",
    "operations",
    "analytics",
    "sql-studio",
    "document-intelligence",
}
ROOT = "https://www.palantir.com/docs/foundry/"


def guides(partition: str, mode: str, current: str, query: str) -> tuple[RetrievedContextItem, ...]:
    """Search only authored workspace help. Application contents never enter the query."""
    available = [g for g in GUIDES if mode == "_assist" or (mode == "_developer") == g.is_developer]
    labels = {g: g.weight(query.casefold(), current) for g in available}
    ranked = sorted(available, key=lambda g: labels[g], reverse=True)
    matches = [g for g in ranked if labels[g] > 1][:2] or ranked[:1]
    return tuple(g.item(partition, 1 / (i + 1)) for i, g in enumerate(matches))


def details(ref: str) -> Payload:
    guide = next(g for g in GUIDES if g.ref == ref)
    return {"title": guide.title, "officialUrl": ROOT + guide.link + "/", "screenId": guide.screen}


def verify(pin: Values) -> None:
    """Require the current workspace edition of a help article when replaying a citation."""
    guide = next((g for g in GUIDES if g.ref == pin["ref"]), None)
    if not guide:
        raise ConflictDetected("The help topic is no longer available")
    item = guide.item("", 1.0)
    if item.content_hash != pin["hash"] or item.source_version != pin["version"] or item.context_id != pin["contextId"]:
        raise ConflictDetected("The help topic changed. Start a new conversation.")

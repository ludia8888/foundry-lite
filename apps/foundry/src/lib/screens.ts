import type { LucideIcon } from "lucide-react";
import {
  Boxes,
  Cable,
  CircleCheckBig,
  Database,
  FolderTree,
  GitBranch,
  LayoutGrid,
  Network,
  Play,
  ScanText,
  ServerCog,
  Shapes,
  ShieldCheck,
  Sparkles,
  SquareTerminal,
  TableProperties,
  Store,
  TrendingUp,
  Workflow,
} from "lucide-react";

export type ScreenStatus = "current" | "partial" | "reference_only";
export type ScreenGroup = "data" | "ontology" | "apps" | "operations";

export interface ScreenDef {
  id: string;
  title: string;
  route: string;
  icon: LucideIcon;
  group: ScreenGroup;
  description: string;
  status: ScreenStatus;
  /** false면 placeholder 화면 — 셸 전역에 '예정' 배지로 표기한다. */
  isImplemented: boolean;
  isPinnedToRail: boolean;
}

export const SCREEN_GROUP_LABELS: Record<ScreenGroup, string> = {
  data: "Applications for Data Ops",
  ontology: "Applications for Ontology",
  apps: "Applications for Operations",
  operations: "Platform Administration",
};

/** Palantir 화면 분류 기준의 전체 화면 레지스트리 (스펙 v2 developer_handoff 기준). */
export const SCREENS: readonly ScreenDef[] = [
  {
    id: "projects",
    title: "Files",
    route: "/projects",
    icon: FolderTree,
    group: "data",
    description: "프로젝트와 폴더에서 파일 관리",
    status: "partial",
    isImplemented: true,
    isPinnedToRail: true,
  },
  {
    id: "data-connection",
    title: "Data Connection",
    route: "/data/connections",
    icon: Cable,
    group: "data",
    description: "외부 데이터 연결과 동기화",
    status: "current",
    isImplemented: true,
    isPinnedToRail: true,
  },
  {
    id: "datasets",
    title: "Dataset Preview",
    route: "/datasets",
    icon: Database,
    group: "data",
    description: "데이터 조회와 버전 비교",
    status: "current",
    isImplemented: true,
    isPinnedToRail: true,
  },
  {
    id: "pipelines",
    title: "Pipeline Builder",
    route: "/pipelines",
    icon: Workflow,
    group: "data",
    description: "데이터 가공 흐름 설계와 테스트",
    status: "current",
    isImplemented: true,
    isPinnedToRail: true,
  },
  {
    id: "document-intelligence",
    title: "Document Intelligence",
    route: "/document-intelligence",
    icon: ScanText,
    group: "apps",
    description: "문서에서 글자와 표 추출",
    status: "partial",
    isImplemented: true,
    isPinnedToRail: false,
  },
  {
    id: "lineage",
    title: "Data Lineage",
    route: "/lineage",
    icon: Network,
    group: "data",
    description: "데이터 출처와 변경 영향 추적",
    status: "current",
    isImplemented: true,
    isPinnedToRail: false,
  },
  {
    id: "sql-studio",
    title: "SQL Studio",
    route: "/sql-studio",
    icon: TableProperties,
    group: "data",
    description: "데이터셋을 SQL로 조회하고 표와 차트로 확인",
    status: "partial",
    isImplemented: true,
    isPinnedToRail: false,
  },
  {
    id: "code",
    title: "Code Repositories",
    route: "/code",
    icon: SquareTerminal,
    group: "data",
    description: "SQL로 데이터 가공 작업 작성",
    status: "partial",
    isImplemented: true,
    isPinnedToRail: false,
  },
  {
    id: "ontology",
    title: "Ontology Manager",
    route: "/ontology",
    icon: Shapes,
    group: "ontology",
    description: "객체와 관계, 작업 규칙 정의",
    status: "current",
    isImplemented: true,
    isPinnedToRail: true,
  },
  {
    id: "objects",
    title: "Object Explorer",
    route: "/objects",
    icon: Boxes,
    group: "ontology",
    description: "객체 검색과 그룹별 비교",
    status: "current",
    isImplemented: true,
    isPinnedToRail: true,
  },
  {
    id: "actions",
    title: "Action Types / Functions",
    route: "/actions",
    icon: Play,
    group: "ontology",
    description: "작업 실행과 함수 테스트",
    status: "current",
    isImplemented: true,
    isPinnedToRail: false,
  },
  {
    id: "workshop",
    title: "Workshop",
    route: "/workshop",
    icon: LayoutGrid,
    group: "apps",
    description: "객체와 위젯으로 업무 앱 구성",
    status: "partial",
    isImplemented: true,
    isPinnedToRail: true,
  },
  {
    id: "aip",
    title: "AIP",
    route: "/aip",
    icon: Sparkles,
    group: "apps",
    description: "AI로 업무 설계와 결과 확인",
    status: "current",
    isImplemented: true,
    isPinnedToRail: true,
  },
  {
    id: "approvals",
    title: "Approvals",
    route: "/approvals",
    icon: CircleCheckBig,
    group: "apps",
    description: "검토자 배정과 승인 요청 처리",
    status: "partial",
    isImplemented: true,
    isPinnedToRail: false,
  },
  {
    id: "developer",
    title: "Developer Console",
    route: "/developer",
    icon: GitBranch,
    group: "operations",
    description: "외부 앱과 개발 도구 관리",
    status: "current",
    isImplemented: true,
    isPinnedToRail: false,
  },
  {
    id: "marketplace",
    title: "Marketplace",
    route: "/marketplace",
    icon: Store,
    group: "apps",
    description: "데이터 연결 템플릿 탐색",
    status: "reference_only",
    isImplemented: true,
    isPinnedToRail: false,
  },
  {
    id: "analytics",
    title: "Analytics",
    route: "/analytics",
    icon: TrendingUp,
    group: "apps",
    description: "시각화와 분석 예시 보기",
    status: "reference_only",
    isImplemented: true,
    isPinnedToRail: false,
  },
  {
    id: "operations",
    title: "Platform Operations",
    route: "/operations",
    icon: ServerCog,
    group: "operations",
    description: "실행 기록 조회와 장애 복구",
    status: "current",
    isImplemented: true,
    isPinnedToRail: true,
  },
  {
    id: "security",
    title: "Security & Governance",
    route: "/security",
    icon: ShieldCheck,
    group: "operations",
    description: "프로젝트별 접근 권한 관리",
    status: "partial",
    isImplemented: true,
    isPinnedToRail: false,
  },
];

export function getScreensByGroup(group: ScreenGroup): ScreenDef[] {
  return SCREENS.filter((screen) => screen.group === group);
}

export function getScreenByRoute(pathname: string): ScreenDef | undefined {
  return SCREENS.find(
    (screen) =>
      pathname === screen.route || pathname.startsWith(`${screen.route}/`),
  );
}

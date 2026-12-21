import { lazy } from "react";
import { BrowserRouter, Route, Routes } from "react-router";

import { AppShell } from "@/components/shell/AppShell";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { BrowserAuthGate } from "@/features/auth/BrowserAuthGate";
import { SqlDraftProvider } from "@/features/sql-studio/Drafts";
import CustomerReservationPage from "@/features/reservations/CustomerReservationPage";

const HomePage = lazy(() => import("@/features/home/HomePage"));
const ProjectsPage = lazy(() => import("@/features/projects/ProjectsPage"));
const PilotApplicationPage = lazy(
  () => import("@/features/aip/PilotApplicationPage"),
);
const BusinessSystemApplicationPage = lazy(
  () => import("@/features/aip/BusinessSystemApplicationPage"),
);
const DataConnectionPage = lazy(
  () => import("@/features/data-connection/DataConnectionPage"),
);
const DatasetsPage = lazy(() => import("@/features/datasets/DatasetsPage"));
const PipelinesPage = lazy(() => import("@/features/pipelines/PipelinesPage"));
const DocumentIntelligencePage = lazy(
  () =>
    import(
      "@/features/document-intelligence/DocumentIntelligencePage"
    ),
);
const LineagePage = lazy(() => import("@/features/lineage/LineagePage"));
const SqlStudioPage = lazy(() => import("@/features/sql-studio/SqlStudioPage"));
const CodeRepositoriesPage = lazy(
  () => import("@/features/code/CodeRepositoriesPage"),
);
const OntologyPage = lazy(() => import("@/features/ontology/OntologyPage"));
const ObjectExplorerPage = lazy(
  () => import("@/features/objects/ObjectExplorerPage"),
);
const ActionsPage = lazy(() => import("@/features/actions/ActionsPage"));
const WorkshopPage = lazy(() => import("@/features/workshop/WorkshopPage"));
const ThreadsPage = lazy(() => import("@/features/aip/threads/ThreadsPage"));
const LogicPage = lazy(() => import("@/features/aip/logic/LogicPage"));
const StudioPage = lazy(() => import("@/features/aip/studio/StudioPage"));
const AipPage = lazy(() => import("@/features/aip/AipPage"));
const ApprovalsPage = lazy(() => import("@/features/approvals/ApprovalsPage"));
const DeveloperConsolePage = lazy(
  () => import("@/features/developer/DeveloperConsolePage"),
);
const MarketplacePage = lazy(
  () => import("@/features/marketplace/MarketplacePage"),
);
const AnalyticsPage = lazy(() => import("@/features/analytics/AnalyticsPage"));
const OperationsPage = lazy(
  () => import("@/features/operations/OperationsPage"),
);
const SecurityPage = lazy(() => import("@/features/security/SecurityPage"));

export function App() {
  return (
    <BrowserAuthGate>
      <TooltipProvider delayDuration={300}>
        <BrowserRouter>
          <Routes>
            <Route path="book/mcp-bistro-seoul" element={<CustomerReservationPage />} />
            <Route path="apps/:applicationId" element={<BusinessSystemApplicationPage />} />
            <Route
              element={
                <SqlDraftProvider>
                  <AppShell />
                </SqlDraftProvider>
              }
            >
              <Route index element={<HomePage />} />
              <Route path="projects/:projectId/pilot/:slug" element={<PilotApplicationPage />} />
              <Route path="projects/*" element={<ProjectsPage />} />
              <Route
                path="data/connections/*"
                element={<DataConnectionPage />}
              />
              <Route path="datasets/*" element={<DatasetsPage />} />
              <Route path="pipelines/*" element={<PipelinesPage />} />
              <Route
                path="document-intelligence/*"
                element={<DocumentIntelligencePage />}
              />
              <Route path="lineage/*" element={<LineagePage />} />
              <Route path="sql-studio" element={<SqlStudioPage />} />
              <Route path="code/*" element={<CodeRepositoriesPage />} />
              <Route path="ontology/*" element={<OntologyPage />} />
              <Route path="objects/*" element={<ObjectExplorerPage />} />
              <Route path="actions/*" element={<ActionsPage />} />
              <Route path="workshop" element={<WorkshopPage />} />
              <Route path="workshop/:applicationId" element={<WorkshopPage />} />
              <Route path="workspace/agent-builder/:ref?" element={<StudioPage mode="agent" />} />
              <Route path="workspace/logic/:ref?" element={<LogicPage />} />
              <Route path="workspace/threads" element={<ThreadsPage />} />
              <Route path="workspace/chatbot-studio/:ref?" element={<StudioPage mode="chatbot" />} />
              <Route path="workspace/agent-manager/:ref?" element={<StudioPage mode="manager" />} />
              <Route path="workspace/agent-manager/:ref/sessions/:sessionId" element={<StudioPage mode="manager" />} />
              <Route path="aip/*" element={<AipPage />} />
              <Route path="approvals/*" element={<ApprovalsPage />} />
              <Route path="developer/*" element={<DeveloperConsolePage />} />
              <Route path="marketplace/*" element={<MarketplacePage />} />
              <Route path="analytics/*" element={<AnalyticsPage />} />
              <Route path="operations/*" element={<OperationsPage />} />
              <Route path="security/*" element={<SecurityPage />} />
            </Route>
          </Routes>
        </BrowserRouter>
        <Toaster position="bottom-right" />
      </TooltipProvider>
    </BrowserAuthGate>
  );
}

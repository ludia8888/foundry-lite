import { isStudio } from "@/lib/aip-paths";
import { lazy, Suspense, useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router";

import { LoadingState } from "@/components/shared/LoadingState";

import { CommandPalette } from "@/components/shell/CommandPalette";
import { IconRail } from "@/components/shell/IconRail";
import { NavSidebar } from "@/components/shell/NavSidebar";
import { createRecentVisit } from "@/components/shell/recent-visits";
import { ApplicationsPortal } from "./ApplicationsPortal";
import {
  portalEvent,
  manageEvent,
  NavigationContext,
  useNavigationModel,
} from "./application-pins";
import { ManageFavorites } from "./ManageFavorites";
import { TopBar } from "@/components/shell/TopBar";

const AssistPanel = lazy(() => import("@/features/aip/studio/AssistPanel"));

/** Global Navigation 앱 셸: 다크 아이콘 레일 + 확장 사이드바 + 상단 툴바 + 콘텐츠. */
export function AppShell() {
  const nav = useNavigationModel();
  return (
    <NavigationContext.Provider value={nav}>
      <WorkspaceShell />
    </NavigationContext.Provider>
  );
}

function WorkspaceShell() {
  const [assist, showAssist] = useState(false);
  function openAssist() {
    setIsSidebarOpen(false);
    setIsSearchOpen(false);
    setIsPortalOpen(false);
    manage(false);
    showAssist(true);
  }
  const [managing, manage] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isPortalOpen, setIsPortalOpen] = useState(false);
  useEffect(() => {
    function open() {
      manage(false);
      setIsSidebarOpen(false);
      setIsSearchOpen(false);
      setIsPortalOpen(true);
    }
    function favorites() {
      setIsSearchOpen(false);
      setIsSidebarOpen(false);
      setIsPortalOpen(false);
      manage(true);
    }
    window.addEventListener(portalEvent, open);
    window.addEventListener(manageEvent, favorites);
    return () => {
      window.removeEventListener(portalEvent, open);
      window.removeEventListener(manageEvent, favorites);
    };
  }, []);
  const { pathname, search } = useLocation();
  const isImmersiveBuilder =
    isStudio(pathname) ||
    pathname === "/pipelines" ||
    pathname.startsWith("/pipelines/") ||
    pathname === "/document-intelligence" ||
    pathname.startsWith("/document-intelligence/");
  const overlays = (
    <>
      {assist && (
        <Suspense fallback={null}>
          <AssistPanel
            onClose={() => showAssist(false)}
            immersive={isImmersiveBuilder}
          />
        </Suspense>
      )}
      {managing ? <ManageFavorites onClose={() => manage(false)} /> : null}
      {isPortalOpen && (
        <ApplicationsPortal onClose={() => setIsPortalOpen(false)} />
      )}
      <CommandPalette
        isOpen={isSearchOpen}
        onOpenChange={(open) => {
          setIsSearchOpen(open);
          if (open) {
            manage(false);
            setIsPortalOpen(false);
            setIsSidebarOpen(false);
          }
        }}
      />
    </>
  );
  useEffect(() => {
    createRecentVisit(pathname, search);
    setIsSidebarOpen(false);
  }, [pathname, search]);
  useEffect(() => {
    function toggle(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.repeat) return;
      if (
        event.key === "Escape" &&
        !isSearchOpen &&
        !document.querySelector("[role=dialog]")
      ) {
        if (!isSidebarOpen && assist) showAssist(false);
        setIsSidebarOpen(false);
      }
      if (
        (event.metaKey || event.ctrlKey) &&
        event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === "u" &&
        !document.querySelector("[role=dialog]")
      ) {
        event.preventDefault();
        if (!event.repeat) {
          if (assist) showAssist(false);
          else openAssist();
        }
        return;
      }
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "o"
      ) {
        event.preventDefault();
        setIsSearchOpen(false);
        setIsPortalOpen(false);
        manage(false);
        setIsSidebarOpen((value) => !value);
      }
    }
    document.addEventListener("keydown", toggle);
    return () => document.removeEventListener("keydown", toggle);
  }, [isSearchOpen, assist, isSidebarOpen]);

  const sidebar = (
    <NavSidebar
      onOpenAssist={openAssist}
      isOpen={isSidebarOpen}
      onClose={() => setIsSidebarOpen(false)}
      onOpenSearch={() => setIsSearchOpen(true)}
    />
  );

  if (isImmersiveBuilder) {
    return (
      <div className="h-full min-w-0 bg-background">
        {isSidebarOpen && (
          <div className="fixed inset-0 z-40 flex">
            <div className="flex h-full">{sidebar}</div>
            <button
              aria-label="탐색 메뉴 닫기"
              onClick={() => setIsSidebarOpen(false)}
              className="flex-1 bg-black/25"
            />
          </div>
        )}
        <main className="h-full min-h-0 overflow-hidden">
          <Suspense fallback={<LoadingState className="p-6" />}>
            <Outlet />
          </Suspense>
        </main>
        {overlays}
      </div>
    );
  }

  return (
    <div className="flex h-full">
      <IconRail
        assistOpen={assist}
        onAssist={() => (assist ? showAssist(false) : openAssist())}
        onToggleSidebar={() => setIsSidebarOpen((previous) => !previous)}
        onOpenSearch={() => setIsSearchOpen(true)}
      />
      {isSidebarOpen && (
        <div className="fixed inset-0 left-12 z-40 flex lg:static lg:z-auto">
          {sidebar}
          <button
            aria-label="탐색 메뉴 닫기"
            onClick={() => setIsSidebarOpen(false)}
            className="flex-1 bg-black/25 lg:hidden"
          />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onOpenSearch={() => setIsSearchOpen(true)} />
        <main className="min-h-0 flex-1 overflow-auto">
          <Suspense fallback={<LoadingState className="p-6" />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
      {overlays}
    </div>
  );
}

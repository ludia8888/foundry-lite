import { createContext, type ReactNode, useContext } from "react";

import type { useActionAccess } from "../../actions/lib/use-action-access";
import type { AppDefinition } from "../lib/app-model";

type WorkshopRuntimeContextValue = {
  access: ReturnType<typeof useActionAccess>;
  isPreview: boolean;
  applicationId: string | null;
  definition: AppDefinition;
};

const WorkshopRuntimeApplicationContext =
  createContext<WorkshopRuntimeContextValue | null>(null);

export function WorkshopRuntimeApplicationProvider({
  applicationId,
  definition,
  access,
  isPreview = false,
  children,
}: {
  applicationId: string | null;
  definition: AppDefinition;
  isPreview?: boolean;
  access: ReturnType<typeof useActionAccess>;
  children: ReactNode;
}) {
  return (
    <WorkshopRuntimeApplicationContext.Provider
      value={{ applicationId, definition, isPreview, access }}
    >
      {children}
    </WorkshopRuntimeApplicationContext.Provider>
  );
}

export function useWorkshopActionAccess() {
  const context = useContext(WorkshopRuntimeApplicationContext);
  if (!context) throw new Error("Workshop action context is missing");
  return context.access;
}

export function useWorkshopPreview(): boolean {
  return useContext(WorkshopRuntimeApplicationContext)?.isPreview ?? true;
}

export function useWorkshopRuntimeApplicationId(): string | null {
  return useContext(WorkshopRuntimeApplicationContext)?.applicationId ?? null;
}

export function useWorkshopRuntimeDefinition(): AppDefinition {
  const value = useContext(WorkshopRuntimeApplicationContext);
  if (!value) throw new Error("Workshop runtime definition context is missing");
  return value.definition;
}

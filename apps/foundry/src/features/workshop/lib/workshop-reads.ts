import { useMemo } from "react";
import {
  useFoundryLiteClient,
  useFoundryLiteOntologyWorkspaceShell,
} from "@foundry-lite/sdk/react";

/** Coalesce concurrent GETs within one mounted screen. Nothing is retained
 * once the request settles, including failures and access denials. */
export function shareRead<T>(request: () => Promise<T>) {
  let pending: Promise<T> | undefined;
  return () => {
    pending ??= request().finally(() => {
      pending = undefined;
    });
    return pending;
  };
}

export function useWorkshopCatalog(sourceRef: string, published: boolean) {
  const client = useFoundryLiteClient();
  const scoped = useMemo(
    () => ({
      ontology: {
        ...client.ontology,
        catalog: shareRead(() => client.ontology.catalog()),
      },
    }),
    [client, sourceRef, published],
  );
  return useFoundryLiteOntologyWorkspaceShell(scoped, {
    key: ["workshop", "catalog", sourceRef, published],
  });
}

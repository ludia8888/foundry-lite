import { createContext } from "react";

// A Union is positional. Its preview follows the same reference schema as the
// comparison pane, but only for fields already visible in the returned sample.
export const PreviewColumnOrder = createContext<
  readonly { name: string }[] | undefined
>(undefined);

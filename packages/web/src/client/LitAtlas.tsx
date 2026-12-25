import type { ComponentProps } from "react";
import { RadialAtlas } from "../radial-atlas/radial-atlas";
import type { RadialAtlasNode } from "../radial-atlas/types";
import { useLight } from "./light";

/** RadialAtlas that lights the nodes hovered in the sidebar. */
export function LitAtlas<N extends RadialAtlasNode>(
  { held, heldFrom, ...props }: ComponentProps<typeof RadialAtlas<N>> & {
    /** Nodes that stay lit while nothing in the sidebar is hovered */
    held: readonly string[];
    /** The name of the open signal that touches them */
    heldFrom?: string | null;
  },
) {
  const { ids } = useLight();
  return <RadialAtlas {...props} litSlugs={ids.length > 0 ? ids : held} litFrom={ids.length > 0 ? null : heldFrom} />;
}

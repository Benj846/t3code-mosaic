// Mosaic: the element a Board pin is drawn from.
import { expandRows } from "@t3tools/genui/express";
import type { Pin } from "@t3tools/genui/state";

import type { ElementNode } from "./parser.ts";

/**
 * A pin's props as a node to render. A refresh on the server merges the command's output into the
 * stored props as it printed it, often with positional rows (`["mon", 12]`), which the parser would
 * have expanded in a reply. Expand them here too, or a chart loses its labels. The pin is not changed.
 */
export function pinNode(pin: Pin): ElementNode {
  const props = { ...pin.props };
  expandRows(pin.name, props);
  return {
    type: "element",
    name: pin.name,
    props,
    children: [],
    streaming: false,
    pending: false,
    ...(pin.raw === undefined ? {} : { raw: pin.raw }),
  };
}

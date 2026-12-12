// @ts-nocheck -- ported from Mosaic, which is not built with noUncheckedIndexedAccess; strict typing is a follow-up.
import { CATALOG_NAMES } from "@t3tools/genui/catalog";

const TAG = new RegExp(`<(${[...CATALOG_NAMES].join("|")})(?=[\\s/>])`);

/** True when a reply contains at least one GenUI component tag; plain replies keep T3's markdown. */
export function hasGenUI(text: string): boolean {
  return TAG.test(text);
}

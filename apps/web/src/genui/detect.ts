import { CATALOG_NAMES } from "@t3tools/genui/catalog";

const TAG = new RegExp(`<(${[...CATALOG_NAMES].join("|")})(?=[\\s/>])`);
const OPENING = /<([A-Z][A-Za-z0-9]+)(?=[\s/>])/g;

/** True when a reply contains at least one component tag; plain replies keep T3's markdown. */
export function hasGenUI(
  text: string,
  custom: ReadonlyArray<{ readonly name: string }> = [],
): boolean {
  if (TAG.test(text)) return true;
  if (custom.length === 0) return false;
  for (const [, name] of text.matchAll(OPENING))
    if (custom.some((component) => component.name === name)) return true;
  return false;
}

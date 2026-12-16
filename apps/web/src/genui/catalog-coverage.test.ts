import { describe, expect, it } from "vite-plus/test";
import { CATALOG } from "@t3tools/genui/catalog";
import { REGISTRY } from "./registry";
import { SAMPLES } from "./samplesTestFixtures";

// Children that only exist inside a parent (Tab, Step, Option, ...) render via Orphan.
const childOnly = new Set(CATALOG.filter((c) => c.childOf).map((c) => c.name));

describe("catalog coverage", () => {
  it("every top-level catalog component has a renderer", () => {
    const missing = CATALOG.map((c) => c.name).filter((n) => !childOnly.has(n) && !REGISTRY[n]);
    expect(missing).toEqual([]);
  });

  it("every top-level catalog component has at least one sample", () => {
    const missing = CATALOG.map((c) => c.name).filter(
      (n) => !childOnly.has(n) && !SAMPLES[n]?.length,
    );
    expect(missing).toEqual([]);
  });
});

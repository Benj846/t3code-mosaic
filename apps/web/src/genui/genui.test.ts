import { describe, expect, it } from "vite-plus/test";
import { hasGenUI } from "./detect";
import { parseGenUI } from "./parser";

describe("GenUI detection", () => {
  it("sees a component tag in a reply", () => {
    expect(
      hasGenUI('Suite passes.\n<Stat label="Tests" value="212 passing" tone="success" />'),
    ).toBe(true);
  });

  it("leaves plain markdown and HTML-looking text alone", () => {
    expect(hasGenUI("Use `<div>` and **bold**, see <strong>this</strong>.")).toBe(false);
    expect(hasGenUI("<Foo bar />")).toBe(false);
  });
});

describe("GenUI parser", () => {
  it("turns a component tag into an element node", () => {
    const nodes = parseGenUI('<Stat label="Tests" value="212 passing" tone="success" />');
    const stat = nodes.find((n) => n.type === "element");
    expect(stat && stat.type === "element" && stat.name).toBe("Stat");
  });
});

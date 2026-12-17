import type { Pin } from "@t3tools/genui/state";
import { describe, expect, it } from "vite-plus/test";

import { pinNode } from "./pinNode";

const pin = (props: Record<string, unknown>): Pin => ({
  id: "p1",
  title: "Signups",
  cwd: "/tmp/proj",
  name: "Chart",
  props,
  source: "node signups.js",
  updatedAt: 0,
});

describe("Board pin node", () => {
  it("keeps a chart's row labels after a refresh stored positional rows", () => {
    // What the server keeps after refreshPin merges a command's {"data": [...]} into the pin.
    const refreshed = pin({
      title: "Signups",
      data: [
        ["mon", 12],
        ["tue", 19],
        ["wed", 31],
        ["thu", 44],
      ],
    });
    expect(pinNode(refreshed).props.data).toEqual([
      { label: "mon", value: 12 },
      { label: "tue", value: 19 },
      { label: "wed", value: 31 },
      { label: "thu", value: 44 },
    ]);
  });

  it("leaves rows that are already records as they are", () => {
    const data = [{ label: "mon", value: 12 }];
    expect(pinNode(pin({ data })).props.data).toEqual(data);
  });

  it("does not change the stored pin", () => {
    const stored = pin({ data: [["mon", 12]] });
    pinNode(stored);
    expect(stored.props.data).toEqual([["mon", 12]]);
  });
});

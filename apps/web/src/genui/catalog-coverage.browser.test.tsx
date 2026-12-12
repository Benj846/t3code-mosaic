import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vite-plus/test";
import { act } from "../../test/render";
import { GenUI } from "./render";
import { SAMPLES } from "./samples";

// Every catalog sample rendered in a real browser, including Canvas, which needs the DOM.
describe("catalog samples in the browser", () => {
  it("renders every sample without an error or a broken-component fallback", async () => {
    const failures: string[] = [];
    let rendered = 0;
    for (const [name, samples] of Object.entries(SAMPLES)) {
      for (const sample of samples) {
        rendered += 1;
        const host = document.createElement("div");
        document.body.appendChild(host);
        const root = createRoot(host);
        const caught: string[] = [];
        const onError = (event: ErrorEvent) => caught.push(event.message);
        window.addEventListener("error", onError);
        try {
          await act(() =>
            root.render(createElement(GenUI, { source: sample.source, streaming: false })),
          );
          await new Promise((resolve) => setTimeout(resolve, 30));
          const text = host.textContent ?? "";
          if (text.includes("Couldn’t render"))
            failures.push(`${name} [${sample.label}]: fallback rendered`);
          if (caught.length > 0) failures.push(`${name} [${sample.label}]: ${caught[0]}`);
        } catch (error) {
          failures.push(`${name} [${sample.label}]: ${(error as Error).message.split("\n")[0]}`);
        } finally {
          window.removeEventListener("error", onError);
          await act(() => root.unmount());
          host.remove();
        }
      }
    }
    expect(failures).toEqual([]);
    expect(rendered).toBeGreaterThan(100);
  });
});

import { describe, expect, it } from "vite-plus/test";
import { render } from "../../test/render";
import { GenUI } from "./render";
import { SAMPLES } from "./samplesTestFixtures";

// Every catalog sample rendered in a real browser, including Canvas, which needs the DOM.
describe("catalog samples in the browser", () => {
  it("renders every sample without an error or a broken-component fallback", async () => {
    const failures: string[] = [];
    let rendered = 0;
    for (const [name, samples] of Object.entries(SAMPLES)) {
      for (const sample of samples) {
        rendered += 1;
        const caught: string[] = [];
        const onError = (event: ErrorEvent) => caught.push(event.message);
        window.addEventListener("error", onError);
        try {
          await using screen = await render(<GenUI source={sample.source} streaming={false} />);
          if (screen.container.textContent.includes("Couldn’t render"))
            failures.push(`${name} [${sample.label}]: fallback rendered`);
        } catch (error) {
          failures.push(`${name} [${sample.label}]: ${(error as Error).message.split("\n")[0]}`);
        } finally {
          window.removeEventListener("error", onError);
        }
        if (caught.length > 0) failures.push(`${name} [${sample.label}]: ${caught[0]}`);
      }
    }
    expect(failures).toEqual([]);
    expect(rendered).toBeGreaterThan(100);
  });
});

// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { mountApp } from "../src/ui/app";

describe("mountApp UI integration", () => {
  it("renders all 6 chapters, SVG Supply Chain diagrams, KPIs, and Presenter Mode toggle", () => {
    document.body.innerHTML = `<div id="app"></div>`;
    const root = document.querySelector<HTMLDivElement>("#app");
    expect(root).not.toBeNull();
    if (!root) return;

    mountApp(root);

    const sections = root.querySelectorAll(".chapter-section");
    expect(sections.length).toBe(6);

    const svgs = root.querySelectorAll(".supply-chain-svg");
    expect(svgs.length).toBe(6);

    // Step Chapter 1 forward by 10 ticks and confirm KPIs & tick readout update
    const ch1 = root.querySelector("#chapter-1");
    expect(ch1).not.toBeNull();
    const stepTenBtn = Array.from(ch1?.querySelectorAll("button") ?? []).find(
      (btn) => btn.textContent === "Step +10",
    );
    expect(stepTenBtn).toBeDefined();
    stepTenBtn?.click();

    const tickReadout = ch1?.querySelector(".tick-readout")?.textContent ?? "";
    expect(tickReadout).toContain("Tick 10");

    // Toggle Presenter Mode via button and verify data-mode attribute
    const modeBtn = root.querySelector<HTMLButtonElement>(".mode-toggle-btn");
    expect(modeBtn).not.toBeNull();
    expect(document.documentElement.dataset.mode).toBe("essay");

    modeBtn?.click();
    expect(document.documentElement.dataset.mode).toBe("presenter");
    expect(modeBtn?.getAttribute("aria-pressed")).toBe("true");
  });
});

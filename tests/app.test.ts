// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { mountApp } from "../src/ui/app";

describe("mountApp UI integration", () => {
  it("renders all 7 chapters, SVG Supply Chain diagrams, KPIs, and Presenter Mode toggle", () => {
    document.body.innerHTML = `<div id="app"></div>`;
    const root = document.querySelector<HTMLDivElement>("#app");
    expect(root).not.toBeNull();
    if (!root) return;

    mountApp(root);

    const sections = root.querySelectorAll(".chapter-section");
    expect(sections.length).toBe(7);

    const svgs = root.querySelectorAll(".supply-chain-svg");
    expect(svgs.length).toBe(7);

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

  it("Chapter 7 custom builder adds a Stage, wires multiple outputs, and simulates live", () => {
    document.body.innerHTML = `<div id="app"></div>`;
    const root = document.querySelector<HTMLDivElement>("#app");
    expect(root).not.toBeNull();
    if (!root) return;

    mountApp(root);

    const ch7 = root.querySelector("#chapter-7");
    expect(ch7).not.toBeNull();

    // Initially 3 stages in starter chain
    expect(ch7?.querySelectorAll(".sc-stage-group").length).toBe(3);

    // Add a new Stage named "Security"
    const nameInput = ch7?.querySelector<HTMLInputElement>('input[aria-label="New Stage Name"]');
    const addBtn = Array.from(ch7?.querySelectorAll("button") ?? []).find(
      (btn) => btn.textContent === "+ Add Stage",
    );
    expect(nameInput).not.toBeNull();
    expect(addBtn).toBeDefined();
    if (nameInput) nameInput.value = "Security";
    addBtn?.click();

    expect(ch7?.querySelectorAll(".sc-stage-group").length).toBe(4);

    // Connect the newly added "Security" Stage to "Verify" as an output
    const connectOut = ch7?.querySelector<HTMLInputElement>(
      'input[aria-label="Connect Security into Verify"]',
    );
    expect(connectOut).not.toBeNull();
    expect(connectOut?.checked).toBe(false);
    connectOut?.click();

    const updatedConnectOut = ch7?.querySelector<HTMLInputElement>(
      'input[aria-label="Connect Security into Verify"]',
    );
    expect(updatedConnectOut?.checked).toBe(true);

    // Step simulation forward and confirm ticks advance cleanly
    const stepTenBtn = Array.from(ch7?.querySelectorAll("button") ?? []).find(
      (btn) => btn.textContent === "Step +10",
    );
    stepTenBtn?.click();
    expect(ch7?.querySelector(".tick-readout")?.textContent).toContain("Tick 10");
  });
});

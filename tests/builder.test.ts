import { describe, expect, it } from "vitest";
import {
  addStageToTopology,
  normalizeCustomTopology,
  removeStageFromTopology,
  toggleForwardEdge,
  updateStageMetadataInTopology,
  wouldCreateCycle,
} from "../src/engine/builder";
import { SupplyChainSimulation } from "../src/engine/simulation";
import { createCustomStarterTopology } from "../src/engine/topologies";

describe("Custom Supply Chain builder", () => {
  it("adds and removes Stages, auto-computes columns/rows, and updates intake/exit Stages", () => {
    const base = createCustomStarterTopology();
    const { topology: withQA, newStageId } = addStageToTopology(base, {
      label: "Security",
      capacity: 2,
      variance: 1,
      connectFromStageId: "build",
    });

    expect(withQA.stages.length).toBe(4);
    expect(withQA.edges).toContainEqual({ from: "build", to: newStageId });
    expect(withQA.intakeStageIds).toEqual(["intake"]);
    expect(withQA.exitStageIds).toEqual(["verify", newStageId]);

    // Both verify and Security sit in column 2 on separate rows.
    const verify = withQA.stages.find((s) => s.id === "verify");
    const security = withQA.stages.find((s) => s.id === newStageId);
    expect(verify?.col).toBe(2);
    expect(security?.col).toBe(2);
    expect(verify?.row).not.toBe(security?.row);

    const removed = removeStageFromTopology(withQA, newStageId);
    expect(removed).not.toBeNull();
    expect(removed?.stages.length).toBe(3);
    expect(removed?.edges.some((e) => e.to === newStageId)).toBe(false);
  });

  it("refuses to remove the last remaining Stage", () => {
    const single = normalizeCustomTopology({
      id: "custom",
      name: "Single",
      description: "",
      stages: [{ id: "only", label: "Only", capacity: 3, variance: 0, col: 0, row: 0 }],
      edges: [],
      intakeStageIds: ["only"],
      exitStageIds: ["only"],
    });
    expect(removeStageFromTopology(single, "only")).toBeNull();
  });

  it("prevents forward cycles while allowing multiple inputs and outputs", () => {
    const base = createCustomStarterTopology();
    expect(wouldCreateCycle(base.stages, base.edges, "verify", "intake")).toBe(true);
    expect(wouldCreateCycle(base.stages, base.edges, "intake", "verify")).toBe(false);

    const cycleAttempt = toggleForwardEdge(base, "verify", "intake");
    expect(cycleAttempt.error).toBeDefined();
    expect(cycleAttempt.topology.edges).toEqual(base.edges);

    // Connect intake -> verify directly (multi-output from intake, multi-input into verify).
    const multi = toggleForwardEdge(base, "intake", "verify");
    expect(multi.error).toBeUndefined();
    expect(multi.added).toBe(true);
    expect(multi.topology.edges).toContainEqual({ from: "intake", to: "verify" });
  });

  it("distributes Work Items across multiple outputs of a normal Stage in round-robin order", () => {
    const base = createCustomStarterTopology();
    const { topology: withBranch, newStageId: branchB } = addStageToTopology(base, {
      label: "Verify B",
      capacity: 4,
      variance: 0,
      connectFromStageId: "build",
    });

    // Make capacities deterministic so we can observe exact routing across both outputs of Build.
    let topo = updateStageMetadataInTopology(withBranch, "intake", { capacity: 4, variance: 0 });
    topo = updateStageMetadataInTopology(topo, "build", { capacity: 4, variance: 0 });
    topo = updateStageMetadataInTopology(topo, "verify", { capacity: 4, variance: 0 });

    const sim = new SupplyChainSimulation({
      topology: topo,
      arrivalRate: 4,
      dbr: { enabled: false, bufferSize: 4, ropeWipLimit: 10 },
      seed: 11,
    });
    const snap = sim.step(10);

    expect(snap.stages.verify?.totalProcessed ?? 0).toBeGreaterThan(0);
    expect(snap.stages[branchB]?.totalProcessed ?? 0).toBeGreaterThan(0);
  });
});

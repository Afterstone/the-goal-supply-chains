import { describe, expect, it } from "vitest";
import { SupplyChainSimulation } from "../src/engine/simulation";
import {
  createCombinedOrgTopology,
  createFanInAssemblyTopology,
  createFiveStageTopology,
  createSharedConstraintTopology,
  createTwoStageTopology,
} from "../src/engine/topologies";

describe("SupplyChainSimulation — Theory of Constraints invariants", () => {
  it("replays identically for the same seed and diverges on re-roll", () => {
    const topo = createFiveStageTopology();
    const simA = new SupplyChainSimulation({
      topology: topo,
      arrivalRate: 3,
      dbr: { enabled: false, bufferSize: 4, ropeWipLimit: 8 },
      seed: 1337,
    });
    const simB = new SupplyChainSimulation({
      topology: topo,
      arrivalRate: 3,
      dbr: { enabled: false, bufferSize: 4, ropeWipLimit: 8 },
      seed: 1337,
    });

    const snapA = simA.step(40);
    const snapB = simB.step(40);
    expect(snapA.history).toEqual(snapB.history);
    expect(snapA.totalCompleted).toBe(snapB.totalCompleted);

    const rerolled = simB.rerollSeed();
    expect(rerolled.tick).toBe(0);
    expect(rerolled.config.seed).not.toBe(1337);
  });

  it("Chapter 1: balanced deterministic chain has stable minimal Queue, while variance creates Queues", () => {
    const deterministic = new SupplyChainSimulation({
      topology: createTwoStageTopology(),
      arrivalRate: 3,
      dbr: { enabled: false, bufferSize: 3, ropeWipLimit: 6 },
      seed: 42,
    });
    const detSnap = deterministic.step(60);
    expect(detSnap.metrics.wip).toBeLessThanOrEqual(6);
    expect(detSnap.metrics.throughput).toBeCloseTo(3, 1);

    const noisyTopology = createTwoStageTopology();
    for (const stage of noisyTopology.stages) {
      stage.variance = 2;
    }
    const noisy = new SupplyChainSimulation({
      topology: noisyTopology,
      arrivalRate: 3,
      dbr: { enabled: false, bufferSize: 3, ropeWipLimit: 6 },
      seed: 42,
    });
    const noisySnap = noisy.step(60);

    // Statistical fluctuations with dependent events inflate WIP / Queues and lower Throughput.
    expect(noisySnap.metrics.wip).toBeGreaterThan(detSnap.metrics.wip);
    expect(noisySnap.metrics.leadTime).toBeGreaterThan(detSnap.metrics.leadTime);
  });

  it("Chapter 2: locally speeding up a non-Constraint inflates WIP without increasing Throughput", () => {
    const baseline = new SupplyChainSimulation({
      topology: createFiveStageTopology(),
      arrivalRate: 3,
      dbr: { enabled: false, bufferSize: 4, ropeWipLimit: 10 },
      seed: 101,
    });
    const baseSnap = baseline.step(80);
    expect(baseSnap.constraintStageId).toBe("review");

    const localOptTopology = createFiveStageTopology();
    const spec = localOptTopology.stages.find((s) => s.id === "spec");
    const code = localOptTopology.stages.find((s) => s.id === "code");
    if (spec) spec.capacity = 8;
    if (code) code.capacity = 8;

    const localOpt = new SupplyChainSimulation({
      topology: localOptTopology,
      arrivalRate: 6,
      dbr: { enabled: false, bufferSize: 4, ropeWipLimit: 10 },
      seed: 101,
    });
    const optSnap = localOpt.step(80);

    // Throughput remains bound by Review (nominal 2/tick), while WIP and Queue ahead of Review explode.
    expect(optSnap.metrics.throughput).toBeLessThanOrEqual(2.5);
    expect(optSnap.metrics.wip).toBeGreaterThan(baseSnap.metrics.wip * 2);
    expect(optSnap.stages.review?.queue.length ?? 0).toBeGreaterThan(
      baseSnap.stages.review?.queue.length ?? 0,
    );
  });

  it("Chapter 3: Drum-Buffer-Rope slashes WIP and Lead Time while preserving Throughput", () => {
    const pushSim = new SupplyChainSimulation({
      topology: createFiveStageTopology(),
      arrivalRate: 4,
      dbr: { enabled: false, bufferSize: 4, ropeWipLimit: 8 },
      seed: 202,
    });
    const pushSnap = pushSim.step(100);

    const dbrSim = new SupplyChainSimulation({
      topology: createFiveStageTopology(),
      arrivalRate: 4,
      dbr: { enabled: true, bufferSize: 4, ropeWipLimit: 8 },
      seed: 202,
    });
    const dbrSnap = dbrSim.step(100);

    expect(dbrSnap.metrics.wip).toBeLessThan(pushSnap.metrics.wip * 0.25);
    expect(dbrSnap.metrics.leadTime).toBeLessThan(pushSnap.metrics.leadTime * 0.5);
    expect(dbrSnap.metrics.throughput).toBeGreaterThanOrEqual(pushSnap.metrics.throughput * 0.85);
    expect(dbrSnap.intakeBacklog).toBeGreaterThan(0);
  });

  it("Chapter 4: elevating the Constraint increases Throughput and shifts the Constraint to a new Stage", () => {
    const sim = new SupplyChainSimulation({
      topology: createFiveStageTopology(),
      arrivalRate: 5,
      dbr: { enabled: true, bufferSize: 5, ropeWipLimit: 12 },
      seed: 303,
    });
    const before = sim.step(60);
    expect(before.constraintStageId).toBe("review");

    // Elevate Review well above Spec/Code/Test (capacity 4) so the Constraint moves.
    sim.updateStage("review", { capacity: 6 });
    const after = sim.step(60);
    expect(after.constraintStageId).not.toBe("review");
    expect(after.metrics.throughput).toBeGreaterThan(before.metrics.throughput);
  });

  it("Chapter 5a: Shared Constraint creates contention across multiple upstream branches", () => {
    const sim = new SupplyChainSimulation({
      topology: createSharedConstraintTopology(),
      arrivalRate: 6,
      dbr: { enabled: false, bufferSize: 4, ropeWipLimit: 10 },
      seed: 404,
    });
    const snap = sim.step(60);
    expect(snap.constraintStageId).toBe("shared-review");
    expect(snap.stages["shared-review"]?.queue.length ?? 0).toBeGreaterThan(20);
  });

  it("Chapter 5b: Fan-In Assembly counts split siblings as 1 logical Work Item and synchronizes them", () => {
    const sim = new SupplyChainSimulation({
      topology: createFanInAssemblyTopology(),
      arrivalRate: 3,
      dbr: { enabled: true, bufferSize: 4, ropeWipLimit: 8 },
      seed: 505,
    });
    const snap = sim.step(60);

    // Backend has capacity 2 while Frontend has capacity 4, so Frontend items wait in Fan-In staging.
    const stagingFamilies = Object.keys(snap.stages.integrate?.stagingByFamily ?? {}).length;
    expect(stagingFamilies).toBeGreaterThan(0);
    // Logical WIP stays bounded by the Rope limit even though items split into 2 children.
    expect(snap.metrics.wip).toBeLessThanOrEqual(9);
    expect(snap.totalCompleted).toBeGreaterThan(0);
  });

  it("Chapter 5c: Rework cycles items backward, amplifies Queue load, and lowers net Throughput", () => {
    const cleanTopo = createCombinedOrgTopology();
    const releaseClean = cleanTopo.stages.find((s) => s.id === "release");
    if (releaseClean) releaseClean.reworkProbability = 0;

    const cleanSim = new SupplyChainSimulation({
      topology: cleanTopo,
      arrivalRate: 3,
      dbr: { enabled: true, bufferSize: 4, ropeWipLimit: 10 },
      seed: 606,
    });
    const cleanSnap = cleanSim.step(120);

    const reworkTopo = createCombinedOrgTopology();
    const releaseRework = reworkTopo.stages.find((s) => s.id === "release");
    if (releaseRework) releaseRework.reworkProbability = 0.35;

    const reworkSim = new SupplyChainSimulation({
      topology: reworkTopo,
      arrivalRate: 3,
      dbr: { enabled: true, bufferSize: 4, ropeWipLimit: 10 },
      seed: 606,
    });
    const reworkSnap = reworkSim.step(120);

    expect(reworkSnap.totalReworked).toBeGreaterThan(10);
    expect(reworkSnap.totalCompleted).toBeLessThan(cleanSnap.totalCompleted);
    expect(reworkSnap.metrics.leadTime).toBeGreaterThan(cleanSnap.metrics.leadTime);
  });
});

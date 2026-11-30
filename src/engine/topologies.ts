import type { SupplyChainTopology } from "./types";

export type TopologyId =
  | "two-stage"
  | "five-stage"
  | "shared-constraint"
  | "fan-in-assembly"
  | "combined-org";

export function createTwoStageTopology(): SupplyChainTopology {
  return {
    id: "two-stage",
    name: "Two-Stage Chain",
    description: "Build → Verify: two dependent Stages with identical average capacity.",
    stages: [
      { id: "build", label: "Build", capacity: 3, variance: 0, col: 0, row: 0 },
      { id: "verify", label: "Verify", capacity: 3, variance: 0, col: 1, row: 0 },
    ],
    edges: [{ from: "build", to: "verify" }],
    intakeStageIds: ["build"],
    exitStageIds: ["verify"],
  };
}

export function createFiveStageTopology(): SupplyChainTopology {
  return {
    id: "five-stage",
    name: "Five-Stage Delivery Chain",
    description: "Spec → Code → Review → Test → Deploy with Review as the initial Constraint.",
    stages: [
      { id: "spec", label: "Spec", capacity: 4, variance: 1, col: 0, row: 0 },
      { id: "code", label: "Code", capacity: 4, variance: 1, col: 1, row: 0 },
      { id: "review", label: "Review", capacity: 2, variance: 1, col: 2, row: 0 },
      { id: "test", label: "Test", capacity: 4, variance: 1, col: 3, row: 0 },
      { id: "deploy", label: "Deploy", capacity: 5, variance: 1, col: 4, row: 0 },
    ],
    edges: [
      { from: "spec", to: "code" },
      { from: "code", to: "review" },
      { from: "review", to: "test" },
      { from: "test", to: "deploy" },
    ],
    intakeStageIds: ["spec"],
    exitStageIds: ["deploy"],
  };
}

export function createSharedConstraintTopology(): SupplyChainTopology {
  return {
    id: "shared-constraint",
    name: "Shared Constraint",
    description:
      "Three independent product teams competing for a single Shared Review / Security Stage.",
    stages: [
      { id: "frontend", label: "Frontend", capacity: 3, variance: 1, col: 0, row: 0 },
      { id: "backend", label: "Backend", capacity: 3, variance: 1, col: 0, row: 1 },
      { id: "platform", label: "Platform", capacity: 3, variance: 1, col: 0, row: 2 },
      {
        id: "shared-review",
        label: "Shared Review",
        capacity: 4,
        variance: 1,
        col: 1,
        row: 1,
      },
      { id: "release", label: "Release", capacity: 6, variance: 1, col: 2, row: 1 },
    ],
    edges: [
      { from: "frontend", to: "shared-review" },
      { from: "backend", to: "shared-review" },
      { from: "platform", to: "shared-review" },
      { from: "shared-review", to: "release" },
    ],
    intakeStageIds: ["frontend", "backend", "platform"],
    exitStageIds: ["release"],
  };
}

export function createFanInAssemblyTopology(): SupplyChainTopology {
  return {
    id: "fan-in-assembly",
    name: "Fan-In Assembly",
    description:
      "Features split across Frontend and Backend streams and wait at Fan-In Integration.",
    stages: [
      {
        id: "design",
        label: "Design Split",
        capacity: 4,
        variance: 1,
        col: 0,
        row: 1,
        kind: "split",
      },
      { id: "fe-build", label: "Frontend", capacity: 4, variance: 1, col: 1, row: 0 },
      { id: "be-build", label: "Backend", capacity: 2, variance: 1, col: 1, row: 2 },
      {
        id: "integrate",
        label: "Fan-In Integration",
        capacity: 4,
        variance: 1,
        col: 2,
        row: 1,
        kind: "fan-in",
      },
      {
        id: "release",
        label: "Release",
        capacity: 5,
        variance: 1,
        col: 3,
        row: 1,
        reworkProbability: 0,
        reworkTargetId: "design",
      },
    ],
    edges: [
      { from: "design", to: "fe-build" },
      { from: "design", to: "be-build" },
      { from: "fe-build", to: "integrate" },
      { from: "be-build", to: "integrate" },
      { from: "integrate", to: "release" },
    ],
    intakeStageIds: ["design"],
    exitStageIds: ["release"],
  };
}

export function createCombinedOrgTopology(): SupplyChainTopology {
  return {
    id: "combined-org",
    name: "Combined Org (Shared + Fan-In + Rework)",
    description:
      "Multi-branch delivery with a Shared Review Constraint, Fan-In Integration, and backward Rework.",
    stages: [
      {
        id: "intake-split",
        label: "Feature Split",
        capacity: 4,
        variance: 1,
        col: 0,
        row: 1,
        kind: "split",
      },
      { id: "frontend", label: "Frontend", capacity: 4, variance: 1, col: 1, row: 0 },
      { id: "backend", label: "Backend", capacity: 3, variance: 1, col: 1, row: 1 },
      { id: "platform", label: "Platform", capacity: 3, variance: 1, col: 1, row: 2 },
      {
        id: "shared-review",
        label: "Shared Review",
        capacity: 5,
        variance: 1,
        col: 2,
        row: 1,
      },
      {
        id: "fan-in",
        label: "Fan-In Integration",
        capacity: 4,
        variance: 1,
        col: 3,
        row: 1,
        kind: "fan-in",
      },
      {
        id: "release",
        label: "Release & Verify",
        capacity: 5,
        variance: 1,
        col: 4,
        row: 1,
        reworkProbability: 0.2,
        reworkTargetId: "shared-review",
      },
    ],
    edges: [
      { from: "intake-split", to: "frontend" },
      { from: "intake-split", to: "backend" },
      { from: "intake-split", to: "platform" },
      { from: "frontend", to: "shared-review" },
      { from: "backend", to: "shared-review" },
      { from: "platform", to: "shared-review" },
      { from: "shared-review", to: "fan-in" },
      { from: "fan-in", to: "release" },
    ],
    intakeStageIds: ["intake-split"],
    exitStageIds: ["release"],
  };
}

export function createCustomStarterTopology(): SupplyChainTopology {
  return {
    id: "custom-supply-chain",
    name: "Custom Supply Chain",
    description:
      "Start with a simple chain and add Stages, parallel branches, Fan-In Assembly, or Rework loops.",
    stages: [
      { id: "intake", label: "Intake", capacity: 4, variance: 1, col: 0, row: 0, kind: "normal" },
      { id: "build", label: "Build", capacity: 3, variance: 1, col: 1, row: 0, kind: "normal" },
      { id: "verify", label: "Verify", capacity: 4, variance: 1, col: 2, row: 0, kind: "normal" },
    ],
    edges: [
      { from: "intake", to: "build" },
      { from: "build", to: "verify" },
    ],
    intakeStageIds: ["intake"],
    exitStageIds: ["verify"],
  };
}

export const TOPOLOGY_BUILDERS: Record<TopologyId, () => SupplyChainTopology> = {
  "two-stage": createTwoStageTopology,
  "five-stage": createFiveStageTopology,
  "shared-constraint": createSharedConstraintTopology,
  "fan-in-assembly": createFanInAssemblyTopology,
  "combined-org": createCombinedOrgTopology,
};

export function cloneTopology(topology: SupplyChainTopology): SupplyChainTopology {
  return {
    ...topology,
    stages: topology.stages.map((stage) => ({ ...stage })),
    edges: topology.edges.map((edge) => ({ ...edge })),
    intakeStageIds: [...topology.intakeStageIds],
    exitStageIds: [...topology.exitStageIds],
    ...(topology.intakeWeights ? { intakeWeights: { ...topology.intakeWeights } } : {}),
  };
}

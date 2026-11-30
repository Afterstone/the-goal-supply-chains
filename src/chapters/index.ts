import {
  cloneTopology,
  createCombinedOrgTopology,
  createCustomStarterTopology,
  createFanInAssemblyTopology,
  createFiveStageTopology,
  createSharedConstraintTopology,
  createTwoStageTopology,
  TOPOLOGY_BUILDERS,
  type TopologyId,
} from "../engine/topologies";
import type { DbrConfig, SimulationConfig, StageConfig } from "../engine/types";

export interface ScenarioPreset {
  id: string;
  label: string;
  description: string;
  apply: () => SimulationConfig;
}

export interface ChapterControlFlags {
  varianceSlider?: boolean;
  arrivalRate?: boolean;
  stageCapacitySliders?: boolean;
  elevateConstraint?: boolean;
  dbrControls?: boolean;
  topologySwitch?: TopologyId[];
  reworkSlider?: boolean;
  clickableStageEditor?: boolean;
  customSupplyChainBuilder?: boolean;
  shareUrl?: boolean;
}

export interface ChapterDefinition {
  id: string;
  number: number;
  title: string;
  subtitle: string;
  narrative: string[];
  presenterTakeaways: string[];
  controls: ChapterControlFlags;
  presets: ScenarioPreset[];
  defaultPresetId: string;
}

function patchStages(
  stages: StageConfig[],
  patches: Record<string, Partial<StageConfig>>,
): StageConfig[] {
  return stages.map((stage) => {
    const patch = patches[stage.id];
    return patch ? { ...stage, ...patch } : { ...stage };
  });
}

function makeConfig(
  topologyId: TopologyId,
  options: {
    arrivalRate: number;
    dbr?: Partial<DbrConfig>;
    seed?: number;
    stagePatches?: Record<string, Partial<StageConfig>>;
  },
): SimulationConfig {
  const topology = cloneTopology(TOPOLOGY_BUILDERS[topologyId]());
  if (options.stagePatches) {
    topology.stages = patchStages(topology.stages, options.stagePatches);
  }
  return {
    topology,
    arrivalRate: options.arrivalRate,
    dbr: {
      enabled: options.dbr?.enabled ?? false,
      bufferSize: options.dbr?.bufferSize ?? 4,
      ropeWipLimit: options.dbr?.ropeWipLimit ?? 8,
    },
    seed: options.seed ?? 42,
  };
}

export const CHAPTERS: ChapterDefinition[] = [
  {
    id: "two-steps-illusion-of-balance",
    number: 1,
    title: "Two Steps & The Illusion of Balance",
    subtitle:
      "Dependent events + statistical fluctuations create Queues even when average capacities match.",
    narrative: [
      "Intuition says that if Build and Verify both average 3 Work Items per tick, work should glide through with zero waiting. Run the deterministic preset first: every tick matches its average, and the Supply Chain stays clean.",
      "Now add statistical variance — the software equivalent of Goldratt's dice-and-matchstick game. Even though both Stages still average 3 items per tick, a slow roll at Build starves Verify, while a fast roll at Build piles up a Queue that Verify can never fully recover.",
    ],
    presenterTakeaways: [
      "Balanced average capacity does NOT produce balanced flow.",
      "Dependent events accumulate delays; gains cannot be banked, but losses cascade.",
      "Variance alone creates Queues, inflating WIP and Lead Time.",
    ],
    controls: {
      varianceSlider: true,
      arrivalRate: true,
    },
    defaultPresetId: "balanced-deterministic",
    presets: [
      {
        id: "balanced-deterministic",
        label: "Balanced & Deterministic",
        description: "Build (3 ± 0) → Verify (3 ± 0), arrival 3/tick.",
        apply: () => ({
          topology: createTwoStageTopology(),
          arrivalRate: 3,
          dbr: { enabled: false, bufferSize: 3, ropeWipLimit: 6 },
          seed: 42,
        }),
      },
      {
        id: "add-variance",
        label: "Add Variance",
        description: "Same average capacity (3/tick), now with ±2 statistical fluctuation.",
        apply: () =>
          makeConfig("two-stage", {
            arrivalRate: 3,
            seed: 42,
            stagePatches: {
              build: { variance: 2 },
              verify: { variance: 2 },
            },
          }),
      },
    ],
  },
  {
    id: "finding-the-constraint",
    number: 2,
    title: "Finding the Constraint",
    subtitle:
      "One Stage limits system Throughput. Speeding up a non-Constraint only grows the Queue.",
    narrative: [
      "In a five-stage software Supply Chain (Spec → Code → Review → Test → Deploy), Review has the lowest nominal capacity (2 items/tick). It is the system's Constraint, highlighted in amber.",
      "Try the Local Optimization Trap: double Spec and Code capacity (for instance, adding coding throughput or AI code generation) without changing Review. Throughput stays pinned at Review's pace while WIP and Lead Time explode.",
    ],
    presenterTakeaways: [
      "System Throughput is governed strictly by the Constraint (Review).",
      "An hour saved at a non-Constraint is a mirage — it only inflates upstream WIP.",
      "Look for the growing Queue to spot the Constraint immediately.",
    ],
    controls: {
      stageCapacitySliders: true,
      arrivalRate: true,
    },
    defaultPresetId: "baseline",
    presets: [
      {
        id: "baseline",
        label: "Baseline",
        description: "Review (2/tick) is the Constraint; arrivals at 3/tick.",
        apply: () => ({
          topology: createFiveStageTopology(),
          arrivalRate: 3,
          dbr: { enabled: false, bufferSize: 4, ropeWipLimit: 8 },
          seed: 101,
        }),
      },
      {
        id: "local-optimization-trap",
        label: "Speed Up Coding (Local Optimization Trap)",
        description: "Double Spec & Code capacity and push 5 items/tick into Review.",
        apply: () =>
          makeConfig("five-stage", {
            arrivalRate: 5,
            seed: 101,
            stagePatches: {
              spec: { capacity: 8 },
              code: { capacity: 8 },
            },
          }),
      },
    ],
  },
  {
    id: "exploit-and-subordinate-dbr",
    number: 3,
    title: "Exploit & Subordinate (Drum-Buffer-Rope)",
    subtitle:
      "Cap intake with a Rope and guard the Constraint with a Buffer — slash WIP without adding capacity.",
    narrative: [
      "Before spending money to add headcount, Theory of Constraints asks us to exploit the Constraint and subordinate everything else to it. In a Push System, Spec and Code keep pouring work into Review's Queue, burying the team in WIP and multi-tick Lead Times.",
      "Switch on Drum-Buffer-Rope (DBR). Review sets the Drum, a small protective Buffer in front of Review absorbs upstream variance so Review never starves, and the Rope throttles intake to keep total WIP bounded. Throughput stays steady while WIP and Lead Time plummet.",
    ],
    presenterTakeaways: [
      "Drum: pace the whole Supply Chain to the Constraint.",
      "Buffer: keep a small intentional reserve ahead of the Constraint so it never starves.",
      "Rope: cap total WIP — dramatically lower Lead Time with zero added capacity.",
    ],
    controls: {
      dbrControls: true,
      arrivalRate: true,
    },
    defaultPresetId: "push-system",
    presets: [
      {
        id: "push-system",
        label: "Push System",
        description: "Unbounded intake (4/tick) pushes straight into Review.",
        apply: () =>
          makeConfig("five-stage", {
            arrivalRate: 4,
            seed: 202,
            dbr: { enabled: false, bufferSize: 4, ropeWipLimit: 8 },
          }),
      },
      {
        id: "apply-dbr",
        label: "Apply DBR",
        description: "Rope caps WIP at 8 with a 4-item protective Buffer ahead of Review.",
        apply: () =>
          makeConfig("five-stage", {
            arrivalRate: 4,
            seed: 202,
            dbr: { enabled: true, bufferSize: 4, ropeWipLimit: 8 },
          }),
      },
    ],
  },
  {
    id: "elevate-and-watch-constraint-move",
    number: 4,
    title: "Elevate & Watch the Constraint Move",
    subtitle:
      "Elevating the Constraint raises Throughput until another Stage becomes the new Constraint.",
    narrative: [
      "Once the Constraint is protected and subordinated, we can invest to elevate it — pairing reviewers, automating checks, or adding capacity to Review. Watch Throughput climb as you raise Review's capacity.",
      "Keep elevating past 4 items/tick and watch the amber Constraint indicator jump to another Stage. Goldratt's Five Focusing Steps form a continuous loop: never let inertia keep you optimizing yesterday's Constraint.",
    ],
    presenterTakeaways: [
      "Only elevating the active Constraint increases system Throughput.",
      "Eventually the Constraint moves — watch the amber highlight shift.",
      "When the Constraint moves, return to Step 1 and re-tune your Buffer and Rope.",
    ],
    controls: {
      elevateConstraint: true,
      stageCapacitySliders: true,
      dbrControls: true,
    },
    defaultPresetId: "review-constrained",
    presets: [
      {
        id: "review-constrained",
        label: "Before Elevation (Review = 2)",
        description: "Review limits the Supply Chain at 2 items/tick.",
        apply: () =>
          makeConfig("five-stage", {
            arrivalRate: 5,
            seed: 303,
            dbr: { enabled: true, bufferSize: 5, ropeWipLimit: 12 },
          }),
      },
      {
        id: "review-elevated",
        label: "Elevate Review (Review = 6)",
        description: "Review jumps to 6/tick — Throughput rises and the Constraint shifts.",
        apply: () =>
          makeConfig("five-stage", {
            arrivalRate: 5,
            seed: 303,
            dbr: { enabled: true, bufferSize: 5, ropeWipLimit: 12 },
            stagePatches: {
              review: { capacity: 6 },
            },
          }),
      },
    ],
  },
  {
    id: "beyond-the-line",
    number: 5,
    title: "Beyond the Line: Shared Constraints, Fan-In & Rework",
    subtitle:
      "Real software orgs are branching graphs where teams compete, features synchronize, and defects loop back.",
    narrative: [
      "Software organizations rarely look like a single straight line. Independent Frontend, Backend, and Platform teams feed into a Shared Review / Security Constraint where a burst in one stream delays everyone.",
      "Split features must wait at Fan-In Integration until every sibling branch finishes — counting as 1 logical Work Item so splitting never fakes Throughput. Worse, Rework sends failed items backward (dashed coral arc), stealing capacity from the Constraint a second time.",
    ],
    presenterTakeaways: [
      "Shared Constraints couple independent teams' Lead Times together.",
      "Fan-In Assembly stalls an entire feature on its slowest branch.",
      "Rework steals Constraint capacity twice — quality upstream multiplies Throughput.",
    ],
    controls: {
      topologySwitch: ["shared-constraint", "fan-in-assembly", "combined-org"],
      reworkSlider: true,
      dbrControls: true,
      stageCapacitySliders: true,
    },
    defaultPresetId: "combined-org",
    presets: [
      {
        id: "shared-constraint",
        label: "Shared Constraint",
        description: "Frontend, Backend & Platform compete at Shared Review.",
        apply: () => ({
          topology: createSharedConstraintTopology(),
          arrivalRate: 6,
          dbr: { enabled: false, bufferSize: 4, ropeWipLimit: 10 },
          seed: 404,
        }),
      },
      {
        id: "fan-in-assembly",
        label: "Fan-In Assembly",
        description: "Fast Frontend items wait at Fan-In Integration for slower Backend siblings.",
        apply: () => ({
          topology: createFanInAssemblyTopology(),
          arrivalRate: 3,
          dbr: { enabled: true, bufferSize: 4, ropeWipLimit: 8 },
          seed: 505,
        }),
      },
      {
        id: "combined-org",
        label: "Combined Org + 20% Rework",
        description: "Shared Review + Fan-In Integration + backward Rework loop.",
        apply: () => ({
          topology: createCombinedOrgTopology(),
          arrivalRate: 3,
          dbr: { enabled: true, bufferSize: 4, ropeWipLimit: 10 },
          seed: 606,
        }),
      },
    ],
  },
  {
    id: "open-sandbox",
    number: 6,
    title: "Open Sandbox",
    subtitle:
      "Switch topologies, click any Stage to tune capacity, variance, or Rework, and share via URL hash.",
    narrative: [
      "Use the Open Sandbox to model your own team's Supply Chain or run live workshop exercises. Click any Stage in the diagram to inspect and adjust its nominal capacity, variance, or Rework probability.",
      "Every parameter — topology, Stage overrides, arrival rate, DBR Buffer/Rope, and seed — serializes cleanly into the URL hash so you can bookmark or share exact scenarios.",
    ],
    presenterTakeaways: [
      "Click any Stage in the diagram to customize capacity, variance, and Rework.",
      "Use Re-roll Seed to test whether a pattern holds across random realizations.",
      "Copy Share Link to bookmark or distribute a live workshop scenario.",
    ],
    controls: {
      topologySwitch: [
        "two-stage",
        "five-stage",
        "shared-constraint",
        "fan-in-assembly",
        "combined-org",
      ],
      arrivalRate: true,
      dbrControls: true,
      reworkSlider: true,
      clickableStageEditor: true,
      shareUrl: true,
    },
    defaultPresetId: "sandbox-combined",
    presets: [
      {
        id: "sandbox-combined",
        label: "Combined Org",
        description: "Full multi-branch Supply Chain with DBR and 20% Rework.",
        apply: () => ({
          topology: createCombinedOrgTopology(),
          arrivalRate: 3,
          dbr: { enabled: true, bufferSize: 4, ropeWipLimit: 10 },
          seed: 707,
        }),
      },
      {
        id: "sandbox-five-stage",
        label: "Five-Stage Chain",
        description: "Classic linear software delivery Supply Chain.",
        apply: () => ({
          topology: createFiveStageTopology(),
          arrivalRate: 4,
          dbr: { enabled: true, bufferSize: 4, ropeWipLimit: 8 },
          seed: 707,
        }),
      },
    ],
  },
  {
    id: "build-your-own-supply-chain",
    number: 7,
    title: "Build Your Own Supply Chain",
    subtitle:
      "Add Stages, wire multiple inputs and outputs, configure rates and Rework, and test your own architecture live.",
    narrative: [
      "Every engineering organization has its own unique Supply Chain. Use this interactive builder to add your own Stages, rename them to match your workflow, and connect each Stage to one or many upstream inputs and downstream outputs.",
      "Click any Stage in the diagram to tune its nominal capacity, statistical variance, behavior (Normal, Split, or Fan-In Assembly), forward connections, and backward Rework arc — then hit Play to see where the Constraint emerges.",
    ],
    presenterTakeaways: [
      "Add custom Stages and wire multiple inputs and outputs to model any delivery graph.",
      "Tune capacity, variance, Split/Fan-In behavior, and Rework per Stage.",
      "Run the live simulation to locate the emerging Constraint and test Drum-Buffer-Rope.",
    ],
    controls: {
      arrivalRate: true,
      dbrControls: true,
      clickableStageEditor: true,
      customSupplyChainBuilder: true,
    },
    defaultPresetId: "starter-chain",
    presets: [
      {
        id: "starter-chain",
        label: "Starter Chain",
        description: "Three-stage Intake → Build → Verify chain ready to extend.",
        apply: () => ({
          topology: createCustomStarterTopology(),
          arrivalRate: 3,
          dbr: { enabled: false, bufferSize: 4, ropeWipLimit: 10 },
          seed: 808,
        }),
      },
      {
        id: "blank-single-stage",
        label: "Single Stage",
        description: "Start from a single Stage and build your Supply Chain from scratch.",
        apply: () => ({
          topology: {
            id: "custom-supply-chain",
            name: "Custom Supply Chain",
            description: "Minimal single-Stage Supply Chain ready to grow.",
            stages: [
              {
                id: "stage-1",
                label: "Intake",
                capacity: 3,
                variance: 1,
                col: 0,
                row: 0,
                kind: "normal",
              },
            ],
            edges: [],
            intakeStageIds: ["stage-1"],
            exitStageIds: ["stage-1"],
          },
          arrivalRate: 3,
          dbr: { enabled: false, bufferSize: 4, ropeWipLimit: 10 },
          seed: 808,
        }),
      },
      {
        id: "branching-starter",
        label: "Branching Template",
        description: "Multi-output Split into two parallel Stages converging into Fan-In Assembly.",
        apply: () => ({
          topology: createFanInAssemblyTopology(),
          arrivalRate: 3,
          dbr: { enabled: true, bufferSize: 4, ropeWipLimit: 10 },
          seed: 808,
        }),
      },
    ],
  },
];

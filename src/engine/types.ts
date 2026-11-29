export type StageKind = "normal" | "split" | "fan-in";

export interface StageConfig {
  id: string;
  label: string;
  /** Nominal capacity in Work Items per tick. */
  capacity: number;
  /** Uniform integer variance (+/- variance around nominal capacity, clamped >= 0). */
  variance: number;
  /** Layout column index (0-based, left to right). */
  col: number;
  /** Layout row index (0-based, top to bottom). */
  row: number;
  /** Stage behavior: standard processing, parallel split, or fan-in assembly. */
  kind?: StageKind;
  /** Optional probability (0..0.4) that a completed Work Item fails and loops back. */
  reworkProbability?: number;
  /** Target upstream Stage ID where failed Work Items re-enter the Queue. */
  reworkTargetId?: string;
}

export interface ForwardEdge {
  from: string;
  to: string;
}

export interface SupplyChainTopology {
  id: string;
  name: string;
  description: string;
  stages: StageConfig[];
  edges: ForwardEdge[];
  /** Stage IDs that receive newly arrived Work Items. */
  intakeStageIds: string[];
  /** Stage IDs whose completed Work Items exit the Supply Chain. */
  exitStageIds: string[];
  /** Optional stage IDs with independent intake arrival weights (defaults to equal). */
  intakeWeights?: Record<string, number>;
}

export interface DbrConfig {
  enabled: boolean;
  /** Target protective Buffer size immediately ahead of the Constraint. */
  bufferSize: number;
  /** Maximum total active logical Work Items allowed inside the Supply Chain. */
  ropeWipLimit: number;
}

export interface SimulationConfig {
  topology: SupplyChainTopology;
  /** Work Items arriving per tick (supports fractional rates via deterministic accumulator). */
  arrivalRate: number;
  dbr: DbrConfig;
  seed: number;
  /** Rolling window (in ticks) for Throughput and Lead Time averages. */
  metricsWindow?: number;
}

export interface WorkItem {
  id: number;
  /** Logical Work Item ID shared by split siblings so metrics count 1 logical item. */
  familyId: number;
  /** Number of expected sibling items when split; 1 for unsplit items. */
  familySize: number;
  createdAtTick: number;
  /** Tick when the Work Item exited the Supply Chain (undefined while active). */
  completedAtTick?: number;
  /** Number of times this Work Item has been sent back for Rework. */
  reworkCount: number;
  /** Origin intake stage (useful for color/branch attribution in multi-branch topologies). */
  originStageId: string;
}

export interface StageState {
  id: string;
  /** Work Items currently waiting in this Stage's Queue (or protective Buffer if Constraint). */
  queue: WorkItem[];
  /** Work Items waiting for siblings at a Fan-In Assembly Stage, keyed by familyId. */
  stagingByFamily: Record<number, WorkItem[]>;
  /** Effective capacity rolled on the most recent tick. */
  lastRolledCapacity: number;
  /** Number of Work Items processed on the most recent tick. */
  lastProcessed: number;
  /** Number of Work Items routed backward as Rework on the most recent tick. */
  lastReworked: number;
  /** Cumulative Work Items processed across all ticks. */
  totalProcessed: number;
  /** Cumulative ticks where the Stage was starved (processed < rolled capacity, rolled > 0). */
  starvedTicks: number;
  /** Rolling utilization ratio (0..1) over recent ticks. */
  utilization: number;
}

export interface TickMetrics {
  tick: number;
  throughput: number;
  wip: number;
  leadTime: number;
  completedThisTick: number;
  reworkedThisTick: number;
  throttledByRope: number;
  constraintStageId: string;
}

export interface SimulationSnapshot {
  tick: number;
  config: SimulationConfig;
  stages: Record<string, StageState>;
  constraintStageId: string;
  metrics: TickMetrics;
  history: TickMetrics[];
  totalCompleted: number;
  totalReworked: number;
  /** Logical Work Items currently waiting outside the Rope gate. */
  intakeBacklog: number;
}

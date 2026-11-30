import { createSeededRng } from "./rng";
import { cloneTopology } from "./topologies";
import type {
  DbrConfig,
  SimulationConfig,
  SimulationSnapshot,
  StageConfig,
  StageState,
  SupplyChainTopology,
  TickMetrics,
  WorkItem,
} from "./types";

const DEFAULT_METRICS_WINDOW = 20;
const MAX_HISTORY_LENGTH = 200;
const MAX_REWORK_PROBABILITY = 0.4;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Returns Stage IDs in topological order over forward edges (guaranteed acyclic).
 */
export function topologicalSortStages(topology: SupplyChainTopology): string[] {
  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();

  for (const stage of topology.stages) {
    inDegree.set(stage.id, 0);
    outgoing.set(stage.id, []);
  }

  for (const edge of topology.edges) {
    if (!inDegree.has(edge.from) || !inDegree.has(edge.to)) {
      continue;
    }
    outgoing.get(edge.from)?.push(edge.to);
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
  }

  const queue: string[] = [];
  for (const stage of topology.stages) {
    if ((inDegree.get(stage.id) ?? 0) === 0) {
      queue.push(stage.id);
    }
  }

  const order: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift();
    if (id === undefined) {
      break;
    }
    order.push(id);
    for (const next of outgoing.get(id) ?? []) {
      const nextDegree = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, nextDegree);
      if (nextDegree === 0) {
        queue.push(next);
      }
    }
  }

  // Fallback for any unreachable stages if a malformed graph were ever passed.
  for (const stage of topology.stages) {
    if (!order.includes(stage.id)) {
      order.push(stage.id);
    }
  }

  return order;
}

/**
 * Computes effective nominal load-adjusted capacity per Stage so multi-branch
 * Shared Constraints and Split/Fan-In graphs identify the true limiting Stage.
 *
 * Each Stage's demand multiplier represents how many Work Items visit it per
 * 1 logical Work Item entering the Supply Chain (accounting for fan-out/fan-in
 * and multiple intake branches). Effective system capacity = capacity / multiplier.
 */
function computeStageDemandMultipliers(topology: SupplyChainTopology): Map<string, number> {
  const multipliers = new Map<string, number>();
  const stageMap = new Map(topology.stages.map((s) => [s.id, s]));
  const outgoing = new Map<string, string[]>();

  for (const stage of topology.stages) {
    multipliers.set(stage.id, 0);
    outgoing.set(stage.id, []);
  }
  for (const edge of topology.edges) {
    outgoing.get(edge.from)?.push(edge.to);
  }

  const intakeCount = Math.max(1, topology.intakeStageIds.length);
  for (const intakeId of topology.intakeStageIds) {
    const weight = topology.intakeWeights?.[intakeId] ?? 1 / intakeCount;
    multipliers.set(intakeId, (multipliers.get(intakeId) ?? 0) + weight);
  }

  const order = topologicalSortStages(topology);
  for (const id of order) {
    const stage = stageMap.get(id);
    const load = multipliers.get(id) ?? 0;
    const targets = outgoing.get(id) ?? [];
    if (!stage || targets.length === 0) {
      continue;
    }

    if (stage.kind === "split") {
      // Split duplicates the logical item onto every outgoing branch.
      for (const target of targets) {
        multipliers.set(target, (multipliers.get(target) ?? 0) + load);
      }
    } else if (stage.kind === "fan-in") {
      // Fan-in recombines siblings back into 1 logical item per family.
      const recombined = Math.min(1, load);
      for (const target of targets) {
        multipliers.set(target, (multipliers.get(target) ?? 0) + recombined / targets.length);
      }
    } else {
      for (const target of targets) {
        multipliers.set(target, (multipliers.get(target) ?? 0) + load / targets.length);
      }
    }
  }

  return multipliers;
}

export function identifyConstraintStageId(
  topology: SupplyChainTopology,
  stages: Record<string, StageState>,
): string {
  const multipliers = computeStageDemandMultipliers(topology);

  let bestId = topology.stages[0]?.id ?? "";
  let bestScore = Number.POSITIVE_INFINITY;

  for (const stage of topology.stages) {
    const demand = Math.max(0.01, multipliers.get(stage.id) ?? 1);
    const reworkFactor =
      1 / Math.max(0.2, 1 - clamp(stage.reworkProbability ?? 0, 0, MAX_REWORK_PROBABILITY));
    const effectiveCapacity = stage.capacity / (demand * reworkFactor);
    const state = stages[stage.id];
    const queuePressure = state ? state.queue.length : 0;

    // Lower effective capacity wins; break ties by higher queue pressure, then higher utilization.
    const score = effectiveCapacity - queuePressure * 0.001 - (state?.utilization ?? 0) * 0.0001;
    if (score < bestScore) {
      bestScore = score;
      bestId = stage.id;
    }
  }

  return bestId;
}

export class SupplyChainSimulation {
  private config: SimulationConfig;
  private rng: () => number;
  private tickCount = 0;
  private nextWorkItemId = 1;
  private nextFamilyId = 1;
  private arrivalAccumulator = 0;
  private intakeRoundRobin = 0;
  private intakeBacklog = 0;

  private stageMap = new Map<string, StageConfig>();
  private outgoing = new Map<string, string[]>();
  private incoming = new Map<string, string[]>();
  private stageRouteRoundRobin = new Map<string, number>();
  private topoOrder: string[] = [];
  private stages: Record<string, StageState> = {};

  private recentCompletions: Array<{ tick: number; leadTime: number }> = [];
  private stageUtilHistory = new Map<string, number[]>();
  private history: TickMetrics[] = [];
  private totalCompleted = 0;
  private totalReworked = 0;

  constructor(config: SimulationConfig) {
    this.config = this.cloneConfig(config);
    this.rng = createSeededRng(this.config.seed);
    this.rebuildTopologyCache();
    this.initializeStages();
  }

  private cloneConfig(config: SimulationConfig): SimulationConfig {
    return {
      topology: cloneTopology(config.topology),
      arrivalRate: Math.max(0, config.arrivalRate),
      dbr: {
        enabled: config.dbr.enabled,
        bufferSize: Math.max(0, Math.round(config.dbr.bufferSize)),
        ropeWipLimit: Math.max(1, Math.round(config.dbr.ropeWipLimit)),
      },
      seed: config.seed >>> 0,
      metricsWindow: config.metricsWindow ?? DEFAULT_METRICS_WINDOW,
    };
  }

  private rebuildTopologyCache(): void {
    this.stageMap.clear();
    this.outgoing.clear();
    this.incoming.clear();
    this.stageRouteRoundRobin.clear();

    for (const stage of this.config.topology.stages) {
      this.stageMap.set(stage.id, stage);
      this.outgoing.set(stage.id, []);
      this.incoming.set(stage.id, []);
    }

    for (const edge of this.config.topology.edges) {
      if (this.stageMap.has(edge.from) && this.stageMap.has(edge.to)) {
        this.outgoing.get(edge.from)?.push(edge.to);
        this.incoming.get(edge.to)?.push(edge.from);
      }
    }

    this.topoOrder = topologicalSortStages(this.config.topology);
  }

  private initializeStages(): void {
    this.stages = {};
    this.stageUtilHistory.clear();
    for (const stage of this.config.topology.stages) {
      this.stages[stage.id] = {
        id: stage.id,
        queue: [],
        stagingByFamily: {},
        lastRolledCapacity: stage.capacity,
        lastProcessed: 0,
        lastReworked: 0,
        totalProcessed: 0,
        starvedTicks: 0,
        utilization: 0,
      };
      this.stageUtilHistory.set(stage.id, []);
    }
  }

  public reset(nextConfig?: Partial<SimulationConfig>): SimulationSnapshot {
    if (nextConfig) {
      this.config = this.cloneConfig({
        ...this.config,
        ...nextConfig,
        topology: nextConfig.topology ?? this.config.topology,
        dbr: nextConfig.dbr ?? this.config.dbr,
      });
    }
    this.rng = createSeededRng(this.config.seed);
    this.tickCount = 0;
    this.nextWorkItemId = 1;
    this.nextFamilyId = 1;
    this.arrivalAccumulator = 0;
    this.intakeRoundRobin = 0;
    this.intakeBacklog = 0;
    this.recentCompletions = [];
    this.history = [];
    this.totalCompleted = 0;
    this.totalReworked = 0;
    this.rebuildTopologyCache();
    this.initializeStages();
    return this.getSnapshot();
  }

  public updateStage(
    stageId: string,
    patch: Partial<
      Pick<StageConfig, "capacity" | "variance" | "reworkProbability" | "reworkTargetId">
    >,
  ): void {
    const stage = this.stageMap.get(stageId);
    if (!stage) {
      return;
    }
    if (patch.capacity !== undefined) {
      stage.capacity = Math.max(0, Math.round(patch.capacity));
    }
    if (patch.variance !== undefined) {
      stage.variance = Math.max(0, Math.round(patch.variance));
    }
    if (patch.reworkProbability !== undefined) {
      stage.reworkProbability = clamp(patch.reworkProbability, 0, MAX_REWORK_PROBABILITY);
    }
    if (patch.reworkTargetId !== undefined) {
      stage.reworkTargetId = patch.reworkTargetId;
    }
  }

  public updateArrivalRate(arrivalRate: number): void {
    this.config.arrivalRate = Math.max(0, arrivalRate);
  }

  public updateDbr(patch: Partial<DbrConfig>): void {
    this.config.dbr = {
      ...this.config.dbr,
      ...patch,
      bufferSize:
        patch.bufferSize !== undefined
          ? Math.max(0, Math.round(patch.bufferSize))
          : this.config.dbr.bufferSize,
      ropeWipLimit:
        patch.ropeWipLimit !== undefined
          ? Math.max(1, Math.round(patch.ropeWipLimit))
          : this.config.dbr.ropeWipLimit,
    };
  }

  public rerollSeed(seed?: number): SimulationSnapshot {
    const nextSeed =
      seed !== undefined ? seed >>> 0 : (this.config.seed * 1664525 + 1013904223) >>> 0 || 1;
    return this.reset({ seed: nextSeed });
  }

  public getConfig(): SimulationConfig {
    return this.cloneConfig(this.config);
  }

  /**
   * Counts active logical Work Items across all Queues and Fan-In staging areas.
   * Siblings sharing a familyId count as 1 logical Work Item.
   */
  public getActiveWip(): number {
    const families = new Set<number>();
    for (const stage of Object.values(this.stages)) {
      for (const item of stage.queue) {
        families.add(item.familyId);
      }
      for (const familyKey of Object.keys(stage.stagingByFamily)) {
        const items = stage.stagingByFamily[Number(familyKey)];
        if (items && items.length > 0) {
          families.add(Number(familyKey));
        }
      }
    }
    return families.size;
  }

  private rollCapacity(stage: StageConfig): number {
    const variance = Math.max(0, Math.round(stage.variance));
    if (variance === 0) {
      return Math.max(0, stage.capacity);
    }
    const span = variance * 2 + 1;
    const offset = Math.floor(this.rng() * span) - variance;
    return Math.max(0, stage.capacity + offset);
  }

  private enqueueAtStage(stageId: string, item: WorkItem): void {
    const stageConfig = this.stageMap.get(stageId);
    const stageState = this.stages[stageId];
    if (!stageConfig || !stageState) {
      return;
    }

    if (stageConfig.kind === "fan-in" && item.familySize > 1) {
      const existing = stageState.stagingByFamily[item.familyId] ?? [];
      existing.push(item);
      if (existing.length >= item.familySize) {
        delete stageState.stagingByFamily[item.familyId];
        // Recombine siblings into a single logical Work Item.
        const earliestCreated = existing.reduce(
          (min, sibling) => Math.min(min, sibling.createdAtTick),
          item.createdAtTick,
        );
        const maxRework = existing.reduce(
          (max, sibling) => Math.max(max, sibling.reworkCount),
          item.reworkCount,
        );
        stageState.queue.push({
          id: this.nextWorkItemId++,
          familyId: item.familyId,
          familySize: 1,
          createdAtTick: earliestCreated,
          reworkCount: maxRework,
          originStageId: item.originStageId,
        });
      } else {
        stageState.stagingByFamily[item.familyId] = existing;
      }
      return;
    }

    stageState.queue.push(item);
  }

  public step(ticks = 1): SimulationSnapshot {
    for (let i = 0; i < ticks; i++) {
      this.stepOnce();
    }
    return this.getSnapshot();
  }

  private stepOnce(): void {
    this.tickCount += 1;
    const currentTick = this.tickCount;
    const constraintStageId = identifyConstraintStageId(this.config.topology, this.stages);

    let completedThisTick = 0;
    let reworkedThisTick = 0;
    let throttledByRope = 0;

    // 1. Process Stages from downstream to upstream so Work Items advance at most one Stage per tick.
    const reverseOrder = [...this.topoOrder].reverse();
    const pendingRework: Array<{ targetId: string; item: WorkItem }> = [];
    const exitSet = new Set(this.config.topology.exitStageIds);

    for (const stageId of reverseOrder) {
      const stageConfig = this.stageMap.get(stageId);
      const stageState = this.stages[stageId];
      if (!stageConfig || !stageState) {
        continue;
      }

      const rolled = this.rollCapacity(stageConfig);
      stageState.lastRolledCapacity = rolled;

      const available = stageState.queue.length;
      const toProcess = Math.min(rolled, available);
      stageState.lastProcessed = toProcess;
      stageState.lastReworked = 0;
      stageState.totalProcessed += toProcess;

      if (rolled > 0 && toProcess < rolled) {
        stageState.starvedTicks += 1;
      }

      const utilSample = rolled > 0 ? toProcess / rolled : 0;
      const utilHistory = this.stageUtilHistory.get(stageId) ?? [];
      utilHistory.push(utilSample);
      const window = this.config.metricsWindow ?? DEFAULT_METRICS_WINDOW;
      if (utilHistory.length > window) {
        utilHistory.shift();
      }
      this.stageUtilHistory.set(stageId, utilHistory);
      stageState.utilization =
        utilHistory.reduce((acc, v) => acc + v, 0) / Math.max(1, utilHistory.length);

      const processedItems = stageState.queue.splice(0, toProcess);
      const targets = this.outgoing.get(stageId) ?? [];
      const reworkProb = clamp(stageConfig.reworkProbability ?? 0, 0, MAX_REWORK_PROBABILITY);
      const reworkTargetId = stageConfig.reworkTargetId;

      for (const item of processedItems) {
        // Check backward Rework arc first.
        if (reworkProb > 0 && reworkTargetId && this.stageMap.has(reworkTargetId)) {
          if (this.rng() < reworkProb) {
            const reworkedItem: WorkItem = {
              ...item,
              reworkCount: item.reworkCount + 1,
            };
            pendingRework.push({ targetId: reworkTargetId, item: reworkedItem });
            stageState.lastReworked += 1;
            reworkedThisTick += 1;
            this.totalReworked += 1;
            continue;
          }
        }

        if (exitSet.has(stageId) || targets.length === 0) {
          const leadTime = currentTick - item.createdAtTick;
          this.recentCompletions.push({ tick: currentTick, leadTime });
          completedThisTick += 1;
          this.totalCompleted += 1;
        } else if (stageConfig.kind === "split" && targets.length > 1) {
          const siblingCount = targets.length;
          for (const targetId of targets) {
            const child: WorkItem = {
              id: this.nextWorkItemId++,
              familyId: item.familyId,
              familySize: siblingCount,
              createdAtTick: item.createdAtTick,
              reworkCount: item.reworkCount,
              originStageId: targetId,
            };
            this.enqueueAtStage(targetId, child);
          }
        } else if (targets.length > 1) {
          const cursor = this.stageRouteRoundRobin.get(stageId) ?? 0;
          const targetId = targets[cursor % targets.length];
          this.stageRouteRoundRobin.set(stageId, cursor + 1);
          if (targetId) {
            this.enqueueAtStage(targetId, item);
          }
        } else {
          const targetId = targets[0];
          if (targetId) {
            this.enqueueAtStage(targetId, item);
          }
        }
      }
    }

    // 2. Deliver backward Rework items to their upstream target Stage Queues.
    for (const { targetId, item } of pendingRework) {
      this.enqueueAtStage(targetId, item);
    }

    // 3. Generate new arrivals and apply Drum-Buffer-Rope intake gating if enabled.
    this.arrivalAccumulator += this.config.arrivalRate;
    const rawArrivals = Math.floor(this.arrivalAccumulator + 1e-9);
    this.arrivalAccumulator -= rawArrivals;

    const intakeIds = this.config.topology.intakeStageIds;
    if (intakeIds.length > 0 && rawArrivals > 0) {
      const constraintState = this.stages[constraintStageId];
      const bufferShortfall =
        this.config.dbr.enabled && constraintState
          ? Math.max(0, this.config.dbr.bufferSize - constraintState.queue.length)
          : 0;

      for (let i = 0; i < rawArrivals; i++) {
        if (this.config.dbr.enabled) {
          const currentWip = this.getActiveWip();
          // Rope caps total WIP, while still allowing protective Buffer replenishment up to ropeWipLimit.
          const effectiveCap = Math.max(this.config.dbr.ropeWipLimit, bufferShortfall);
          if (currentWip >= effectiveCap) {
            throttledByRope += 1;
            this.intakeBacklog += 1;
            continue;
          }
        }

        const intakeStageId = intakeIds[this.intakeRoundRobin % intakeIds.length];
        this.intakeRoundRobin += 1;
        if (!intakeStageId) {
          continue;
        }

        const familyId = this.nextFamilyId++;
        const workItem: WorkItem = {
          id: this.nextWorkItemId++,
          familyId,
          familySize: 1,
          createdAtTick: currentTick,
          reworkCount: 0,
          originStageId: intakeStageId,
        };
        this.enqueueAtStage(intakeStageId, workItem);
      }
    }

    // 4. Prune completion window and record tick metrics.
    const window = this.config.metricsWindow ?? DEFAULT_METRICS_WINDOW;
    const cutoffTick = currentTick - window;
    while (this.recentCompletions.length > 0) {
      const oldest = this.recentCompletions[0];
      if (oldest && oldest.tick <= cutoffTick) {
        this.recentCompletions.shift();
      } else {
        break;
      }
    }

    const effectiveWindow = Math.min(currentTick, window);
    const throughput = this.recentCompletions.length / Math.max(1, effectiveWindow);
    const leadTime =
      this.recentCompletions.length > 0
        ? this.recentCompletions.reduce((sum, entry) => sum + entry.leadTime, 0) /
          this.recentCompletions.length
        : 0;
    const wip = this.getActiveWip();
    const updatedConstraintId = identifyConstraintStageId(this.config.topology, this.stages);

    const metrics: TickMetrics = {
      tick: currentTick,
      throughput,
      wip,
      leadTime,
      completedThisTick,
      reworkedThisTick,
      throttledByRope,
      constraintStageId: updatedConstraintId,
    };

    this.history.push(metrics);
    if (this.history.length > MAX_HISTORY_LENGTH) {
      this.history.shift();
    }
  }

  public getSnapshot(): SimulationSnapshot {
    const constraintStageId = identifyConstraintStageId(this.config.topology, this.stages);
    const latestMetrics: TickMetrics = this.history[this.history.length - 1] ?? {
      tick: this.tickCount,
      throughput: 0,
      wip: this.getActiveWip(),
      leadTime: 0,
      completedThisTick: 0,
      reworkedThisTick: 0,
      throttledByRope: 0,
      constraintStageId,
    };

    const stagesCopy: Record<string, StageState> = {};
    for (const [id, state] of Object.entries(this.stages)) {
      const stagingCopy: Record<number, WorkItem[]> = {};
      for (const [familyKey, items] of Object.entries(state.stagingByFamily)) {
        stagingCopy[Number(familyKey)] = items.map((item) => ({ ...item }));
      }
      stagesCopy[id] = {
        ...state,
        queue: state.queue.map((item) => ({ ...item })),
        stagingByFamily: stagingCopy,
      };
    }

    return {
      tick: this.tickCount,
      config: this.getConfig(),
      stages: stagesCopy,
      constraintStageId,
      metrics: { ...latestMetrics },
      history: this.history.map((entry) => ({ ...entry })),
      totalCompleted: this.totalCompleted,
      totalReworked: this.totalReworked,
      intakeBacklog: this.intakeBacklog,
    };
  }
}

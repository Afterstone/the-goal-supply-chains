import type { ForwardEdge, StageConfig, StageKind, SupplyChainTopology } from "./types";

/**
 * Checks whether adding a forward edge `from -> to` would introduce a cycle
 * into the Supply Chain's forward DAG.
 */
export function wouldCreateCycle(
  stages: StageConfig[],
  edges: ForwardEdge[],
  from: string,
  to: string,
): boolean {
  if (from === to) {
    return true;
  }

  const stageIds = new Set(stages.map((s) => s.id));
  if (!stageIds.has(from) || !stageIds.has(to)) {
    return false;
  }

  // Adding `from -> to` creates a cycle iff `from` is already reachable from `to`.
  const outgoing = new Map<string, string[]>();
  for (const edge of edges) {
    const list = outgoing.get(edge.from) ?? [];
    list.push(edge.to);
    outgoing.set(edge.from, list);
  }

  const visited = new Set<string>([to]);
  const stack = [to];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    for (const next of outgoing.get(current) ?? []) {
      if (next === from) {
        return true;
      }
      if (!visited.has(next)) {
        visited.add(next);
        stack.push(next);
      }
    }
  }

  return false;
}

/**
 * Recomputes left-to-right column (`col`) and top-to-bottom row (`row`)
 * coordinates for all Stages from the forward DAG using longest-path layering,
 * and derives `intakeStageIds` (no incoming forward edges) and `exitStageIds`
 * (no outgoing forward edges).
 */
export function normalizeCustomTopology(topology: SupplyChainTopology): SupplyChainTopology {
  const stageById = new Map<string, StageConfig>();
  const stages = topology.stages.map((s) => {
    const copy: StageConfig = { ...s };
    stageById.set(copy.id, copy);
    return copy;
  });

  // Deduplicate and drop dangling or self-loop edges.
  const seenEdges = new Set<string>();
  const edges: ForwardEdge[] = [];
  for (const edge of topology.edges) {
    if (edge.from === edge.to) continue;
    if (!stageById.has(edge.from) || !stageById.has(edge.to)) continue;
    const key = `${edge.from}->${edge.to}`;
    if (seenEdges.has(key)) continue;
    seenEdges.add(key);
    edges.push({ from: edge.from, to: edge.to });
  }

  // Drop dangling rework targets.
  for (const stage of stages) {
    if (stage.reworkTargetId && !stageById.has(stage.reworkTargetId)) {
      delete stage.reworkTargetId;
      stage.reworkProbability = 0;
    }
  }

  // Compute in/out adjacency.
  const incoming = new Map<string, string[]>();
  const outgoing = new Map<string, string[]>();
  for (const stage of stages) {
    incoming.set(stage.id, []);
    outgoing.set(stage.id, []);
  }
  for (const edge of edges) {
    outgoing.get(edge.from)?.push(edge.to);
    incoming.get(edge.to)?.push(edge.from);
  }

  // Kahn's topological sort + longest-path column layering.
  const inDegree = new Map<string, number>();
  for (const stage of stages) {
    inDegree.set(stage.id, incoming.get(stage.id)?.length ?? 0);
  }

  const queue: string[] = [];
  const colById = new Map<string, number>();
  for (const stage of stages) {
    if ((inDegree.get(stage.id) ?? 0) === 0) {
      queue.push(stage.id);
      colById.set(stage.id, 0);
    }
  }

  while (queue.length > 0) {
    const id = queue.shift();
    if (id === undefined) break;
    const baseCol = colById.get(id) ?? 0;
    for (const target of outgoing.get(id) ?? []) {
      const prevCol = colById.get(target) ?? 0;
      if (baseCol + 1 > prevCol) {
        colById.set(target, baseCol + 1);
      }
      const nextDegree = (inDegree.get(target) ?? 1) - 1;
      inDegree.set(target, nextDegree);
      if (nextDegree === 0) {
        queue.push(target);
      }
    }
  }

  // Assign rows within each column in stage order.
  const byCol = new Map<number, StageConfig[]>();
  for (const stage of stages) {
    const col = colById.get(stage.id) ?? 0;
    stage.col = col;
    const bucket = byCol.get(col) ?? [];
    bucket.push(stage);
    byCol.set(col, bucket);
  }

  for (const bucket of byCol.values()) {
    bucket.forEach((stage, rowIndex) => {
      stage.row = rowIndex;
    });
  }

  const intakeStageIds = stages
    .filter((s) => (incoming.get(s.id)?.length ?? 0) === 0)
    .map((s) => s.id);
  const exitStageIds = stages
    .filter((s) => (outgoing.get(s.id)?.length ?? 0) === 0)
    .map((s) => s.id);

  const lastStage = stages[stages.length - 1];
  const fallbackIntake =
    intakeStageIds.length > 0 ? intakeStageIds : stages[0] ? [stages[0].id] : [];
  const fallbackExit = exitStageIds.length > 0 ? exitStageIds : lastStage ? [lastStage.id] : [];

  return {
    ...topology,
    stages,
    edges,
    intakeStageIds: fallbackIntake,
    exitStageIds: fallbackExit,
  };
}

export function addStageToTopology(
  topology: SupplyChainTopology,
  options: {
    label?: string;
    capacity?: number;
    variance?: number;
    kind?: StageKind;
    connectFromStageId?: string | null;
  } = {},
): { topology: SupplyChainTopology; newStageId: string } {
  const existingIds = new Set(topology.stages.map((s) => s.id));
  let counter = topology.stages.length + 1;
  let newStageId = `stage-${counter}`;
  while (existingIds.has(newStageId)) {
    counter += 1;
    newStageId = `stage-${counter}`;
  }

  const newStage: StageConfig = {
    id: newStageId,
    label: options.label?.trim() || `Stage ${counter}`,
    capacity: Math.max(1, Math.round(options.capacity ?? 3)),
    variance: Math.max(0, Math.round(options.variance ?? 1)),
    col: 0,
    row: 0,
    kind: options.kind ?? "normal",
  };

  const nextEdges = [...topology.edges];
  if (options.connectFromStageId && existingIds.has(options.connectFromStageId)) {
    nextEdges.push({ from: options.connectFromStageId, to: newStageId });
  }

  const normalized = normalizeCustomTopology({
    ...topology,
    stages: [...topology.stages, newStage],
    edges: nextEdges,
  });

  return { topology: normalized, newStageId };
}

export function removeStageFromTopology(
  topology: SupplyChainTopology,
  stageId: string,
): SupplyChainTopology | null {
  if (topology.stages.length <= 1) {
    return null;
  }
  const nextStages = topology.stages.filter((s) => s.id !== stageId);
  if (nextStages.length === topology.stages.length) {
    return null;
  }
  const nextEdges = topology.edges.filter((e) => e.from !== stageId && e.to !== stageId);
  return normalizeCustomTopology({
    ...topology,
    stages: nextStages,
    edges: nextEdges,
  });
}

export function updateStageMetadataInTopology(
  topology: SupplyChainTopology,
  stageId: string,
  patch: Partial<
    Pick<
      StageConfig,
      "label" | "capacity" | "variance" | "kind" | "reworkProbability" | "reworkTargetId"
    >
  >,
): SupplyChainTopology {
  const nextStages = topology.stages.map((stage) => {
    if (stage.id !== stageId) {
      return { ...stage };
    }
    const updated: StageConfig = { ...stage };
    if (patch.label !== undefined) {
      updated.label = patch.label;
    }
    if (patch.capacity !== undefined) {
      updated.capacity = Math.max(1, Math.round(patch.capacity));
    }
    if (patch.variance !== undefined) {
      updated.variance = Math.max(0, Math.round(patch.variance));
    }
    if (patch.kind !== undefined) {
      updated.kind = patch.kind;
    }
    if (patch.reworkTargetId !== undefined) {
      if (patch.reworkTargetId === "") {
        delete updated.reworkTargetId;
        updated.reworkProbability = 0;
      } else {
        updated.reworkTargetId = patch.reworkTargetId;
      }
    }
    if (patch.reworkProbability !== undefined) {
      updated.reworkProbability = Math.max(0, Math.min(0.4, patch.reworkProbability));
    }
    return updated;
  });

  return normalizeCustomTopology({
    ...topology,
    stages: nextStages,
  });
}

export function toggleForwardEdge(
  topology: SupplyChainTopology,
  from: string,
  to: string,
): { topology: SupplyChainTopology; added: boolean; error?: string } {
  const exists = topology.edges.some((e) => e.from === from && e.to === to);
  if (exists) {
    const nextEdges = topology.edges.filter((e) => !(e.from === from && e.to === to));
    return {
      topology: normalizeCustomTopology({ ...topology, edges: nextEdges }),
      added: false,
    };
  }

  if (wouldCreateCycle(topology.stages, topology.edges, from, to)) {
    return {
      topology,
      added: false,
      error: "Forward connections must remain acyclic (use Rework for backward loops).",
    };
  }

  return {
    topology: normalizeCustomTopology({
      ...topology,
      edges: [...topology.edges, { from, to }],
    }),
    added: true,
  };
}

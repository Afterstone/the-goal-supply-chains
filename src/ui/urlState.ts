import { cloneTopology, TOPOLOGY_BUILDERS, type TopologyId } from "../engine/topologies";
import type { SimulationConfig } from "../engine/types";

export interface SandboxUrlState {
  topologyId: TopologyId;
  arrivalRate: number;
  dbrEnabled: boolean;
  bufferSize: number;
  ropeWipLimit: number;
  seed: number;
  stageOverrides: Record<
    string,
    { capacity?: number; variance?: number; reworkProbability?: number }
  >;
}

const VALID_TOPOLOGY_IDS = new Set<string>(Object.keys(TOPOLOGY_BUILDERS));

function isTopologyId(value: string): value is TopologyId {
  return VALID_TOPOLOGY_IDS.has(value);
}

/**
 * Serializes a Chapter 6 sandbox SimulationConfig into a compact URL hash string (starting with `#sandbox=`).
 */
export function encodeSandboxHash(config: SimulationConfig): string {
  const topologyId: TopologyId = isTopologyId(config.topology.id)
    ? config.topology.id
    : "combined-org";
  const baseTopology = TOPOLOGY_BUILDERS[topologyId]();
  const baseById = new Map(baseTopology.stages.map((s) => [s.id, s]));

  const params = new URLSearchParams();
  params.set("t", topologyId);
  params.set("a", String(Number(config.arrivalRate.toFixed(2))));
  params.set("dbr", config.dbr.enabled ? "1" : "0");
  params.set("buf", String(config.dbr.bufferSize));
  params.set("rope", String(config.dbr.ropeWipLimit));
  params.set("s", String(config.seed >>> 0));

  const overrideParts: string[] = [];
  for (const stage of config.topology.stages) {
    const base = baseById.get(stage.id);
    if (!base) continue;
    const capChanged = stage.capacity !== base.capacity;
    const varChanged = stage.variance !== base.variance;
    const rewChanged =
      Math.round((stage.reworkProbability ?? 0) * 100) !==
      Math.round((base.reworkProbability ?? 0) * 100);
    if (capChanged || varChanged || rewChanged) {
      const rwPct = Math.round((stage.reworkProbability ?? 0) * 100);
      overrideParts.push(`${stage.id}:${stage.capacity},${stage.variance},${rwPct}`);
    }
  }
  if (overrideParts.length > 0) {
    params.set("st", overrideParts.join(";"));
  }

  return `#sandbox=${params.toString()}`;
}

/**
 * Parses a `#sandbox=...` URL hash into a SimulationConfig, or returns null if absent/invalid.
 */
export function decodeSandboxHash(hash: string): SimulationConfig | null {
  const prefix = "#sandbox=";
  if (!hash.startsWith(prefix)) {
    return null;
  }

  const params = new URLSearchParams(hash.slice(prefix.length));
  const rawTopology = params.get("t");
  if (!rawTopology || !isTopologyId(rawTopology)) {
    return null;
  }

  const topology = cloneTopology(TOPOLOGY_BUILDERS[rawTopology]());
  const arrivalRate = Number(params.get("a") ?? "3");
  const dbrEnabled = params.get("dbr") === "1";
  const bufferSize = Number(params.get("buf") ?? "4");
  const ropeWipLimit = Number(params.get("rope") ?? "10");
  const seed = Number(params.get("s") ?? "707");

  const rawStages = params.get("st");
  if (rawStages) {
    const stageById = new Map(topology.stages.map((s) => [s.id, s]));
    for (const entry of rawStages.split(";")) {
      const [stageId, values] = entry.split(":");
      if (!stageId || !values) continue;
      const stage = stageById.get(stageId);
      if (!stage) continue;
      const [capStr, varStr, rwStr] = values.split(",");
      const cap = Number(capStr);
      const variance = Number(varStr);
      const rwPct = Number(rwStr);
      if (Number.isFinite(cap) && cap >= 0) {
        stage.capacity = Math.round(cap);
      }
      if (Number.isFinite(variance) && variance >= 0) {
        stage.variance = Math.round(variance);
      }
      if (Number.isFinite(rwPct) && rwPct >= 0) {
        stage.reworkProbability = Math.min(0.4, Math.max(0, rwPct / 100));
      }
    }
  }

  return {
    topology,
    arrivalRate: Number.isFinite(arrivalRate) && arrivalRate >= 0 ? arrivalRate : 3,
    dbr: {
      enabled: dbrEnabled,
      bufferSize: Number.isFinite(bufferSize) && bufferSize >= 0 ? Math.round(bufferSize) : 4,
      ropeWipLimit:
        Number.isFinite(ropeWipLimit) && ropeWipLimit >= 1 ? Math.round(ropeWipLimit) : 10,
    },
    seed: Number.isFinite(seed) ? seed >>> 0 : 707,
  };
}

// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { createCombinedOrgTopology } from "../src/engine/topologies";
import { decodeSandboxHash, encodeSandboxHash } from "../src/ui/urlState";

describe("urlState sandbox hash codec", () => {
  it("round-trips topology, stage overrides, DBR, arrival rate, and seed", () => {
    const topology = createCombinedOrgTopology();
    const sharedReview = topology.stages.find((s) => s.id === "shared-review");
    const release = topology.stages.find((s) => s.id === "release");
    if (sharedReview) {
      sharedReview.capacity = 7;
      sharedReview.variance = 2;
    }
    if (release) {
      release.reworkProbability = 0.3;
    }

    const hash = encodeSandboxHash({
      topology,
      arrivalRate: 4.5,
      dbr: { enabled: true, bufferSize: 6, ropeWipLimit: 14 },
      seed: 98765,
    });

    expect(hash.startsWith("#sandbox=")).toBe(true);

    const decoded = decodeSandboxHash(hash);
    expect(decoded).not.toBeNull();
    expect(decoded?.topology.id).toBe("combined-org");
    expect(decoded?.arrivalRate).toBe(4.5);
    expect(decoded?.dbr).toEqual({ enabled: true, bufferSize: 6, ropeWipLimit: 14 });
    expect(decoded?.seed).toBe(98765);

    const decodedReview = decoded?.topology.stages.find((s) => s.id === "shared-review");
    const decodedRelease = decoded?.topology.stages.find((s) => s.id === "release");
    expect(decodedReview?.capacity).toBe(7);
    expect(decodedReview?.variance).toBe(2);
    expect(decodedRelease?.reworkProbability).toBeCloseTo(0.3, 4);
  });

  it("returns null for empty or invalid hashes", () => {
    expect(decodeSandboxHash("")).toBeNull();
    expect(decodeSandboxHash("#chapter-2")).toBeNull();
    expect(decodeSandboxHash("#sandbox=t=unknown-topology")).toBeNull();
  });
});

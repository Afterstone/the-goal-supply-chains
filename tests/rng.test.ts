import { describe, expect, it } from "vitest";
import { createSeededRng } from "../src/engine/rng";

describe("createSeededRng", () => {
  it("produces deterministic sequences for the same seed", () => {
    const a = createSeededRng(42);
    const b = createSeededRng(42);

    const seqA = Array.from({ length: 10 }, () => a());
    const seqB = Array.from({ length: 10 }, () => b());

    expect(seqA).toEqual(seqB);
    for (const value of seqA) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it("diverges for different seeds", () => {
    const a = createSeededRng(1);
    const b = createSeededRng(2);

    expect(a()).not.toEqual(b());
  });
});

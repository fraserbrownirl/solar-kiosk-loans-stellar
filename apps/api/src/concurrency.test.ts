import { describe, expect, it } from "vitest";

import { mapConcurrent } from "./concurrency.js";

describe("mapConcurrent", () => {
  it("preserves order and never exceeds the limit", async () => {
    let active = 0;
    let peak = 0;
    const results = await mapConcurrent([5, 4, 3, 2, 1], 2, async (value) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, value));
      active -= 1;
      return value * 2;
    });
    expect(results).toEqual([10, 8, 6, 4, 2]);
    expect(peak).toBe(2);
  });

  it("rejects when any call fails", async () => {
    const work = mapConcurrent([1, 2], 2, (value) =>
      value === 2 ? Promise.reject(new Error("RPC down")) : Promise.resolve(value),
    );
    await expect(work).rejects.toThrow("RPC down");
  });
});

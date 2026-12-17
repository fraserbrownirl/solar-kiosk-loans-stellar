import { describe, expect, it } from "vitest";

import { queueMethod } from "./queue.js";

describe("reporter contract methods", () => {
  it("maps queue jobs to the deployed contract functions", () => {
    expect(queueMethod("report")).toBe("submit_report");
    expect(queueMethod("close_week")).toBe("close_week");
    expect(queueMethod("bump")).toBe("bump");
  });
});

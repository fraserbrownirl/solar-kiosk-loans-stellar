import { describe, expect, it } from "vitest";

import vectors from "../../../test-vectors/time.json" with { type: "json" };
import {
  DAY_SECONDS,
  DISBURSE_WINDOW_SECONDS,
  GRACE_SECONDS,
  MAX_BACKFILL_SECONDS,
  MONDAY_EPOCH,
  PUBLIC_CLOSE_DELAY_SECONDS,
  utcDayStart,
  WEEK_SECONDS,
  weekReadyAt,
  weekStart,
} from "./time.js";

describe("shared Rust and TypeScript time vectors", () => {
  it("uses the contract constants", () => {
    expect(DAY_SECONDS).toBe(vectors.constants.day);
    expect(WEEK_SECONDS).toBe(vectors.constants.week);
    expect(GRACE_SECONDS).toBe(vectors.constants.grace);
    expect(PUBLIC_CLOSE_DELAY_SECONDS).toBe(vectors.constants.publicCloseDelay);
    expect(MAX_BACKFILL_SECONDS).toBe(vectors.constants.maxBackfill);
    expect(DISBURSE_WINDOW_SECONDS).toBe(vectors.constants.disburseWindow);
    expect(MONDAY_EPOCH).toBe(vectors.constants.mondayEpoch);
  });

  it.each(vectors.weekStarts)(
    "finds the Monday containing $timestamp",
    ({ timestamp, expected }) => {
      expect(weekStart(timestamp)).toBe(expected);
    },
  );

  it.each(vectors.dayStarts)(
    "finds the UTC day containing $timestamp",
    ({ timestamp, expected }) => {
      expect(utcDayStart(timestamp)).toBe(expected);
    },
  );

  it.each(vectors.weekReadyAt)("adds the grace period to $week", ({ week, expected }) => {
    expect(weekReadyAt(week)).toBe(expected);
  });
});

import { describe, expect, it } from "vitest";

import vectors from "../../../test-vectors/time.json" with { type: "json" };
import {
  DAY_SECONDS,
  GRACE_SECONDS,
  MONDAY_EPOCH,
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
    expect(MONDAY_EPOCH).toBe(vectors.constants.mondayEpoch);
  });

  it.each(vectors.weekStarts)("finds the Monday containing $timestamp", ({ timestamp, expected }) => {
    expect(weekStart(timestamp)).toBe(expected);
  });

  it.each(vectors.dayStarts)("finds the UTC day containing $timestamp", ({ timestamp, expected }) => {
    expect(utcDayStart(timestamp)).toBe(expected);
  });

  it.each(vectors.weekReadyAt)("adds the grace period to $week", ({ week, expected }) => {
    expect(weekReadyAt(week)).toBe(expected);
  });
});

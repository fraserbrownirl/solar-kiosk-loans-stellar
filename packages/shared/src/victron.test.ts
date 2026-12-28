import { expect, it } from "vitest";

import { isVictronDemoSite, victronDashboardUrl, victronShareToken } from "./victron.js";

it("opens a shared system without a login", () => {
  expect(victronDashboardUrl("1089342")).toBe(
    "https://vrm.victronenergy.com/installation/1089342/share/eeaab52f",
  );
  expect(victronShareToken("1089342")).toBe("eeaab52f");
  expect(isVictronDemoSite("1089342")).toBe(false);
});

it("opens Victron's own demo systems", () => {
  expect(victronDashboardUrl("209689")).toBe(
    "https://vrm.victronenergy.com/installation/209689/dashboard",
  );
  expect(victronShareToken("209689")).toBeNull();
});

it("offers no link to a private system", () => {
  expect(victronDashboardUrl("42")).toBeNull();
  expect(victronDashboardUrl("")).toBeNull();
});

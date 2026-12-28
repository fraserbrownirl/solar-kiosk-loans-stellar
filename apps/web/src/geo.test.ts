import { describe, expect, it } from "vitest";

import { satelliteMapUrl } from "./geo.js";

describe("loan satellite coordinates", () => {
  it("uses only supplied valid coordinates", () => {
    expect(satelliteMapUrl(-0.14653, 34.12924)).toBe(
      "https://www.google.com/maps/@-0.14653,34.12924,20z/data=!3m1!1e3",
    );
    expect(satelliteMapUrl(0, 0)).toContain("@0,0,20z");
  });

  it("omits missing and invalid coordinates", () => {
    expect(satelliteMapUrl(null, 34)).toBeNull();
    expect(satelliteMapUrl(91, 34)).toBeNull();
    expect(satelliteMapUrl(10, 181)).toBeNull();
    expect(satelliteMapUrl(Number.NaN, 34)).toBeNull();
  });
});

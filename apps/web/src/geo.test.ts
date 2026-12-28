import { describe, expect, it } from "vitest";

import { satelliteMapUrl } from "./geo.js";

describe("loan satellite coordinates", () => {
  it("uses only supplied valid coordinates", () => {
    expect(satelliteMapUrl(-0.14653, 34.12924)).toBe(
      "https://www.google.com/maps?q=-0.14653,34.12924&t=k&z=18",
    );
    expect(satelliteMapUrl(0, 0)).toContain("q=0,0&");
  });

  it("omits missing and invalid coordinates", () => {
    expect(satelliteMapUrl(null, 34)).toBeNull();
    expect(satelliteMapUrl(91, 34)).toBeNull();
    expect(satelliteMapUrl(10, 181)).toBeNull();
    expect(satelliteMapUrl(Number.NaN, 34)).toBeNull();
  });
});

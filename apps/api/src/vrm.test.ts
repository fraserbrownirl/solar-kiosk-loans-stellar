import { DAY_SECONDS } from "@solar/shared";
import { describe, expect, it } from "vitest";

import fixtureJson from "./fixtures/vrm-demo-209689.json" with { type: "json" };
import { parseDailyVrmResponse, solarSeries, VrmClient, type VrmStatsResponse } from "./vrm.js";

const fixture = fixtureJson as unknown as VrmStatsResponse & {
  totals: { total_solar_yield: number };
};
const FIXTURE_DAY = 1_797_984_000;

const DAY = 1_767_225_600;

function response(points: Array<[number, number]>): VrmStatsResponse {
  return { records: { kwh: points, Pc: points } };
}

describe("VRM daily reports", () => {
  it("parses stored Victron demo responses into 24 hourly Wh readings", () => {
    const report = parseDailyVrmResponse(fixture, FIXTURE_DAY);
    expect(report.kind).toBe("report");
    expect(report.readings).toHaveLength(24);
    expect(report.latestDataAt).toBeGreaterThanOrEqual(FIXTURE_DAY + DAY_SECONDS);
  });

  it("bills solar only, matching the total Victron shows on its own dashboard", () => {
    const report = parseDailyVrmResponse(fixture, FIXTURE_DAY);
    const victronWh = Math.round(fixture.totals.total_solar_yield * 1000);
    expect(Math.abs(Number(report.whTotal) - victronWh)).toBeLessThanOrEqual(24);
    expect(report.readings.slice(0, 5)).toEqual([0, 0, 0, 0, 0]);
    const everyFlow = (fixture.records?.kwh || []).reduce((sum, [, kwh]) => sum + kwh, 0);
    expect(everyFlow * 1000).toBeGreaterThan(Number(report.whTotal) * 1.3);
  });

  it("reports zero for an online day without sun and ignores flows Victron marks as absent", () => {
    const report = parseDailyVrmResponse(
      {
        records: {
          kwh: [
            [DAY * 1000, 2],
            [(DAY + DAY_SECONDS) * 1000, 1],
          ],
          Pc: false,
          Pb: [[(DAY + DAY_SECONDS) * 1000, 1]],
        },
      },
      DAY,
    );
    expect(report.kind).toBe("report");
    expect(report.whTotal).toBe(0n);
  });

  it("holds partial days until VRM has a point after day end", () => {
    const report = parseDailyVrmResponse(response([[DAY * 1000 + 3000, 1]]), DAY);
    expect(report.kind).toBe("pending");
    expect(report.whTotal).toBe(0n);
  });

  it("distinguishes an empty completed day from missing data", () => {
    const report = parseDailyVrmResponse(response([[(DAY + DAY_SECONDS) * 1000 + 3000, 0.5]]), DAY);
    expect(report.kind).toBe("no-data");
  });

  it("submits nothing for HTTP 204 responses", async () => {
    const client = new VrmClient({
      mode: "production",
      accessToken: "test-token",
      fetchImpl: async () => new Response(null, { status: 204 }),
    });
    const report = await client.dailyReport("209689", DAY, DAY + DAY_SECONDS);
    expect(report.kind).toBe("pending");
  });

  it("uses exactly one space in the production Token header", async () => {
    let authorization = "";
    const client = new VrmClient({
      mode: "production",
      accessToken: "secret",
      fetchImpl: async (_input, init) => {
        authorization = (init?.headers as Record<string, string>)["x-authorization"] ?? "";
        return new Response(null, { status: 204 });
      },
    });
    await client.hourlyStats("209689", DAY, DAY + DAY_SECONDS);
    expect(authorization).toBe("Token secret");
  });

  it("rejects invalid negative readings instead of reporting them", () => {
    expect(() =>
      parseDailyVrmResponse(
        response([
          [DAY * 1000, -0.1],
          [(DAY + DAY_SECONDS) * 1000, 0.1],
        ]),
        DAY,
      ),
    ).toThrow("Invalid VRM solar reading");
  });

  it("accumulates duplicate readings in the same UTC hour instead of overwriting", () => {
    const report = parseDailyVrmResponse(
      response([
        [DAY * 1000 + 1000, 1.2],
        [DAY * 1000 + 1_800_000, 0.3],
        [(DAY + DAY_SECONDS) * 1000, 0.1],
      ]),
      DAY,
    );
    expect(report.kind).toBe("report");
    expect(report.readings[0]).toBe(1500);
    expect(report.whTotal).toBe(1500n);
  });

  it("rejects non-finite VRM timestamps", () => {
    expect(() =>
      parseDailyVrmResponse(
        response([
          [Number.NaN, 1.0],
          [(DAY + DAY_SECONDS) * 1000, 0.1],
        ]),
        DAY,
      ),
    ).toThrow("Invalid VRM timestamp");
  });

  it("bounds the in-memory energyCache size", async () => {
    let calls = 0;
    const client = new VrmClient({
      mode: "production",
      accessToken: "test-token",
      fetchImpl: async () => {
        calls += 1;
        return new Response(JSON.stringify({ records: { kwh: [] } }), { status: 200 });
      },
    });
    for (let i = 0; i < 260; i += 1) {
      await client.energy("209689", DAY + i, DAY + i + 3600);
    }
    expect(calls).toBe(260);
    // Oldest entry (i=0) should have been evicted once cache exceeded 256 entries
    await client.energy("209689", DAY, DAY + 3600);
    expect(calls).toBe(261);
  });
});

describe("VRM client", () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const demoToken = (exp: number) =>
    `header.${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.signature`;

  function demoClient(respond: (path: string) => Response) {
    const clock = { now: DAY * 1000 };
    const paths: string[] = [];
    const client = new VrmClient({
      mode: "demo",
      baseUrl: "https://vrm.test",
      now: () => clock.now,
      fetchImpl: (input) => {
        const path = (input as string).replace("https://vrm.test", "");
        paths.push(path.split("?")[0]!);
        return Promise.resolve(respond(path));
      },
    });
    return { client, clock, paths };
  }

  it("signs in to the demo once and renews the token before it expires", async () => {
    const { client, clock, paths } = demoClient((path) =>
      path === "/auth/loginAsDemo" ? json({ token: demoToken(DAY + 600) }) : json({}),
    );
    await client.overallStats("1");
    await client.overallStats("1");
    expect(paths.filter((path) => path === "/auth/loginAsDemo")).toHaveLength(1);
    clock.now += 590_000;
    await client.overallStats("1");
    expect(paths.filter((path) => path === "/auth/loginAsDemo")).toHaveLength(2);
  });

  it("surfaces upstream failures", async () => {
    const { client } = demoClient((path) =>
      path === "/auth/loginAsDemo" ? json({ token: "opaque" }) : json({}, 500),
    );
    await expect(client.overallStats("1")).rejects.toThrow("HTTP 500");
    await expect(client.dailyReport("1", DAY, DAY + DAY_SECONDS)).rejects.toThrow("HTTP 500");
    expect(await client.healthy()).toBe(true);
    expect(await demoClient(() => json({}, 503)).client.healthy()).toBe(false);
    expect(await demoClient(() => json({})).client.healthy()).toBe(false);
  });

  it("does not ask VRM about a day that has not ended", async () => {
    const { client, paths } = demoClient(() => json({}));
    expect((await client.dailyReport("1", DAY, DAY + 5)).kind).toBe("pending");
    expect(paths).toEqual([]);
  });

  it("charts solar energy in watt-hours", async () => {
    const at = DAY * 1000;
    const { client } = demoClient((path) =>
      path === "/auth/loginAsDemo"
        ? json({ token: "opaque" })
        : json({ records: { kwh: [[at, 9]], Pc: [[at, 1]], Pb: [[at, 0.25]], Pg: false } }),
    );
    expect(await client.energy("1", DAY, DAY + 3600)).toEqual([{ timestamp: DAY, wh: "1250" }]);
    expect((await client.solarDay("1", DAY)).slice(0, 2)).toEqual([1250, 0]);
  });

  it("lists the equipment on site", async () => {
    const { client } = demoClient((path) =>
      path === "/auth/loginAsDemo"
        ? json({ token: "opaque" })
        : json({
            records: {
              devices: [{ name: "Gateway", productName: "Cerbo GX", lastConnection: 5 }, {}],
            },
          }),
    );
    expect(await client.devices("1")).toEqual([
      { type: "Gateway", product: "Cerbo GX", lastSeen: 5 },
      { type: "Device", product: "Unknown product", lastSeen: null },
    ]);
  });

  it("reads a shared system through its public link, and its location through the account", async () => {
    const requests: Array<[path: string, authorization: string | undefined]> = [];
    const client = new VrmClient({
      mode: "production",
      accessToken: "secret",
      baseUrl: "https://vrm.test",
      fetchImpl: (input, init) => {
        const path = (input as string).replace("https://vrm.test", "").split("?")[0]!;
        const headers = init?.headers as Record<string, string>;
        requests.push([path, headers["x-authorization"]]);
        if (path !== "/auth/verifyshare") return Promise.resolve(json({}));
        expect(JSON.parse(init?.body as string)).toEqual({ idSite: 1089342, token: "eeaab52f" });
        return Promise.resolve(json({ token: "shared" }));
      },
    });
    await client.solarDay("1089342", DAY);
    await client.devices("1089342");
    await client.location("1089342");
    await client.solarDay("42", DAY);
    expect(requests).toEqual([
      ["/auth/verifyshare", undefined],
      ["/installations/1089342/stats", "Bearer shared"],
      ["/installations/1089342/system-overview", "Bearer shared"],
      ["/installations/1089342/widgets/GPS", "Token secret"],
      ["/installations/42/stats", "Token secret"],
    ]);
  });

  it("reports a shared system without an account, through the link lenders use", async () => {
    const { client, paths } = demoClient((path) =>
      json(path === "/auth/verifyshare" ? { token: "shared" } : {}),
    );
    await client.dailyReport("1089342", DAY, DAY + DAY_SECONDS);
    await client.energy("1089342", DAY, DAY + DAY_SECONDS);
    expect(paths).toEqual([
      "/auth/verifyshare",
      "/installations/1089342/stats",
      "/installations/1089342/stats",
    ]);
  });

  it.each([
    ["a fix", -0.14653, 34.12924, 1, { latitude: -0.14653, longitude: 34.12924 }],
    ["no fix", 0, 0, 1, null],
    ["an invalid value", -0.14653, 34.12924, 0, null],
    ["no value", null, null, 1, null],
  ])("reads the location of a system with %s", async (_, lt, lg, isValid, expected) => {
    const { client } = demoClient((path) =>
      path === "/auth/loginAsDemo"
        ? json({ token: "opaque" })
        : json({
            records: {
              data: {
                attributes: {
                  4: { code: "lt", valueFloat: lt, isValid },
                  5: { code: "lg", valueFloat: lg, isValid },
                  hasOldData: false,
                  secondsAgo: { value: null },
                },
              },
            },
          }),
    );
    expect(await client.location("1")).toEqual(expected);
  });

  it("requires a token in production", () => {
    expect(() => new VrmClient({ mode: "production" })).toThrow("VRM_ACCESS_TOKEN");
  });
});

describe("live Victron demo API", () => {
  it.skipIf(process.env.LIVE_VRM_TEST !== "1")(
    "reads and validates a complete real demo day",
    async () => {
      const client = new VrmClient({ mode: "demo" });
      const stats = await client.hourlyStats("209689", DAY, DAY + DAY_SECONDS);
      const points = solarSeries(stats);
      expect(points.length).toBeGreaterThan(0);
      for (const [timestamp, kwh] of points) {
        expect(Number.isFinite(timestamp)).toBe(true);
        expect(Number.isFinite(kwh)).toBe(true);
        expect(kwh).toBeGreaterThanOrEqual(0);
      }
      const report = parseDailyVrmResponse(stats, DAY);
      expect(report.kind).toBe("report");
      expect(report.readings).toHaveLength(24);
      expect(report.readings.every((reading) => Number.isInteger(reading) && reading >= 0)).toBe(
        true,
      );
      expect(report.whTotal).toBeGreaterThan(0n);
      expect(report.latestDataAt).toBeGreaterThanOrEqual(DAY + DAY_SECONDS);
      console.info(
        `[live-vrm] site 209689: ${points.length} points, 24 hourly readings, ${report.whTotal} Wh`,
      );
      expect(await client.location("209689")).toEqual({ latitude: -25.7503, longitude: 151.265 });
    },
    30_000,
  );

  // Our kiosks are not in the demo account, so this passes only through their public share links.
  it.skipIf(process.env.LIVE_VRM_TEST !== "1").each(["1089340", "1089341", "1089342"])(
    "reads shared kiosk %s without an account",
    async (siteId) => {
      const client = new VrmClient({ mode: "demo" });
      const day = Date.UTC(2026, 11, 26) / 1000;
      const readings = await client.solarDay(siteId, day);
      expect(readings.reduce((total, reading) => total + reading, 0)).toBeGreaterThan(0);
      expect(await client.devices(siteId)).not.toEqual([]);
    },
    30_000,
  );
});

import { DAY_SECONDS } from "@solar/shared";

type VrmSeries = Array<[number, number]>;

export interface VrmStatsResponse {
  records?: {
    /** Every energy flow added together, including battery discharge and grid import. Never bill from this. */
    kwh?: VrmSeries | false;
    /** Solar used directly by loads. */
    Pc?: VrmSeries | false;
    /** Solar stored in the battery. */
    Pb?: VrmSeries | false;
    /** Solar exported to the grid. */
    Pg?: VrmSeries | false;
  };
  totals?: Record<string, unknown>;
}

export interface DailyVrmReport {
  kind: "report" | "no-data" | "pending";
  readings: number[];
  whTotal: bigint;
  latestDataAt: number | null;
}

export interface VrmDevice {
  type: string;
  product: string;
  lastSeen: number | null;
}

/**
 * Solar production per timestamp. This matches Victron's own `total_solar_yield`,
 * so a lender who opens the VRM dashboard sees the same figure we report.
 */
export function solarSeries(response: VrmStatsResponse | null): VrmSeries {
  const byTimestamp = new Map<number, number>();
  for (const flow of ["Pc", "Pb", "Pg"] as const) {
    for (const [timestamp, kwh] of response?.records?.[flow] || []) {
      if (!Number.isFinite(timestamp)) {
        throw new Error(`Invalid VRM timestamp: ${String(timestamp)}`);
      }
      if (!Number.isFinite(kwh) || kwh < 0) {
        throw new Error(`Invalid VRM solar reading at ${timestamp}`);
      }
      byTimestamp.set(timestamp, (byTimestamp.get(timestamp) ?? 0) + kwh);
    }
  }
  return [...byTimestamp].sort(([left], [right]) => left - right);
}

const MAX_ENERGY_CACHE_ENTRIES = 256;
const MAX_U32_WH = 4_294_967_295;

export function parseDailyVrmResponse(
  response: VrmStatsResponse | null,
  day: number,
): DailyVrmReport {
  // The combined series shows whether the system was online; only solar is billed.
  const activity = response?.records?.kwh || [];
  let latestDataAt: number | null = null;
  let complete = false;
  let online = false;
  for (const [timestamp] of activity) {
    if (!Number.isFinite(timestamp)) {
      throw new Error(`Invalid VRM timestamp: ${String(timestamp)}`);
    }
    const seconds = Math.floor(timestamp / 1000);
    if (latestDataAt === null || seconds > latestDataAt) latestDataAt = seconds;
    if (seconds >= day + DAY_SECONDS) complete = true;
    if (seconds >= day && seconds < day + DAY_SECONDS) online = true;
  }
  if (!complete || !response) {
    return { kind: "pending", readings: [], whTotal: 0n, latestDataAt };
  }
  if (!online) {
    return { kind: "no-data", readings: [], whTotal: 0n, latestDataAt };
  }
  const readings = hourlySolar(response, day);
  return {
    kind: "report",
    readings,
    whTotal: readings.reduce((total, reading) => total + BigInt(reading), 0n),
    latestDataAt,
  };
}

/** Solar production of one UTC day as 24 whole Wh values. */
function hourlySolar(response: VrmStatsResponse | null, day: number): number[] {
  const readings = Array.from({ length: 24 }, () => 0);
  for (const [timestamp, kwh] of solarSeries(response)) {
    const seconds = Math.floor(timestamp / 1000);
    if (seconds < day || seconds >= day + DAY_SECONDS) continue;
    if (kwh > 4_294_967) {
      throw new Error(`Invalid VRM solar reading at ${timestamp}`);
    }
    const hour = Math.floor((seconds - day) / 3600);
    const next = readings[hour]! + Math.round(kwh * 1000);
    if (next > MAX_U32_WH) {
      throw new Error(`VRM hourly reading overflow at ${timestamp}`);
    }
    readings[hour] = next;
  }
  return readings;
}

export interface VrmClientOptions {
  mode: "demo" | "production";
  baseUrl?: string;
  accessToken?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export class VrmClient {
  private readonly baseUrl: string;
  private readonly productionToken: string | null;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private demoToken: { value: string; expiresAt: number } | null = null;
  private readonly energyCache = new Map<string, { expiresAt: number; value: unknown }>();

  constructor(options: VrmClientOptions) {
    this.baseUrl = options.baseUrl ?? "https://vrmapi.victronenergy.com/v2";
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? (() => Date.now());
    this.productionToken = null;
    if (options.mode === "production") {
      if (!options.accessToken) throw new Error("VRM_ACCESS_TOKEN is required in production mode");
      this.productionToken = options.accessToken;
    }
  }

  private async authorization(): Promise<string> {
    if (this.productionToken) return `Token ${this.productionToken}`;
    if (this.demoToken && this.now() < this.demoToken.expiresAt - 60_000) {
      return `Bearer ${this.demoToken.value}`;
    }
    const response = await this.fetchImpl(`${this.baseUrl}/auth/loginAsDemo`);
    if (!response.ok) throw new Error(`VRM demo login failed with HTTP ${response.status}`);
    const body = (await response.json()) as { token?: string };
    if (!body.token) throw new Error("VRM demo login returned no token");
    let expiresAt = this.now() + 3_600_000;
    try {
      const encoded = body.token.split(".")[1];
      if (encoded) {
        const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as {
          exp?: number;
        };
        if (payload.exp) expiresAt = payload.exp * 1000;
      }
    } catch {
      expiresAt = this.now() + 3_600_000;
    }
    this.demoToken = { value: body.token, expiresAt };
    return `Bearer ${body.token}`;
  }

  private async request(path: string): Promise<Response> {
    return this.fetchImpl(`${this.baseUrl}${path}`, {
      headers: { "x-authorization": await this.authorization() },
      signal: AbortSignal.timeout(30_000),
    });
  }

  async hourlyStats(siteId: string, start: number, end: number): Promise<VrmStatsResponse | null> {
    const query = new URLSearchParams({
      type: "kwh",
      interval: "hours",
      start: String(start),
      end: String(end),
    });
    const response = await this.request(
      `/installations/${encodeURIComponent(siteId)}/stats?${query.toString()}`,
    );
    if (response.status === 204) return null;
    if (!response.ok) throw new Error(`VRM hourly stats failed with HTTP ${response.status}`);
    return (await response.json()) as VrmStatsResponse;
  }

  async dailyReport(siteId: string, day: number, ledgerTime: number): Promise<DailyVrmReport> {
    if (ledgerTime < day + DAY_SECONDS) {
      return { kind: "pending", readings: [], whTotal: 0n, latestDataAt: null };
    }
    return parseDailyVrmResponse(await this.hourlyStats(siteId, day, ledgerTime), day);
  }

  /** The same figures a report for this day would contain. */
  async solarDay(siteId: string, day: number): Promise<number[]> {
    return hourlySolar(await this.hourlyStats(siteId, day, day + DAY_SECONDS - 1), day);
  }

  async overallStats(siteId: string): Promise<Record<string, unknown>> {
    const response = await this.request(
      `/installations/${encodeURIComponent(siteId)}/overallstats`,
    );
    if (!response.ok) throw new Error(`VRM site check failed with HTTP ${response.status}`);
    return (await response.json()) as Record<string, unknown>;
  }

  async devices(siteId: string): Promise<VrmDevice[]> {
    const response = await this.request(
      `/installations/${encodeURIComponent(siteId)}/system-overview`,
    );
    if (!response.ok) throw new Error(`VRM device list failed with HTTP ${response.status}`);
    const body = (await response.json()) as {
      records?: {
        devices?: Array<{ name?: string; productName?: string; lastConnection?: number }>;
      };
    };
    return (body.records?.devices ?? []).map((device) => ({
      type: device.name ?? "Device",
      product: device.productName ?? "Unknown product",
      lastSeen: device.lastConnection ?? null,
    }));
  }

  async energy(
    siteId: string,
    from: number,
    to: number,
  ): Promise<Array<{ timestamp: number; wh: string }>> {
    const now = this.now();
    const key = `${siteId}:${from}:${to}`;
    const cached = this.energyCache.get(key);
    if (cached) {
      if (cached.expiresAt > now) {
        return cached.value as Array<{ timestamp: number; wh: string }>;
      }
      this.energyCache.delete(key);
    }
    const response = await this.hourlyStats(siteId, from, to);
    const value = solarSeries(response).map(([timestamp, kwh]) => ({
      timestamp: Math.floor(timestamp / 1000),
      wh: BigInt(Math.round(kwh * 1000)).toString(),
    }));
    if (this.energyCache.size >= MAX_ENERGY_CACHE_ENTRIES) {
      for (const [entryKey, entry] of this.energyCache) {
        if (entry.expiresAt <= now) this.energyCache.delete(entryKey);
      }
      while (this.energyCache.size >= MAX_ENERGY_CACHE_ENTRIES) {
        const oldestKey = this.energyCache.keys().next().value;
        if (oldestKey === undefined) break;
        this.energyCache.delete(oldestKey);
      }
    }
    this.energyCache.set(key, { expiresAt: now + 900_000, value });
    return value;
  }

  async healthy(): Promise<boolean> {
    try {
      await this.authorization();
      return true;
    } catch {
      return false;
    }
  }
}

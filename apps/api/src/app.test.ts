import {
  DAY_SECONDS,
  type Loan,
  type LoanMetadataInput,
  type VrmSiteCheck,
  WEEK_SECONDS,
} from "@solar/shared";
import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type AppOptions, buildApp } from "./app.js";
import type { StellarService } from "./chain.js";
import { saveLoan, savePosition, saveReport, saveWeek } from "./read-model.js";
import { getLoan, lenderPositions, loanReports, loanWeeks, saveMetadata } from "./repository.js";
import { describeWithDatabase } from "./testing/database.js";
import { activeLoan, CONFIG, MONDAY, WALLET } from "./testing/fixtures.js";
import type { VrmClient } from "./vrm.js";

const ORIGIN = "http://localhost:5173";
const manager = Keypair.random();
const lender = Keypair.random().publicKey();

const METADATA: LoanMetadataInput = {
  display_name: "Nakuru kiosk",
  operator_name: "Operator",
  town: "Nakuru",
  country: "Kenya",
  latitude: -0.3,
  longitude: 36.08,
  description: "Description",
  photo_url: "https://example.com/kiosk.jpg",
  kit_description: "Kit",
  vrm_site_id: "42",
  data_source: "simulation",
};

describeWithDatabase("API", (db) => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let loan: Loan;
  const state = { ready: true };
  const chain = {
    admins: vi.fn<() => Promise<string[]>>(),
    nativeBalance: vi.fn<() => Promise<string>>(),
    loanIds: () => Promise.resolve(["1"]),
    loan: () => Promise.resolve(loan),
    loanSnapshot: () => Promise.resolve({ loan, positions: [], reports: [], weeks: [] }),
    latestLedgerTime: () => Promise.resolve(MONDAY + 3 * DAY_SECONDS),
    claimable: () => Promise.resolve("77"),
    rpc: { getHealth: vi.fn(() => Promise.resolve({ status: "healthy" })) },
  };
  const vrm = {
    healthy: () => Promise.resolve(true),
    overallStats: vi.fn(() => Promise.resolve({})),
    energy: vi.fn(() => Promise.resolve([{ timestamp: MONDAY, wh: "100" }])),
    solarDay: vi.fn(() => Promise.resolve(Array<number>(24).fill(1))),
    location: vi.fn(() => Promise.resolve({ latitude: -0.3, longitude: 36.08 })),
    devices: () => Promise.resolve([{ type: "Gateway", product: "Cerbo GX", lastSeen: null }]),
    dailyReport: vi.fn(() =>
      Promise.resolve({
        kind: "report",
        readings: Array<number>(24).fill(1),
        whTotal: 24n,
        latestDataAt: MONDAY,
      }),
    ),
  };
  const queue = { enqueue: vi.fn(() => Promise.resolve()) };

  const start = (overrides: Partial<AppOptions> = {}) =>
    buildApp({
      config: CONFIG,
      db: db(),
      chain: chain as unknown as StellarService,
      vrm: vrm as unknown as VrmClient,
      queue: queue as unknown as NonNullable<AppOptions["queue"]>,
      allowedOrigin: ORIGIN,
      jwtSecret: "test-secret-that-is-at-least-32-characters",
      isReady: () => state.ready,
      ...overrides,
    });

  beforeEach(async () => {
    vi.stubEnv("LOG_LEVEL", "silent");
    vi.clearAllMocks();
    chain.admins.mockResolvedValue([manager.publicKey()]);
    chain.nativeBalance.mockResolvedValue("100000000");
    state.ready = true;
    loan = activeLoan({ manager: manager.publicKey() });
    app = await start();
  });

  afterEach(() => app.close());

  const post = (url: string, payload: object = {}, headers: Record<string, string> = {}) =>
    app.inject({ method: "POST", url, payload, headers });

  const signIn = async (key = manager) => {
    const wallet = key.publicKey();
    const { id, message } = (await post("/auth/challenge", { wallet })).json<{
      id: string;
      message: string;
    }>();
    const signature = Buffer.from(key.signMessage(message)).toString("base64");
    return { id, wallet, signature };
  };
  const token = (wallet = manager.publicKey()) => ({
    authorization: `Bearer ${app.jwt.sign({ sub: wallet })}`,
  });

  async function seedLoan(): Promise<void> {
    await db().transaction(async (client) => {
      await saveLoan(client, loan);
      await saveMetadata(client, "1", METADATA);
      const position = { contributed: "50000000", claimed: "3", refunded: false };
      await savePosition(client, "1", lender, position);
      await saveReport(client, {
        id: "1",
        day: MONDAY,
        readings: Array<number>(24).fill(1),
        wh_total: "24",
        submitted_at: MONDAY + DAY_SECONDS,
        tx_hash: "a".repeat(64),
      });
      const week = { id: "1", wh_total: "24", due: "100", outstanding: "60", tx_hash: null };
      await saveWeek(client, { ...week, week: MONDAY, paid: "40" });
      await saveWeek(client, { ...week, week: MONDAY + WEEK_SECONDS, paid: "100" });
    });
  }

  describe("public routes", () => {
    // Fastify silently drops response fields that the schema does not list.
    it("returns every field the repository produces", async () => {
      await seedLoan();
      const body = async (url: string) => (await app.inject(url)).json<unknown>();
      const view = await getLoan(db(), "1");
      const weeks = await loanWeeks(db(), "1");
      expect(await body("/config")).toEqual(CONFIG);
      expect(await body("/loans/1")).toEqual(view);
      expect(await body("/loans")).toEqual([view]);
      expect(await body("/loans/1/reports")).toEqual(await loanReports(db(), "1"));
      expect(await body("/loans/1/weeks")).toEqual(weeks);
      expect(await body(`/operators/${WALLET}/loans`)).toEqual([
        { ...view, open_invoices: [weeks[0]] },
      ]);
      const [position] = await lenderPositions(db(), lender);
      expect(await body(`/lenders/${lender}/positions`)).toEqual([
        { ...position, claimable: "77" },
      ]);
      expect(await body(`/loans/1/energy?from=${MONDAY}&to=${MONDAY + 3600}`)).toEqual([
        { timestamp: MONDAY, wh: "100" },
      ]);
    });

    it.each([
      ["/loans/2", 404],
      ["/loans/abc", 400],
      ["/loans/99999999999999999999999", 400],
      ["/lenders/not-a-wallet/positions", 400],
      [`/loans/1/energy?from=10&to=5`, 400],
      [`/loans/1/energy?from=0&to=${400 * DAY_SECONDS}`, 400],
      ["/loans/1/energy", 400],
    ])("answers %s with %i and an error message", async (url, status) => {
      const response = await app.inject(url);
      expect(response.statusCode).toBe(status);
      expect(response.json<{ error: string }>().error).toBeTruthy();
    });

    it("compares a day with Victron's own readings", async () => {
      await seedLoan();
      const url = `/loans/1/victron/${MONDAY}`;
      expect((await app.inject(url)).json()).toEqual({
        siteId: METADATA.vrm_site_id,
        day: MONDAY,
        readings: Array<number>(24).fill(1),
        devices: [{ type: "Gateway", product: "Cerbo GX", lastSeen: null }],
      });
      expect((await app.inject(`/loans/1/victron/${MONDAY + 1}`)).statusCode).toBe(400);
      expect((await app.inject(`/loans/2/victron/${MONDAY}`)).statusCode).toBe(404);
      vrm.solarDay.mockRejectedValueOnce(new Error("VRM returned HTTP 403"));
      expect((await app.inject(url)).statusCode).toBe(502);
    });

    it("is ready only after the first index", async () => {
      expect((await app.inject("/ready")).statusCode).toBe(200);
      state.ready = false;
      expect((await app.inject("/ready")).statusCode).toBe(503);
    });

    it("stays healthy but reports a Stellar RPC outage", async () => {
      chain.rpc.getHealth.mockRejectedValueOnce(new Error("down"));
      const response = await app.inject("/health");
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ database: "healthy", rpc: "unavailable" });
    });

    it("documents a response schema for every route", async () => {
      const { paths } = (await app.inject("/openapi.json")).json<{
        paths: Record<string, Record<string, { summary?: string; responses: object }>>;
      }>();
      const operations = Object.values(paths).flatMap((path) => Object.values(path));
      expect(operations.length).toBeGreaterThanOrEqual(15);
      for (const operation of operations) {
        expect(operation.summary).toBeTruthy();
        expect(JSON.stringify(operation.responses)).toContain("schema");
      }
    });

    it("hides the details of unexpected errors", async () => {
      vrm.energy.mockRejectedValueOnce(new Error("secret internals"));
      await seedLoan();
      const response = await app.inject("/loans/1/energy?from=1&to=2");
      expect(response.statusCode).toBe(500);
      expect(response.json()).toEqual({ error: "Internal server error" });
    });
  });

  describe("sign-in", () => {
    it("exchanges a signed challenge for a token once", async () => {
      const credentials = await signIn();
      const login = await post("/auth/login", credentials);
      expect(login.statusCode).toBe(200);
      const headers = { authorization: `Bearer ${login.json<{ token: string }>().token}` };
      expect((await app.inject({ url: "/admin/reporter", headers })).statusCode).toBe(200);
      expect((await post("/auth/login", credentials)).statusCode).toBe(401);
    });

    it("rejects signatures from another wallet", async () => {
      const { id, wallet } = await signIn();
      const { signature } = await signIn(Keypair.random());
      expect((await post("/auth/login", { id, wallet, signature })).statusCode).toBe(401);
    });

    it("rejects expired challenges", async () => {
      const credentials = await signIn();
      await db().query("UPDATE challenges SET expires_at = 1");
      expect((await post("/auth/login", credentials)).statusCode).toBe(401);
    });

    it("rejects wallets that are not contract admins", async () => {
      const credentials = await signIn(Keypair.random());
      expect((await post("/auth/login", credentials)).statusCode).toBe(403);
    });

    it("rejects other origins", async () => {
      const wallet = manager.publicKey();
      const other = { origin: "https://phishing.example" };
      expect((await post("/auth/challenge", { wallet }, other)).statusCode).toBe(403);
      expect((await post("/auth/login", await signIn(), other)).statusCode).toBe(403);
    });

    it("rejects malformed bodies", async () => {
      expect((await app.inject({ method: "POST", url: "/auth/login" })).statusCode).toBe(400);
      expect((await post("/auth/challenge", { wallet: `G${"A".repeat(55)}` })).statusCode).toBe(
        400,
      );
    });
  });

  describe("admin routes", () => {
    const save = (payload: object = METADATA, headers = token()) =>
      post("/admin/loans/1/metadata", payload, headers);
    const queueReport = (day: number) => post(`/admin/loans/1/reports/${day}`, {}, token());

    it("checks the current admin list on every request", async () => {
      const get = (headers = {}) => app.inject({ url: "/admin/reporter", headers });
      expect((await get()).statusCode).toBe(401);
      expect((await get({ authorization: "Bearer nonsense" })).statusCode).toBe(401);
      const headers = token();
      expect((await get(headers)).json()).toMatchObject({ xlm_balance: "100000000", failures: [] });
      chain.admins.mockResolvedValueOnce([]);
      expect((await get(headers)).statusCode).toBe(403);
      chain.admins.mockRejectedValueOnce(new Error("RPC down"));
      expect((await get(headers)).statusCode).toBe(503);
    });

    it("saves details for a loan the indexer has not seen yet", async () => {
      expect(await getLoan(db(), "1")).toBeNull();
      const response = await save();
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject(METADATA);
    });

    it("lets only the loan's manager change it", async () => {
      loan = { ...loan, manager: WALLET };
      expect((await save()).statusCode).toBe(403);
      expect((await post("/admin/loans/9/metadata", METADATA, token())).statusCode).toBe(404);
    });

    it.each([
      { photo_url: "javascript:alert(1)" },
      { photo_url: "https://example.com/a.jpg');color:red" },
      { latitude: 91 },
      { vrm_site_id: "abc" },
      { display_name: "" },
    ])("rejects %o", async (invalid) => {
      expect((await save({ ...METADATA, ...invalid })).statusCode).toBe(400);
    });

    it("reports unreadable VRM installations as an upstream error", async () => {
      vrm.overallStats.mockRejectedValue(new Error("VRM returned HTTP 403"));
      expect((await save()).statusCode).toBe(502);
      const check = await app.inject({ url: "/admin/vrm/42", headers: token() });
      expect(check.statusCode).toBe(502);
      expect(check.json<{ error: string }>().error).toContain("HTTP 403");
      vrm.overallStats.mockResolvedValue({});
    });

    it("reports where a VRM installation is, when Victron knows", async () => {
      const check = async () =>
        (await app.inject({ url: "/admin/vrm/42", headers: token() })).json<VrmSiteCheck>();
      expect(await check()).toEqual({
        accessible: true,
        location: { latitude: -0.3, longitude: 36.08 },
      });
      vrm.location.mockRejectedValueOnce(new Error("VRM location failed with HTTP 500"));
      expect(await check()).toEqual({ accessible: true, location: null });
    });

    it("queues one day's report", async () => {
      await seedLoan();
      expect((await queueReport(MONDAY)).statusCode).toBe(202);
      expect(queue.enqueue).toHaveBeenCalledWith("1", {
        kind: "report",
        day: MONDAY,
        readings: Array<number>(24).fill(1),
      });
    });

    it("refuses reports the contract would reject", async () => {
      await seedLoan();
      expect((await queueReport(MONDAY + 1)).statusCode).toBe(400);
      expect((await queueReport(MONDAY - DAY_SECONDS)).statusCode).toBe(400);
      loan = { ...loan, next_week: MONDAY + WEEK_SECONDS };
      expect((await queueReport(MONDAY)).statusCode).toBe(409);
      loan = { ...loan, phase: "Repaid" };
      expect((await queueReport(MONDAY)).statusCode).toBe(409);
      expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it("refuses reports when VRM has no data or jobs are disabled", async () => {
      await seedLoan();
      vrm.dailyReport.mockResolvedValueOnce({
        kind: "pending",
        readings: [],
        whTotal: 0n,
        latestDataAt: MONDAY,
      });
      expect((await queueReport(MONDAY)).statusCode).toBe(409);
      await app.close();
      app = await start({ queue: undefined });
      expect((await queueReport(MONDAY)).statusCode).toBe(503);
    });
  });
});

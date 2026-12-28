import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "./api.js";

const respond = (body: unknown, status = 200) => {
  const fetchMock = vi.fn((_url: string, _init: RequestInit) =>
    Promise.resolve(
      new Response(typeof body === "string" ? body : JSON.stringify(body), { status }),
    ),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

describe("api", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sends JSON with the admin token", async () => {
    const fetchMock = respond({ id: "1" });
    await api.saveMetadata("token", "1", { display_name: "Kiosk" } as never);
    const [url, init] = fetchMock.mock.calls[0]!;
    const headers = new Headers(init.headers);
    expect(url).toBe("/api/admin/loans/1/metadata");
    expect(init).toMatchObject({ method: "POST", body: '{"display_name":"Kiosk"}' });
    expect(headers.get("authorization")).toBe("Bearer token");
    expect(headers.get("content-type")).toBe("application/json");
  });

  // Fastify answers 400 to an empty body that claims to be JSON.
  it("does not claim a JSON body when there is none", async () => {
    const fetchMock = respond({ status: "queued" });
    await api.queueReport("token", "1", 86_400);
    expect(new Headers(fetchMock.mock.calls[0]![1].headers).has("content-type")).toBe(false);
  });

  it("surfaces the API's message, or the status when there is none", async () => {
    respond({ error: "Loan not found" }, 404);
    await expect(api.loan("9")).rejects.toThrow("Loan not found");
    respond("<html>Bad gateway</html>", 502);
    await expect(api.loans()).rejects.toThrow("HTTP 502");
  });
});

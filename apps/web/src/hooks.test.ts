import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useAction, useRefresh } from "./hooks.js";

/** A promise per call, settled by the test in any order. */
function deferred() {
  const calls: Array<{ resolve: (value: string) => void; reject: (error: Error) => void }> = [];
  const load = () =>
    new Promise<string>((resolve, reject) => {
      calls.push({ resolve, reject });
    });
  return { calls, load };
}

describe("useRefresh", () => {
  afterEach(() => vi.useRealTimers());

  it("never shows one key's value under another", async () => {
    const { calls, load } = deferred();
    const { result, rerender } = renderHook(({ key }) => useRefresh(load, key), {
      initialProps: { key: "alice" },
    });
    await act(async () => calls[0]!.resolve("alice's loans"));
    expect(result.current.value).toBe("alice's loans");
    rerender({ key: "bob" });
    expect(result.current).toMatchObject({ value: null, loading: true });
    await act(async () => calls[1]!.resolve("bob's loans"));
    expect(result.current.value).toBe("bob's loans");
  });

  it("ignores a slow response that arrives after a newer one", async () => {
    const { calls, load } = deferred();
    const { result } = renderHook(() => useRefresh(load));
    act(() => void result.current.refresh());
    await act(async () => calls[1]!.resolve("new"));
    await act(async () => calls[0]!.resolve("old"));
    expect(result.current.value).toBe("new");
  });

  it("keeps the last value when a refresh fails", async () => {
    vi.useFakeTimers();
    const { calls, load } = deferred();
    const { result } = renderHook(() => useRefresh(load));
    await act(async () => calls[0]!.resolve("loans"));
    act(() => void vi.advanceTimersByTime(10_000));
    await act(async () => calls[1]!.reject(new Error("offline")));
    expect(result.current).toMatchObject({ value: "loans", error: "offline", loading: false });
  });
});

describe("useAction", () => {
  it("reports the result and refreshes afterwards", async () => {
    const refresh = vi.fn(() => Promise.resolve());
    const { result } = renderHook(() => useAction(refresh));
    await act(() => result.current.run("pay", () => Promise.resolve("hash")));
    expect(result.current).toMatchObject({ busy: false, result: "hash", error: "" });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("explains a failure and does not refresh", async () => {
    const refresh = vi.fn(() => Promise.resolve());
    const { result } = renderHook(() => useAction(refresh));
    void act(() => void result.current.run("pay", () => Promise.reject(new Error("no funds"))));
    await waitFor(() => expect(result.current.error).toBe("no funds"));
    expect(refresh).not.toHaveBeenCalled();
  });
});

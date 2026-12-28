import { useCallback, useEffect, useRef, useState } from "react";

import { friendlyError } from "./stellar.js";

const REFRESH_INTERVAL = 10_000;

function useInterval(callback: () => void, milliseconds: number): void {
  useEffect(() => {
    const timer = window.setInterval(callback, milliseconds);
    return () => window.clearInterval(timer);
  }, [callback, milliseconds]);
}

/** Unix seconds, updated often enough for deadlines measured in days. */
export function useNow(): number {
  const read = () => Math.floor(Date.now() / 1000);
  const [now, setNow] = useState(read);
  useInterval(
    useCallback(() => setNow(read()), []),
    REFRESH_INTERVAL,
  );
  return now;
}

/**
 * Loads a value now, every ten seconds, and whenever `key` changes. `key` names what is being
 * loaded, such as a wallet address: a value loaded for another key is never returned, and a slow
 * response never replaces a newer one.
 */
export function useRefresh<T>(load: () => Promise<T>, key = "") {
  const [state, setState] = useState<{ key: string; value: T | null; error: string }>({
    key,
    value: null,
    error: "",
  });
  const latestLoad = useRef(load);
  const started = useRef(0);
  const applied = useRef(0);
  useEffect(() => {
    latestLoad.current = load;
  });

  const refresh = useCallback(async () => {
    const request = (started.current += 1);
    const apply = (update: (previous: T | null) => { value: T | null; error: string }) => {
      if (request < applied.current) return;
      applied.current = request;
      setState((previous) => ({
        key,
        ...update(previous.key === key ? previous.value : null),
      }));
    };
    try {
      const value = await latestLoad.current();
      apply(() => ({ value, error: "" }));
    } catch (reason) {
      // Keep showing the last good value next to the error.
      apply((value) => ({ value, error: friendlyError(reason) }));
    }
  }, [key]);

  useEffect(() => void refresh(), [refresh]);
  useInterval(
    useCallback(() => void refresh(), [refresh]),
    REFRESH_INTERVAL,
  );

  const { value, error } = state.key === key ? state : { value: null, error: "" };
  return { value, error, loading: value === null && !error, refresh };
}

/**
 * Runs one user action at a time and tracks what to show for it. An action resolves to its result,
 * such as a transaction hash, and `onSuccess` reloads whatever the action changed.
 */
export function useAction(onSuccess: () => Promise<unknown>) {
  const [state, setState] = useState({ pending: "", error: "", result: "" });
  const run = async (name: string, action: () => Promise<string>) => {
    setState({ pending: name, error: "", result: "" });
    try {
      const result = await action();
      setState({ pending: name, error: "", result });
      await onSuccess();
      setState({ pending: "", error: "", result });
    } catch (reason) {
      setState({ pending: "", error: friendlyError(reason), result: "" });
    }
  };
  return { ...state, busy: state.pending !== "", run };
}

import { useEffect, useState } from "react";

export function useInterval(callback: () => void, milliseconds: number): void {
  useEffect(() => {
    const timer = window.setInterval(callback, milliseconds);
    return () => window.clearInterval(timer);
  }, [callback, milliseconds]);
}

export function useRefresh<T>(load: () => Promise<T>, dependencies: unknown[] = []) {
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const refresh = async () => {
    try {
      setValue(await load());
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    setLoading(true);
    void refresh();
  }, dependencies);
  useInterval(() => void refresh(), 10_000);
  return { value, error, loading, refresh, setValue };
}

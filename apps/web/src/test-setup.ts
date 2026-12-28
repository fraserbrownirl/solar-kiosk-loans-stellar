import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// jsdom brings its own Uint8Array, which the Stellar SDK does not recognise as one of Node's.
globalThis.Uint8Array = Object.getPrototypeOf(Buffer) as Uint8ArrayConstructor;

if (typeof document !== "undefined") {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });
}

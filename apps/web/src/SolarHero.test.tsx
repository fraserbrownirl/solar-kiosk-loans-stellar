import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { SolarHero } from "./SolarHero.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("adds a kiosk and its lights only after funding finishes, then keeps them on the map", () => {
  vi.useFakeTimers();
  render(<SolarHero />);
  const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
  const map = screen.getByRole("img");
  advance(2500);
  expect(map).toHaveAccessibleName(/4 kiosks serving 460 lights.*97% funded/);
  fireEvent.click(screen.getByRole("button", { name: "Pause simulation" }));
  advance(5000);
  expect(map).toHaveAccessibleName(/97% funded/);
  fireEvent.click(screen.getByRole("button", { name: "Play simulation" }));
  advance(100);
  expect(map).toHaveAccessibleName(/5 kiosks serving 580 lights.*100% funded/);
  advance(1600);
  expect(map).toHaveAccessibleName(/5 kiosks serving 580 lights.*Nakuru/);
});

it("shows the completed map for reduced motion and allows an explicit replay", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  render(<SolarHero />);
  expect(screen.getByRole("img")).toHaveAccessibleName(/16 kiosks/);
  fireEvent.click(screen.getByRole("button", { name: "Replay simulation" }));
  expect(screen.getByRole("img")).toHaveAccessibleName(/4 kiosks/);
});

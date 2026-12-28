import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { SolarHero } from "./SolarHero.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("starts with eight kiosks and adds a kiosk only after its fast funding round finishes", () => {
  vi.useFakeTimers();
  render(<SolarHero />);
  const advance = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  const map = screen.getByRole("img");
  expect(map).toHaveAccessibleName(/8 kiosks serving 950 lights.*Dorze, Ethiopia, 35% funded/);
  advance(1000);
  expect(map).toHaveAccessibleName(/8 kiosks serving 950 lights.*97% funded/);
  fireEvent.click(screen.getByRole("button", { name: "Pause simulation" }));
  advance(5000);
  expect(map).toHaveAccessibleName(/97% funded/);
  fireEvent.click(screen.getByRole("button", { name: "Play simulation" }));
  advance(100);
  expect(map).toHaveAccessibleName(/9 kiosks serving 1050 lights.*100% funded/);
  advance(500);
  expect(map).toHaveAccessibleName(/9 kiosks serving 1050 lights.*Gaoui, Chad, 35% funded/);
});

it("completes the accelerated sequence in under seventeen seconds", () => {
  vi.useFakeTimers();
  render(<SolarHero />);
  act(() => {
    vi.advanceTimersByTime(16800);
  });
  expect(screen.getByRole("img")).toHaveAccessibleName(
    /16 kiosks serving 1900 lights.*Masisi, DR Congo, 100% funded/,
  );
  expect(screen.getByRole("button", { name: "Replay simulation" })).toBeInTheDocument();
});

it("shows the completed map for reduced motion and allows an explicit replay", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  render(<SolarHero />);
  expect(screen.getByRole("img")).toHaveAccessibleName(/16 kiosks/);
  fireEvent.click(screen.getByRole("button", { name: "Replay simulation" }));
  expect(screen.getByRole("img")).toHaveAccessibleName(/8 kiosks/);
});

it("makes every settlement clickable at deep satellite zoom and explains the interaction", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  render(<SolarHero />);
  expect(screen.getByText(/Click any kiosk to explore its village/)).toBeInTheDocument();
  const links = screen.getAllByRole("link", { name: /in Google Maps satellite view$/ });
  expect(links).toHaveLength(16);
  for (const link of links) {
    expect(link).toHaveAttribute("href", expect.stringContaining(",20z/data=!3m1!1e3"));
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noreferrer");
  }
  expect(
    screen.getByRole("link", { name: "Open Kogelo, Kenya in Google Maps satellite view" }),
  ).toHaveAttribute("href", "https://www.google.com/maps/@-0.14653,34.12924,20z/data=!3m1!1e3");
});

it("clips kiosk light clusters to the African land mask", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const { container } = render(<SolarHero />);
  expect(container.querySelector("#kiosk-lights")).toHaveAttribute("mask", "url(#land-mask)");
  expect(container.querySelector("#land-mask image")).toBeInTheDocument();
});

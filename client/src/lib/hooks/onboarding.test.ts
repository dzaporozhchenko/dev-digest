import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const get = vi.fn();
vi.mock("../api", () => ({ api: { get: (...a: unknown[]) => get(...a), post: vi.fn() } }));

import { pollDecision, useOnboardingTour } from "./onboarding";

const gen = { state: "generating" } as never;
const ready = { state: "ready" } as never;

function wrap() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: qc }, children);
}

describe("pollDecision", () => {
  it("polls while generating under 180s, stops after, never when terminal", () => {
    expect(pollDecision(gen, 0, 1000)).toEqual({ intervalMs: 2000, timedOut: false });
    expect(pollDecision(gen, null, 1000)).toEqual({ intervalMs: 2000, timedOut: false });
    expect(pollDecision(gen, 0, 180_000)).toEqual({ intervalMs: false, timedOut: true });
    expect(pollDecision(ready, 0, 1000)).toEqual({ intervalMs: false, timedOut: false });
    expect(pollDecision(undefined, null, 0)).toEqual({ intervalMs: false, timedOut: false });
  });
});

describe("useOnboardingTour", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    get.mockReset();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("polls generating -> ready then makes no further requests", async () => {
    get.mockResolvedValueOnce(gen).mockResolvedValue(ready);
    const { result } = renderHook(() => useOnboardingTour("r1"), { wrapper: wrap() });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(get).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100);
    });
    expect(get).toHaveBeenCalledTimes(2);
    expect(result.current.data).toEqual(ready);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("times out after 180s of generating", async () => {
    get.mockResolvedValue(gen);
    const { result } = renderHook(() => useOnboardingTour("r1"), { wrapper: wrap() });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current.timedOut).toBe(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(181_000);
    });
    expect(result.current.timedOut).toBe(true);
    const n = get.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(get.mock.calls.length).toBe(n);
  });
});

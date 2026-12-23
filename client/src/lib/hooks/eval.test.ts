import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const get = vi.fn();
vi.mock("../api", () => ({ api: { get: (...a: unknown[]) => get(...a), post: vi.fn() } }));

import { runsRefetchInterval, useEvalRuns } from "./eval";

const run = (status: string) => ({ id: "r1", status }) as never;
// stable references so the query result does not change identity between renders
const running = [run("running")];
const done = [run("done")];

function wrap() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: qc }, children);
}

describe("eval hooks", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    get.mockReset();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("AC-34: interval is <= 5s while a run is active, false once all are terminal", () => {
    // queued/running runs keep polling; a terminal-only list stops
    expect(runsRefetchInterval([run("queued")])).toBeLessThanOrEqual(5000);
    expect(runsRefetchInterval(running)).toBe(3000);
    expect(runsRefetchInterval(done)).toBe(false);
    expect(runsRefetchInterval(undefined)).toBe(false);
  });

  it("AC-34: useEvalRuns refetches while running, stops after done", async () => {
    // first response is running, later ones done
    get.mockResolvedValueOnce(running).mockResolvedValue(done);
    renderHook(() => useEvalRuns("a1"), { wrapper: wrap() });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(get).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3100);
    });
    expect(get).toHaveBeenCalledTimes(2);
    // terminal status: no further polling
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(get).toHaveBeenCalledTimes(2);
  });
});

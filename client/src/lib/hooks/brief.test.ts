import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const get = vi.fn();
vi.mock("../api", () => ({ api: { get: (...a: unknown[]) => get(...a), post: vi.fn() } }));

import { usePrBrief } from "./brief";

const gen = { state: "generating" } as never;
const ready = { state: "ready" } as never;

function wrap() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: qc }, children);
}

describe("usePrBrief", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    get.mockReset();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("AC-13: polls generating -> ready then stops; new headSha refetches", async () => {
    get.mockResolvedValueOnce(gen).mockResolvedValue(ready);
    const { rerender } = renderHook(({ sha }) => usePrBrief("p1", sha), {
      wrapper: wrap(),
      initialProps: { sha: "a" },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(get).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100);
    });
    expect(get).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(get).toHaveBeenCalledTimes(2);
    rerender({ sha: "b" });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(get).toHaveBeenCalledTimes(3);
  });

  it("flags timedOut after 120s of generating", async () => {
    get.mockResolvedValue(gen);
    const { result } = renderHook(() => usePrBrief("p1", "a"), { wrapper: wrap() });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(121_000);
    });
    expect(result.current.timedOut).toBe(true);
  });
});

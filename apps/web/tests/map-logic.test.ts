import { describe, expect, it, vi } from "vitest";
import {
  bindPopupCloseLifecycle,
  haveBoundsChangedSignificantly,
  normalizeMapBounds,
  type PopupLifecycleTarget,
} from "../src/lib/map-utils";

function createFakeMapLibrePopup(): PopupLifecycleTarget & { triggerUserClose: () => void } {
  const listeners = new Set<() => void>();
  return {
    on(_event, listener) {
      listeners.add(listener);
    },
    off(_event, listener) {
      listeners.delete(listener);
    },
    remove() {
      // Mirrors maplibre-gl Popup.remove(), which unconditionally fires "close" synchronously
      for (const fn of [...listeners]) fn();
    },
    triggerUserClose() {
      for (const fn of [...listeners]) fn();
    },
  };
}

describe("@festita/web map lifecycle & viewport helpers", () => {
  it("never calls onUserClose during React StrictMode cleanup when popup.remove() fires close", () => {
    const popup = createFakeMapLibrePopup();
    const onUserClose = vi.fn();

    const cleanup = bindPopupCloseLifecycle(popup, onUserClose);
    // Simulate StrictMode effect cleanup calling popup.remove()
    cleanup();

    expect(onUserClose).not.toHaveBeenCalled();
  });

  it("calls onUserClose when the user clicks the popup close button", () => {
    const popup = createFakeMapLibrePopup();
    const onUserClose = vi.fn();

    const cleanup = bindPopupCloseLifecycle(popup, onUserClose);
    popup.triggerUserClose();

    expect(onUserClose).toHaveBeenCalledTimes(1);
    cleanup();
  });

  it("normalizes valid viewport bounds and rejects degenerate 0x0 containers", () => {
    expect(
      normalizeMapBounds({
        north: -23.5123456,
        south: -23.6123456,
        east: -46.6012345,
        west: -46.7212345,
      }),
    ).toEqual({
      north: -23.5123,
      south: -23.6123,
      east: -46.6012,
      west: -46.7212,
    });

    // Collapsed/hidden container bounds must be ignored
    expect(
      normalizeMapBounds({
        north: -23.56,
        south: -23.56,
        east: -46.67,
        west: -46.67,
      }),
    ).toBeNull();
  });

  it("suppresses subpixel jitter while detecting real pan/zoom viewport changes", () => {
    const base = { north: -23.5, south: -23.6, east: -46.6, west: -46.7 };
    expect(haveBoundsChangedSignificantly(null, base)).toBe(true);
    // Tiny 0.0001 deg jitter should be ignored
    expect(
      haveBoundsChangedSignificantly(base, {
        north: -23.5001,
        south: -23.6001,
        east: -46.6001,
        west: -46.7001,
      }),
    ).toBe(false);
    // Real pan should trigger a viewport query
    expect(
      haveBoundsChangedSignificantly(base, {
        north: -23.48,
        south: -23.58,
        east: -46.58,
        west: -46.68,
      }),
    ).toBe(true);
  });
});

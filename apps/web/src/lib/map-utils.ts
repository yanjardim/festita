import {
  haveGeoBoundsChanged,
  normalizeGeoBounds,
  type GeoBounds,
} from "@festita/shared";

export type MapBoundsPayload = GeoBounds;

export const normalizeMapBounds = normalizeGeoBounds;
export const haveBoundsChangedSignificantly = haveGeoBoundsChanged;

export interface PopupLifecycleTarget {
  on(event: "close", listener: () => void): unknown;
  off(event: "close", listener: () => void): unknown;
  remove(): unknown;
}

/**
 * Safely attaches a user-close listener to a MapLibre Popup.
 * MapLibre's `popup.remove()` synchronously fires `"close"`, which under React StrictMode
 * (or during unmount cleanup) would otherwise clear selectedEvent immediately on mount.
 * Detaching the listener + guarding disposal ensures `onUserClose` fires ONLY on genuine user close.
 */
export function bindPopupCloseLifecycle(
  popup: PopupLifecycleTarget,
  onUserClose: () => void,
): () => void {
  let disposing = false;
  const handleClose = () => {
    if (disposing) return;
    onUserClose();
  };

  popup.on("close", handleClose);

  return () => {
    disposing = true;
    popup.off("close", handleClose);
    popup.remove();
  };
}

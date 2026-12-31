import { useEffect, useRef } from "react";
import { onBackButtonPress } from "@tauri-apps/api/app";

/**
 * Android back button closes the topmost overlay (drawer, editor sheet) instead of
 * leaving the app.
 *
 * Registering a back-button handler *replaces* the system behaviour (go back / leave the
 * app), so the handler is only registered while an overlay is open and removed as soon as
 * it closes. When nothing is open the back button behaves exactly as the system default.
 *
 * Other platforms never call the handler (and registering may throw), so failures are ignored.
 */
export function useBackClose(active: boolean, onClose: () => void): void {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let unregister: (() => Promise<void>) | undefined;

    onBackButtonPress(() => closeRef.current())
      .then((listener) => {
        // The overlay may have closed again before registration finished.
        if (cancelled) void listener.unregister();
        else unregister = () => listener.unregister();
      })
      .catch(() => {
        /* not supported on this platform */
      });

    return () => {
      cancelled = true;
      void unregister?.();
    };
  }, [active]);
}

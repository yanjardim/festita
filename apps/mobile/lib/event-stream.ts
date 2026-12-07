import * as React from "react";
import { AppState } from "react-native";
import EventSource from "react-native-sse";
import type { EventRealtimePacket } from "@festita/shared";
import { mobileApi } from "./auth";

type PacketType = EventRealtimePacket["type"];

/**
 * Listens to an event's live update stream (SSE) while the screen is mounted and the app is in
 * the foreground. The library reconnects on its own when the connection drops.
 */
export function useEventStream(slug: string | undefined, onUpdate: (type: PacketType | null) => void) {
  const handler = React.useRef(onUpdate);
  handler.current = onUpdate;

  React.useEffect(() => {
    if (!slug) return;
    let source: EventSource<"update"> | null = null;

    const open = () => {
      if (source) return;
      source = new EventSource<"update">(mobileApi.getEventStreamUrl(slug), { pollingInterval: 4000 });
      source.addEventListener("update", (e) => {
        let type: PacketType | null = null;
        try {
          type = (JSON.parse(e.data ?? "{}") as Partial<EventRealtimePacket>).type ?? null;
        } catch {
          // An unreadable packet still means something changed.
        }
        handler.current(type);
      });
    };
    const close = () => {
      source?.removeAllEventListeners();
      source?.close();
      source = null;
    };

    open();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        open();
        // Catch up on anything missed while in the background.
        handler.current(null);
      } else {
        close();
      }
    });
    return () => {
      sub.remove();
      close();
    };
  }, [slug]);
}

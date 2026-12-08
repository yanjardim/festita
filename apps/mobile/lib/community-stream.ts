import * as React from "react";
import { AppState } from "react-native";
import EventSource from "react-native-sse";
import type { CommunityRealtimePacket } from "@festita/shared";
import { mobileApi, mobileTokenStore } from "./auth";

type PacketType = CommunityRealtimePacket["type"];

export function useCommunityStream(
  slug: string | undefined,
  enabled: boolean,
  onUpdate: (type: PacketType | null) => void,
) {
  const handler = React.useRef(onUpdate);
  handler.current = onUpdate;

  React.useEffect(() => {
    if (!slug || !enabled) return;
    let source: EventSource<"update"> | null = null;
    let cancelled = false;

    const open = async () => {
      if (source || cancelled) return;
      const headers: Record<string, string> = {};
      const token = await mobileTokenStore.getAccessToken();
      if (token) headers.Authorization = `Bearer ${token}`;
      const cookie = mobileTokenStore.getCookieHeader ? await mobileTokenStore.getCookieHeader() : null;
      if (cookie) headers.Cookie = cookie;
      if (cancelled) return;

      source = new EventSource<"update">(mobileApi.getCommunityStreamUrl(slug), {
        pollingInterval: 4000,
        headers,
      });
      source.addEventListener("update", (e) => {
        let type: PacketType | null = null;
        try {
          type = (JSON.parse(e.data ?? "{}") as Partial<CommunityRealtimePacket>).type ?? null;
        } catch {
          // ignore
        }
        handler.current(type);
      });
    };

    const close = () => {
      source?.removeAllEventListeners();
      source?.close();
      source = null;
    };

    void open();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void open();
        handler.current(null);
      } else {
        close();
      }
    });

    return () => {
      cancelled = true;
      sub.remove();
      close();
    };
  }, [slug, enabled]);
}

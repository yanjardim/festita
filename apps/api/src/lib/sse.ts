import { EventEmitter } from "node:events";
import type { CommunityRealtimePacket, EventRealtimePacket } from "@festita/shared";

export class EventRealtimeHub {
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(500);
  }

  publish(slug: string, type: EventRealtimePacket["type"]): void {
    const packet: EventRealtimePacket = {
      type,
      slug,
      timestamp: new Date().toISOString(),
    };
    this.emitter.emit(`event:${slug}`, packet);
  }

  subscribe(slug: string, listener: (packet: EventRealtimePacket) => void): () => void {
    const channel = `event:${slug}`;
    this.emitter.on(channel, listener);
    return () => {
      this.emitter.off(channel, listener);
    };
  }

  publishCommunity(slug: string, type: CommunityRealtimePacket["type"]): void {
    const packet: CommunityRealtimePacket = {
      type,
      slug,
      timestamp: new Date().toISOString(),
    };
    this.emitter.emit(`community:${slug}`, packet);
  }

  subscribeCommunity(slug: string, listener: (packet: CommunityRealtimePacket) => void): () => void {
    const channel = `community:${slug}`;
    this.emitter.on(channel, listener);
    return () => {
      this.emitter.off(channel, listener);
    };
  }
}

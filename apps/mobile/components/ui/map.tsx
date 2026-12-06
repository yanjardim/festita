import * as React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { MapPin } from "lucide-react-native";
import { festitaColors, festitaMapStyles, festitaRadii } from "@festita/design-tokens";
import type { EventCardDto } from "@festita/shared";
import { formatTime24 } from "@/lib/config";

const C = festitaColors.light;

export interface FestitaNativeMapProps {
  events: EventCardDto[];
  selectedId: string | null;
  center: [number, number];
  onSelect: (event: EventCardDto) => void;
}

type MapLibreModule = typeof import("@maplibre/maplibre-react-native");

function tryLoadMapLibre(): MapLibreModule | null {
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) {
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("@maplibre/maplibre-react-native") as MapLibreModule;
    if (mod && "Map" in mod && "Camera" in mod) return mod;
    return null;
  } catch {
    return null;
  }
}

export function FestitaNativeMap({
  events,
  selectedId,
  center,
  onSelect,
}: FestitaNativeMapProps) {
  const ml = React.useMemo(() => tryLoadMapLibre(), []);

  if (ml) {
    const NativeMap = ml.Map;
    const NativeCamera = ml.Camera;
    const NativeMarker = ml.Marker;

    return (
      <View style={styles.container}>
        <NativeMap
          style={styles.map}
          mapStyle={festitaMapStyles.openFreeMapPositron}
          attribution={false}
        >
          <NativeCamera center={center} zoom={12.4} />
          {events.map((evt) => {
            const active = evt.id === selectedId;
            const hasFriends = evt.friendsGoing.length > 0;
            return (
              <NativeMarker
                key={evt.id}
                id={evt.id}
                lngLat={[evt.longitude, evt.latitude]}
              >
                <Pressable
                  onPress={() => onSelect(evt)}
                  style={[
                    styles.pin,
                    hasFriends && !active && styles.pinStage,
                    active && styles.pinActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.pinText,
                      (active || hasFriends) && styles.pinTextLight,
                    ]}
                  >
                    {formatTime24(evt.startsAt)}
                  </Text>
                  {hasFriends && <View style={styles.friendDot} />}
                </Pressable>
              </NativeMarker>
            );
          })}
        </NativeMap>
      </View>
    );
  }

  return (
    <View style={styles.fallbackWrap}>
      <View style={styles.fallbackHeader}>
        <MapPin size={16} color={C.fiesta} />
        <Text style={styles.fallbackTitle}>Nearby spots</Text>
      </View>
      <ScrollView contentContainerStyle={styles.fallbackList}>
        {events.map((evt) => {
          const active = evt.id === selectedId;
          return (
            <Pressable
              key={evt.id}
              onPress={() => onSelect(evt)}
              style={[styles.fallbackRow, active && styles.fallbackRowActive]}
            >
              <View style={[styles.pin, active ? styles.pinActive : styles.pinStage]}>
                <Text style={[styles.pinText, styles.pinTextLight]}>
                  {formatTime24(evt.startsAt)}
                </Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.fallbackEventTitle} numberOfLines={1}>
                  {evt.title}
                </Text>
                <Text style={styles.fallbackSub}>
                  {evt.neighborhood} ({evt.goingCount} going)
                </Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.surfaceMuted },
  map: { flex: 1 },
  pin: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.hairline,
    borderRadius: festitaRadii.pill,
    paddingHorizontal: 11,
    paddingVertical: 6,
    shadowColor: "#0B1F1E",
    shadowOpacity: 0.14,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  pinStage: {
    backgroundColor: C.stage,
    borderColor: C.stage,
  },
  pinActive: {
    backgroundColor: C.fiesta,
    borderColor: C.fiesta,
  },
  pinText: {
    fontSize: 12,
    fontWeight: "800",
    color: C.ink,
  },
  pinTextLight: {
    color: "#FFFFFF",
  },
  friendDot: {
    width: 7,
    height: 7,
    borderRadius: festitaRadii.pill,
    backgroundColor: C.marigold,
  },
  fallbackWrap: {
    flex: 1,
    backgroundColor: C.canvas,
    padding: 16,
  },
  fallbackHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 12,
  },
  fallbackTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: C.ink,
  },
  fallbackList: {
    gap: 10,
    paddingBottom: 185,
  },
  fallbackRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: C.surface,
    padding: 12,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
  },
  fallbackRowActive: {
    borderColor: C.fiesta,
    backgroundColor: C.fiestaTint,
  },
  fallbackEventTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: C.ink,
  },
  fallbackSub: {
    fontSize: 12,
    color: C.graphite,
    marginTop: 2,
  },
});

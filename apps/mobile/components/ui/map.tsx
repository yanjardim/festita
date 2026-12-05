/**
 * Festita Mobile Map component (mobile counterpart to web's mapcn):
 * Wraps @maplibre/maplibre-react-native with free OpenFreeMap vector tiles
 * (zero Google Maps / Mapbox API keys) and falls back cleanly when run inside
 * Expo Go where native C++ MapLibre modules are not linked.
 */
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
  center: [number, number]; // [lng, lat]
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
            return (
              <NativeMarker
                key={evt.id}
                id={evt.id}
                lngLat={[evt.longitude, evt.latitude]}
              >
                <Pressable
                  onPress={() => onSelect(evt)}
                  style={[styles.pin, active && styles.pinActive]}
                >
                  <Text style={[styles.pinText, active && styles.pinTextActive]}>
                    {formatTime24(evt.startsAt)}
                  </Text>
                  {evt.friendsGoing.length > 0 && <View style={styles.friendDot} />}
                </Pressable>
              </NativeMarker>
            );
          })}
        </NativeMap>
      </View>
    );
  }

  // Graceful Expo Go fallback (native MapLibre runs in Expo Dev Build / EAS iOS & Android builds)
  return (
    <View style={styles.fallbackWrap}>
      <View style={styles.fallbackHeader}>
        <MapPin size={16} color={C.fiesta} />
        <Text style={styles.fallbackTitle}>Nearby pins (Expo Dev Build enables live MapLibre tiles)</Text>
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
              <View style={[styles.pin, active && styles.pinActive]}>
                <Text style={[styles.pinText, active && styles.pinTextActive]}>
                  {formatTime24(evt.startsAt)}
                </Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.fallbackEventTitle} numberOfLines={1}>
                  {evt.title}
                </Text>
                <Text style={styles.fallbackSub}>
                  {evt.neighborhood} — {evt.goingCount} going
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
    borderWidth: 1.5,
    borderColor: C.ink,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  pinActive: {
    backgroundColor: C.fiesta,
  },
  pinText: {
    fontSize: 12,
    fontWeight: "800",
    color: C.ink,
  },
  pinTextActive: {
    color: "#FFFFFF",
  },
  friendDot: {
    width: 7,
    height: 7,
    borderRadius: 999,
    backgroundColor: C.marigold,
    borderWidth: 1,
    borderColor: C.ink,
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
    fontSize: 12,
    fontWeight: "700",
    color: C.graphite,
    flex: 1,
  },
  fallbackList: {
    gap: 10,
    paddingBottom: 160,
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
    borderWidth: 1.5,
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

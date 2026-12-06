/**
 * Festita Mobile Map component:
 * - Uses native @maplibre/maplibre-react-native in EAS / custom dev builds
 * - Uses native react-native-maps (Apple Maps on iOS, Google Maps on Android)
 *   inside Expo Go so users always get a real 60fps interactive map on their phone
 * - Falls back cleanly on web or headless environments without native maps.
 */
import * as React from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { MapPin } from "lucide-react-native";
import { festitaColors, festitaMapStyles, festitaRadii } from "@festita/design-tokens";
import type { EventCardDto } from "@festita/shared";
import { useTranslation } from "@festita/i18n";
import { formatTime24 } from "@/lib/config";

const C = festitaColors.light;

export interface FestitaNativeMapProps {
  events: EventCardDto[];
  selectedId: string | null;
  center: [number, number]; // [lng, lat]
  onSelect: (event: EventCardDto) => void;
}

type MapLibreModule = typeof import("@maplibre/maplibre-react-native");
type RNMapsModule = typeof import("react-native-maps");

function tryLoadMapLibre(): MapLibreModule | null {
  if (Platform.OS === "web" || Constants.executionEnvironment === ExecutionEnvironment.StoreClient) {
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

function tryLoadRNMaps(): RNMapsModule | null {
  if (Platform.OS === "web") return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("react-native-maps") as RNMapsModule;
    if (mod && "default" in mod && "Marker" in mod) return mod;
    return null;
  } catch {
    return null;
  }
}

function ExpoGoInteractiveMap({
  rnMaps,
  events,
  selectedId,
  center,
  onSelect,
}: FestitaNativeMapProps & { rnMaps: RNMapsModule }) {
  const MapView = rnMaps.default;
  const Marker = rnMaps.Marker;
  const mapRef = React.useRef<InstanceType<typeof MapView> | null>(null);
  const lastCenterRef = React.useRef<string>(`${center[0]},${center[1]}`);

  const initialRegion = React.useMemo(
    () => ({
      latitude: center[1],
      longitude: center[0],
      latitudeDelta: 0.045,
      longitudeDelta: 0.045,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  React.useEffect(() => {
    const key = `${center[0].toFixed(5)},${center[1].toFixed(5)}`;
    if (key === lastCenterRef.current) return;
    lastCenterRef.current = key;
    mapRef.current?.animateToRegion(
      {
        latitude: center[1],
        longitude: center[0],
        latitudeDelta: 0.04,
        longitudeDelta: 0.04,
      },
      420,
    );
  }, [center]);

  return (
    <View style={styles.container}>
      <MapView
        ref={mapRef}
        style={styles.map}
        initialRegion={initialRegion}
        showsUserLocation
        showsMyLocationButton={false}
        showsCompass={false}
        toolbarEnabled={false}
        mapPadding={{ top: 12, right: 12, bottom: 150, left: 12 }}
      >
        {events.map((evt) => {
          const active = evt.id === selectedId;
          const hasFriends = evt.friendsGoing.length > 0;
          return (
            <Marker
              key={evt.id}
              coordinate={{ latitude: evt.latitude, longitude: evt.longitude }}
              onPress={() => onSelect(evt)}
              tracksViewChanges={false}
              zIndex={active ? 30 : hasFriends ? 15 : 5}
            >
              <View style={styles.markerWrap}>
                <View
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
                </View>
                <View
                  style={[
                    styles.pinTail,
                    hasFriends && !active && styles.pinTailStage,
                    active && styles.pinTailActive,
                  ]}
                />
              </View>
            </Marker>
          );
        })}
      </MapView>
    </View>
  );
}

export function FestitaNativeMap(props: FestitaNativeMapProps) {
  const { t } = useTranslation();
  const ml = React.useMemo(() => tryLoadMapLibre(), []);
  const rnMaps = React.useMemo(() => (ml ? null : tryLoadRNMaps()), [ml]);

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
          <NativeCamera center={props.center} zoom={12.4} />
          {props.events.map((evt) => {
            const active = evt.id === props.selectedId;
            const hasFriends = evt.friendsGoing.length > 0;
            return (
              <NativeMarker
                key={evt.id}
                id={evt.id}
                lngLat={[evt.longitude, evt.latitude]}
              >
                <Pressable
                  onPress={() => props.onSelect(evt)}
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

  if (rnMaps) {
    return <ExpoGoInteractiveMap {...props} rnMaps={rnMaps} />;
  }

  return (
    <View style={styles.fallbackWrap}>
      <View style={styles.fallbackHeader}>
        <MapPin size={16} color={C.fiesta} />
        <Text style={styles.fallbackTitle}>{t("map.allNearby")}</Text>
      </View>
      <ScrollView contentContainerStyle={styles.fallbackList}>
        {props.events.map((evt) => {
          const active = evt.id === props.selectedId;
          return (
            <Pressable
              key={evt.id}
              onPress={() => props.onSelect(evt)}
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
                  {evt.neighborhood} ({t("common.goingCount", { count: evt.goingCount })})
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
  markerWrap: {
    alignItems: "center",
  },
  pin: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: C.surface,
    borderWidth: 1.5,
    borderColor: "#FFFFFF",
    borderRadius: festitaRadii.pill,
    paddingHorizontal: 11,
    paddingVertical: 6,
    shadowColor: "#0B1F1E",
    shadowOpacity: 0.22,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  pinStage: {
    backgroundColor: C.stage,
    borderColor: "#FFFFFF",
  },
  pinActive: {
    backgroundColor: C.fiesta,
    borderColor: "#FFFFFF",
  },
  pinTail: {
    width: 8,
    height: 8,
    marginTop: -4,
    transform: [{ rotate: "45deg" }],
    backgroundColor: C.surface,
  },
  pinTailStage: {
    backgroundColor: C.stage,
  },
  pinTailActive: {
    backgroundColor: C.fiesta,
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

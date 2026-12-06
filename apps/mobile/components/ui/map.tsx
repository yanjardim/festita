/**
 * Festita Mobile Map component (Airbnb-grade viewport sync + clustering):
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
import {
  clusterMapEvents,
  normalizeGeoBounds,
  regionToGeoBounds,
  type EventCardDto,
  type GeoBounds,
} from "@festita/shared";
import { useTranslation } from "@festita/i18n";
import { formatTime24 } from "@/lib/config";

const C = festitaColors.light;

export interface MobileMapBoundsMeta {
  isInitial: boolean;
  isUserAction: boolean;
}

export interface MobileCameraTarget {
  latitude: number;
  longitude: number;
  latitudeDelta?: number;
  longitudeDelta?: number;
  zoom?: number;
  /** If true, moving to this target should NOT trigger a new viewport search (e.g. carousel pan). */
  programmatic?: boolean;
  nonce: number;
}

export interface FestitaNativeMapProps {
  events: EventCardDto[];
  selectedId: string | null;
  visitedIds?: ReadonlySet<string>;
  initialCenter: [number, number]; // [lng, lat]
  cameraTarget?: MobileCameraTarget | null;
  onSelect: (event: EventCardDto) => void;
  onMapPress?: () => void;
  onBoundsChange?: (bounds: GeoBounds, meta: MobileMapBoundsMeta) => void;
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
  visitedIds,
  initialCenter,
  cameraTarget,
  onSelect,
  onMapPress,
  onBoundsChange,
}: FestitaNativeMapProps & { rnMaps: RNMapsModule }) {
  const MapView = rnMaps.default;
  const Marker = rnMaps.Marker;
  const mapRef = React.useRef<InstanceType<typeof MapView> | null>(null);

  const initialRegion = React.useMemo(
    () => ({
      latitude: initialCenter[1],
      longitude: initialCenter[0],
      latitudeDelta: 0.085,
      longitudeDelta: 0.085,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const currentRegionRef = React.useRef(initialRegion);
  const emittedInitialRef = React.useRef(false);
  const programmaticUntilRef = React.useRef(0);
  const lastTargetNonceRef = React.useRef<number | null>(null);
  const lastMarkerTapAtRef = React.useRef(0);

  const [viewportBounds, setViewportBounds] = React.useState<GeoBounds | null>(() =>
    regionToGeoBounds(initialRegion),
  );

  const onBoundsRef = React.useRef(onBoundsChange);
  onBoundsRef.current = onBoundsChange;

  // Animate camera ONLY on explicit targets (Locate Me, cluster zoom, or off-screen carousel swipe)
  React.useEffect(() => {
    if (!cameraTarget || cameraTarget.nonce === lastTargetNonceRef.current) return;
    lastTargetNonceRef.current = cameraTarget.nonce;

    const current = currentRegionRef.current;
    const nextRegion = {
      latitude: cameraTarget.latitude,
      longitude: cameraTarget.longitude,
      latitudeDelta: cameraTarget.latitudeDelta ?? current.latitudeDelta,
      longitudeDelta: cameraTarget.longitudeDelta ?? current.longitudeDelta,
    };

    if (cameraTarget.programmatic) {
      programmaticUntilRef.current = Date.now() + 750;
    }

    mapRef.current?.animateToRegion(nextRegion, 380);
  }, [cameraTarget]);

  const handleMapReady = React.useCallback(() => {
    if (emittedInitialRef.current) return;
    const b = regionToGeoBounds(currentRegionRef.current);
    if (b) {
      emittedInitialRef.current = true;
      setViewportBounds(b);
      onBoundsRef.current?.(b, { isInitial: true, isUserAction: false });
    }
  }, []);

  const handleRegionChangeComplete = React.useCallback(
    (region: {
      latitude: number;
      longitude: number;
      latitudeDelta: number;
      longitudeDelta: number;
    }) => {
      currentRegionRef.current = region;
      const b = regionToGeoBounds(region);
      if (!b) return;
      setViewportBounds(b);

      const isInitial = !emittedInitialRef.current;
      emittedInitialRef.current = true;
      const isUserAction = Date.now() > programmaticUntilRef.current;
      onBoundsRef.current?.(b, { isInitial, isUserAction });
    },
    [],
  );

  const handleClusterPress = React.useCallback(
    (bounds: GeoBounds, latitude: number, longitude: number) => {
      lastMarkerTapAtRef.current = Date.now();
      const latSpan = Math.abs(bounds.north - bounds.south);
      const lngSpan = Math.abs(bounds.east - bounds.west);
      const nextLatDelta = Math.max(latSpan * 1.65, 0.012);
      const nextLngDelta = Math.max(lngSpan * 1.65, 0.012);

      mapRef.current?.animateToRegion(
        {
          latitude,
          longitude,
          latitudeDelta: nextLatDelta,
          longitudeDelta: nextLngDelta,
        },
        380,
      );
    },
    [],
  );

  const clusteredItems = React.useMemo(
    () =>
      clusterMapEvents(events, viewportBounds, {
        cellRatio: 0.095,
        minZoomSpanDeg: 0.015,
        keepUnclusteredId: selectedId,
      }),
    [events, viewportBounds, selectedId],
  );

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
        mapPadding={{ top: 56, right: 12, bottom: 168, left: 12 }}
        onMapReady={handleMapReady}
        onRegionChangeComplete={handleRegionChangeComplete}
        onPress={() => {
          // Guard against Android/iOS bubbling marker tap straight into MapView.onPress
          if (Date.now() - lastMarkerTapAtRef.current < 260) return;
          onMapPress?.();
        }}
      >
        {clusteredItems.map((item) => {
          if (item.type === "cluster") {
            return (
              <Marker
                key={`${item.id}:${item.count}`}
                coordinate={{ latitude: item.latitude, longitude: item.longitude }}
                anchor={{ x: 0.5, y: 0.5 }}
                tracksViewChanges={false}
                zIndex={20}
                onPress={(e) => {
                  e.stopPropagation?.();
                  handleClusterPress(item.bounds, item.latitude, item.longitude);
                }}
              >
                <View style={styles.clusterPin}>
                  <Text style={styles.clusterText}>{item.count}</Text>
                  {item.hasFriends && <View style={styles.friendDot} />}
                </View>
              </Marker>
            );
          }

          const evt = item.event;
          const active = evt.id === selectedId;
          const visited = visitedIds?.has(evt.id) ?? false;
          const hasFriends = evt.friendsGoing.length > 0;
          const stateKey = active ? "sel" : visited ? "vis" : "def";

          return (
            <Marker
              key={`${evt.id}:${stateKey}`}
              coordinate={{ latitude: evt.latitude, longitude: evt.longitude }}
              anchor={{ x: 0.5, y: 0.5 }}
              tracksViewChanges={false}
              zIndex={active ? 40 : hasFriends ? 15 : 5}
              onPress={(e) => {
                e.stopPropagation?.();
                lastMarkerTapAtRef.current = Date.now();
                onSelect(evt);
              }}
            >
              <View
                style={[
                  styles.pin,
                  visited && !active && styles.pinVisited,
                  active && styles.pinActive,
                ]}
              >
                <Text
                  style={[
                    styles.pinText,
                    visited && !active && styles.pinTextVisited,
                    active && styles.pinTextLight,
                  ]}
                >
                  {formatTime24(evt.startsAt)}
                </Text>
                {hasFriends && (
                  <View style={[styles.friendDot, active && styles.friendDotSelected]} />
                )}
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
  const [mlBounds, setMlBounds] = React.useState<GeoBounds | null>(null);
  const mlEmittedInitialRef = React.useRef(false);

  const mlCameraCenter = React.useMemo<[number, number]>(
    () =>
      props.cameraTarget
        ? [props.cameraTarget.longitude, props.cameraTarget.latitude]
        : props.initialCenter,
    [props.cameraTarget, props.initialCenter],
  );

  if (ml) {
    const NativeMap = ml.Map;
    const NativeCamera = ml.Camera;
    const NativeMarker = ml.Marker;
    const clusteredItems = clusterMapEvents(props.events, mlBounds, {
      cellRatio: 0.095,
      minZoomSpanDeg: 0.015,
      keepUnclusteredId: props.selectedId,
    });

    return (
      <View style={styles.container}>
        <NativeMap
          style={styles.map}
          mapStyle={festitaMapStyles.openFreeMapPositron}
          attribution={false}
          onPress={() => props.onMapPress?.()}
          onRegionDidChange={(ev) => {
            const rawBounds = ev?.nativeEvent?.bounds;
            if (!rawBounds || rawBounds.length < 4) return;
            const [west, south, east, north] = rawBounds;
            const normalized = normalizeGeoBounds({
              north,
              south,
              east,
              west,
            });
            if (!normalized) return;
            setMlBounds(normalized);
            const isInitial = !mlEmittedInitialRef.current;
            mlEmittedInitialRef.current = true;
            props.onBoundsChange?.(normalized, {
              isInitial,
              isUserAction: ev?.nativeEvent?.userInteraction ?? true,
            });
          }}
        >
          <NativeCamera center={mlCameraCenter} zoom={props.cameraTarget?.zoom ?? 12.4} />
          {clusteredItems.map((item) => {
            if (item.type === "cluster") {
              return (
                <NativeMarker
                  key={item.id}
                  id={item.id}
                  lngLat={[item.longitude, item.latitude]}
                >
                  <View style={styles.clusterPin}>
                    <Text style={styles.clusterText}>{item.count}</Text>
                    {item.hasFriends && <View style={styles.friendDot} />}
                  </View>
                </NativeMarker>
              );
            }
            const evt = item.event;
            const active = evt.id === props.selectedId;
            const visited = props.visitedIds?.has(evt.id) ?? false;
            const hasFriends = evt.friendsGoing.length > 0;
            return (
              <NativeMarker key={evt.id} id={evt.id} lngLat={[evt.longitude, evt.latitude]}>
                <Pressable
                  onPress={() => props.onSelect(evt)}
                  style={[
                    styles.pin,
                    visited && !active && styles.pinVisited,
                    active && styles.pinActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.pinText,
                      visited && !active && styles.pinTextVisited,
                      active && styles.pinTextLight,
                    ]}
                  >
                    {formatTime24(evt.startsAt)}
                  </Text>
                  {hasFriends && (
                    <View style={[styles.friendDot, active && styles.friendDotSelected]} />
                  )}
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
  pin: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "rgba(11, 31, 30, 0.14)",
    borderRadius: festitaRadii.pill,
    paddingHorizontal: 11,
    paddingVertical: 6,
    shadowColor: "#0B1F1E",
    shadowOpacity: 0.24,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
  pinVisited: {
    backgroundColor: "#EFEAE0",
    borderColor: "rgba(11, 31, 30, 0.18)",
  },
  pinStage: {
    backgroundColor: C.stage,
    borderColor: "#FFFFFF",
  },
  pinActive: {
    backgroundColor: C.fiesta,
    borderWidth: 2,
    borderColor: "#FFFFFF",
    transform: [{ scale: 1.08 }],
  },
  clusterPin: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    minWidth: 38,
    height: 38,
    paddingHorizontal: 11,
    borderRadius: festitaRadii.pill,
    backgroundColor: C.stage,
    borderWidth: 2,
    borderColor: "#FFFFFF",
    shadowColor: "#0B1F1E",
    shadowOpacity: 0.3,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  clusterText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  pinText: {
    fontSize: 12,
    fontWeight: "800",
    color: C.ink,
  },
  pinTextVisited: {
    color: "#3F4E4B",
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
  friendDotSelected: {
    backgroundColor: "#FFE082",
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

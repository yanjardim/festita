import * as React from "react";
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { LocateFixed, MapPin, Search, X } from "lucide-react-native";
import type { GeoPlaceDto } from "@festita/shared";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import { useTranslation } from "@festita/i18n";
import { mobileApi } from "@/lib/auth";
import { requestUserCoords } from "@/lib/location";
import { Input } from "./card";
import { useKeyboardReveal, type ViewRef } from "./keyboard";

const C = festitaColors.light;

type RNMapsModule = typeof import("react-native-maps");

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

export interface MobileLocationPickerProps {
  latitude: number;
  longitude: number;
  initialQuery?: string;
  onCoordinatesChange: (lat: number, lng: number) => void;
  onPlaceResolved: (place: GeoPlaceDto, source: "search" | "map") => void;
}

export function MobileLocationAddressPicker({
  latitude,
  longitude,
  initialQuery = "",
  onCoordinatesChange,
  onPlaceResolved,
}: MobileLocationPickerProps) {
  const { t } = useTranslation();
  const rnMaps = React.useMemo(() => tryLoadRNMaps(), []);
  const mapRef = React.useRef<InstanceType<RNMapsModule["default"]> | null>(null);

  const [query, setQuery] = React.useState(initialQuery);
  const [results, setResults] = React.useState<GeoPlaceDto[]>([]);
  const [showList, setShowList] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [reversing, setReversing] = React.useState(false);
  const skipNextSearchRef = React.useRef(Boolean(initialQuery));
  const lastCoordsRef = React.useRef(`${latitude.toFixed(5)},${longitude.toFixed(5)}`);
  const autocompleteRef = React.useRef<ViewRef>(null);
  const revealAboveKeyboard = useKeyboardReveal();
  const hasVisibleResults = showList && results.length > 0;

  // The dropdown renders below the input; keep it out from behind the keyboard.
  React.useEffect(() => {
    if (hasVisibleResults) revealAboveKeyboard(autocompleteRef.current);
  }, [hasVisibleResults, revealAboveKeyboard]);

  // Animate map whenever coordinates change externally (e.g. selecting a place)
  React.useEffect(() => {
    const key = `${latitude.toFixed(5)},${longitude.toFixed(5)}`;
    if (key === lastCoordsRef.current) return;
    lastCoordsRef.current = key;
    mapRef.current?.animateToRegion(
      {
        latitude,
        longitude,
        latitudeDelta: 0.012,
        longitudeDelta: 0.012,
      },
      380,
    );
  }, [latitude, longitude]);

  // Debounced live address autocomplete via Festita API (Photon / OSM + ViaCEP)
  React.useEffect(() => {
    if (skipNextSearchRef.current) {
      skipNextSearchRef.current = false;
      return;
    }
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setShowList(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await mobileApi.searchPlaces(trimmed, {
          lat: latitude,
          lng: longitude,
          limit: 6,
        });
        if (!cancelled) {
          setResults(res.places);
          setShowList(true);
        }
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, latitude, longitude]);

  const handleSelectPlace = (place: GeoPlaceDto) => {
    skipNextSearchRef.current = true;
    setQuery(place.subtitle ? `${place.title}, ${place.subtitle}` : place.title);
    setResults([]);
    setShowList(false);
    onCoordinatesChange(place.latitude, place.longitude);
    onPlaceResolved(place, "search");
  };

  const handlePinPick = async (lat: number, lng: number) => {
    const fixedLat = Number(lat.toFixed(6));
    const fixedLng = Number(lng.toFixed(6));
    onCoordinatesChange(fixedLat, fixedLng);
    setReversing(true);
    try {
      const res = await mobileApi.reverseGeocode(fixedLat, fixedLng);
      if (res.place) {
        skipNextSearchRef.current = true;
        setQuery(
          res.place.subtitle ? `${res.place.title}, ${res.place.subtitle}` : res.place.title,
        );
        onPlaceResolved(res.place, "map");
      }
    } catch {
      // keep manual pin coords
    } finally {
      setReversing(false);
    }
  };

  const handleLocateMe = async () => {
    setReversing(true);
    try {
      const coords = await requestUserCoords();
      if (coords) {
        await handlePinPick(coords.latitude, coords.longitude);
      }
    } finally {
      setReversing(false);
    }
  };

  const MapView = rnMaps?.default;
  const Marker = rnMaps?.Marker;

  return (
    <View style={styles.wrap}>
      <View style={styles.headerRow}>
        <Text style={styles.label}>{t("create.pinSpotTitle")}</Text>
        <Pressable
          onPress={() => void handleLocateMe()}
          disabled={reversing}
          style={styles.locateChip}
        >
          {reversing ? (
            <ActivityIndicator size="small" color={C.fiesta} />
          ) : (
            <LocateFixed size={13} color={C.fiesta} />
          )}
          <Text style={styles.locateText}>{t("create.useMyLocation")}</Text>
        </Pressable>
      </View>

      {/* Autocomplete Input + results, revealed together above the keyboard */}
      <View ref={autocompleteRef} style={styles.autocomplete}>
        <View style={styles.searchWrap}>
          <Search size={16} color={C.graphite} style={styles.searchIcon} />
          <Input
            placeholder={t("create.searchSpotPlaceholder")}
            value={query}
            onChangeText={setQuery}
            style={styles.searchInput}
          />
          {loading ? (
            <ActivityIndicator size="small" color={C.fiesta} style={styles.rightIcon} />
          ) : query.length > 0 ? (
            <Pressable
              onPress={() => {
                setQuery("");
                setResults([]);
                setShowList(false);
              }}
              style={styles.rightIcon}
              accessibilityLabel={t("common.reset")}
            >
              <X size={15} color={C.graphite} />
            </Pressable>
          ) : null}
        </View>

        {/* Autocomplete Results Dropdown */}
        {showList && (
          <View style={styles.resultsCard}>
            {loading && results.length === 0 ? (
              <Text style={styles.emptyText}>{t("create.searchingPlaces")}</Text>
            ) : results.length === 0 ? (
              <Text style={styles.emptyText}>{t("create.noPlacesFound")}</Text>
            ) : (
              results.map((place, idx) => (
                <React.Fragment key={place.id}>
                  {idx > 0 && <View style={styles.divider} />}
                  <Pressable
                    onPress={() => handleSelectPlace(place)}
                    style={styles.resultRow}
                  >
                    <MapPin size={15} color={C.fiesta} style={{ marginTop: 2 }} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.resultTitle} numberOfLines={1}>
                        {place.title}
                      </Text>
                      {place.subtitle ? (
                        <Text style={styles.resultSub} numberOfLines={1}>
                          {place.subtitle}
                        </Text>
                      ) : null}
                    </View>
                  </Pressable>
                </React.Fragment>
              ))
            )}
          </View>
        )}
      </View>

      {/* Interactive Pin Map */}
      {MapView && Marker ? (
        <View style={styles.mapFrame}>
          <MapView
            ref={mapRef}
            style={styles.map}
            initialRegion={{
              latitude,
              longitude,
              latitudeDelta: 0.018,
              longitudeDelta: 0.018,
            }}
            showsCompass={false}
            toolbarEnabled={false}
            onPress={(e) => {
              const { latitude: lat, longitude: lng } = e.nativeEvent.coordinate;
              void handlePinPick(lat, lng);
            }}
          >
            <Marker
              coordinate={{ latitude, longitude }}
              draggable
              onDragEnd={(e) => {
                const { latitude: lat, longitude: lng } = e.nativeEvent.coordinate;
                void handlePinPick(lat, lng);
              }}
            >
              <View style={styles.pinDot}>
                <MapPin size={15} color="#FFFFFF" />
              </View>
            </Marker>
          </MapView>
        </View>
      ) : null}

      <View style={styles.footerRow}>
        <Text style={styles.hintText}>{t("create.tapMapHint")}</Text>
        <Text style={styles.coordText}>
          {latitude.toFixed(4)}, {longitude.toFixed(4)}
        </Text>
      </View>
    </View>
  );
}

export function MobileVenueMiniMap({
  latitude,
  longitude,
  label,
  addressHidden,
}: {
  latitude: number;
  longitude: number;
  label: string;
  addressHidden: boolean;
}) {
  const { t } = useTranslation();
  const rnMaps = React.useMemo(() => tryLoadRNMaps(), []);
  const MapView = rnMaps?.default;
  const Marker = rnMaps?.Marker;

  const openDirections = () => {
    const encodedLabel = encodeURIComponent(label);
    const url =
      Platform.OS === "ios"
        ? `http://maps.apple.com/?ll=${latitude},${longitude}&q=${encodedLabel}`
        : `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=16/${latitude}/${longitude}`;
    void Linking.openURL(url);
  };

  if (!MapView || !Marker) return null;

  return (
    <View style={styles.miniCard}>
      <View style={styles.miniMapWrap}>
        <MapView
          style={styles.map}
          region={{
            latitude,
            longitude,
            latitudeDelta: addressHidden ? 0.032 : 0.01,
            longitudeDelta: addressHidden ? 0.032 : 0.01,
          }}
          scrollEnabled={false}
          zoomEnabled={false}
          rotateEnabled={false}
          pitchEnabled={false}
          toolbarEnabled={false}
        >
          <Marker coordinate={{ latitude, longitude }}>
            <View style={styles.pinDot}>
              <MapPin size={15} color="#FFFFFF" />
            </View>
          </Marker>
        </MapView>
      </View>
      <View style={styles.miniFooter}>
        <Text style={styles.miniLabel} numberOfLines={1}>
          {label}
        </Text>
        {!addressHidden && (
          <Pressable onPress={openDirections}>
            <Text style={styles.directionsLink}>{t("eventDetail.openDirections")}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  autocomplete: { gap: 8 },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  label: { fontSize: 12, fontWeight: "700", color: C.ink },
  locateChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: festitaRadii.pill,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.hairline,
  },
  locateText: { fontSize: 11, fontWeight: "700", color: C.ink },
  searchWrap: { position: "relative", justifyContent: "center" },
  searchIcon: { position: "absolute", left: 13, zIndex: 2 },
  searchInput: { paddingLeft: 38, paddingRight: 36 },
  rightIcon: { position: "absolute", right: 12, zIndex: 2, padding: 4 },
  resultsCard: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    overflow: "hidden",
  },
  resultRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  resultTitle: { fontSize: 13, fontWeight: "700", color: C.ink },
  resultSub: { fontSize: 11, color: C.graphite, marginTop: 1 },
  divider: { height: 1, backgroundColor: C.hairline },
  emptyText: { fontSize: 12, color: C.graphite, padding: 12 },
  mapFrame: {
    height: 190,
    borderRadius: festitaRadii.poster,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surfaceMuted,
  },
  map: { flex: 1 },
  pinDot: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: C.fiesta,
    borderWidth: 2,
    borderColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#0B1F1E",
    shadowOpacity: 0.28,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  footerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  hintText: { fontSize: 11, color: C.graphite, flex: 1 },
  coordText: { fontSize: 11, fontWeight: "600", color: C.graphite },
  miniCard: {
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
    overflow: "hidden",
  },
  miniMapWrap: {
    height: 150,
    width: "100%",
    backgroundColor: C.surfaceMuted,
  },
  miniFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderTopWidth: 1,
    borderTopColor: C.hairline,
  },
  miniLabel: { fontSize: 12, color: C.graphite, flex: 1 },
  directionsLink: { fontSize: 12, fontWeight: "700", color: C.fiesta },
});

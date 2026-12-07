import * as React from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { ChevronDown, LocateFixed, MapPin, Navigation, Search, X } from "lucide-react-native";
import type { GeoPlaceDto } from "@festita/shared";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import { useTranslation } from "@festita/i18n";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { mobileApi } from "@/lib/auth";
import {
  geoPlaceToMobileSavedHome,
  useMobileLocation,
  type MobileSavedHomeLocation,
} from "@/lib/user-location";
import { KeyboardSheetAvoider, useKeyboardReveal, type ViewRef } from "./keyboard";

const C = festitaColors.light;

export interface MobileHomeLocationPickerProps {
  value: string;
  onChangeText?: (next: string) => void;
  onSelect: (place: MobileSavedHomeLocation) => void;
  onClear?: () => void;
  placeholder?: string;
}

export function MobileHomeLocationPicker({
  value,
  onChangeText,
  onSelect,
  onClear,
  placeholder,
}: MobileHomeLocationPickerProps) {
  const { t } = useTranslation();
  const [query, setQuery] = React.useState(value);
  const [focused, setFocused] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [results, setResults] = React.useState<GeoPlaceDto[]>([]);
  const wrapRef = React.useRef<ViewRef>(null);
  const revealAboveKeyboard = useKeyboardReveal();
  const showResults = focused && results.length > 0;

  React.useEffect(() => {
    setQuery(value);
  }, [value]);

  // Suggestions render below the input; make sure they aren't hidden behind the keyboard.
  React.useEffect(() => {
    if (showResults) revealAboveKeyboard(wrapRef.current);
  }, [showResults, revealAboveKeyboard]);

  React.useEffect(() => {
    const trimmed = query.trim();
    if (!focused || trimmed.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(() => {
      setLoading(true);
      mobileApi
        .searchPlaces(trimmed, { mode: "discovery", limit: 5 })
        .then((res) => {
          if (!cancelled) setResults(res.places);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 240);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, focused]);

  return (
    <View ref={wrapRef} style={styles.pickerWrap}>
      <View style={styles.inputRow}>
        <MapPin size={16} color={C.graphite} />
        <TextInput
          value={query}
          onFocus={() => setFocused(true)}
          onChangeText={(txt) => {
            setQuery(txt);
            setFocused(true);
            onChangeText?.(txt);
          }}
          placeholder={placeholder ?? t("common.searchCityPlaceholder")}
          placeholderTextColor={C.graphite}
          style={styles.input}
        />
        {loading ? (
          <ActivityIndicator size="small" color={C.fiesta} />
        ) : query.length > 0 ? (
          <Pressable
            onPress={() => {
              setQuery("");
              setResults([]);
              onChangeText?.("");
              onClear?.();
            }}
            hitSlop={8}
            accessibilityLabel={t("common.reset")}
          >
            <X size={16} color={C.graphite} />
          </Pressable>
        ) : null}
      </View>

      {showResults && (
        <View style={styles.resultsBox}>
          {results.map((place, idx) => (
            <React.Fragment key={place.id}>
              {idx > 0 && <View style={styles.resultDivider} />}
              <Pressable
                onPress={() => {
                  const saved = geoPlaceToMobileSavedHome(place);
                  setQuery(saved.label);
                  setFocused(false);
                  setResults([]);
                  onSelect(saved);
                }}
                style={styles.resultRow}
              >
                <MapPin size={14} color={C.fiesta} />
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
          ))}
        </View>
      )}
    </View>
  );
}

export function MobileLocationHeaderPill() {
  const { t } = useTranslation();
  const {
    locationLabel,
    homeLocation,
    source,
    status,
    requestLocation,
    setHomeLocation,
    clearHomeLocation,
  } = useMobileLocation();

  const insets = useSafeAreaInsets();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [results, setResults] = React.useState<GeoPlaceDto[]>([]);

  React.useEffect(() => {
    const trimmed = query.trim();
    if (!open || trimmed.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(() => {
      setLoading(true);
      mobileApi
        .searchPlaces(trimmed, { mode: "discovery", limit: 6 })
        .then((res) => {
          if (!cancelled) setResults(res.places);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 240);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open]);

  const sourceDescription =
    source === "gps"
      ? t("common.locationSourceGps")
      : source === "home"
        ? t("common.locationSourceHome")
        : source === "ip"
          ? t("common.locationSourceIp")
          : null;

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        style={styles.headerPill}
        accessibilityLabel={t("common.yourLocation")}
      >
        <Navigation size={11} color={C.marigold} strokeWidth={2.4} />
        <Text style={styles.headerPillText} numberOfLines={1}>
          {locationLabel ?? t("common.setYourCity")}
        </Text>
        <ChevronDown size={12} color={C.stageMuted} />
      </Pressable>

      <Modal
        visible={open}
        transparent
        animationType="slide"
        onRequestClose={() => setOpen(false)}
      >
        {/* Backdrop lives on the avoider so the area above the lifted sheet stays dimmed. */}
        <KeyboardSheetAvoider style={styles.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setOpen(false)}
            accessibilityLabel={t("common.cancel")}
          />
          <View style={[styles.modalSheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>{t("common.yourLocation")}</Text>
                {sourceDescription ? (
                  <Text style={styles.modalSub}>
                    {locationLabel ? `${locationLabel} — ${sourceDescription}` : sourceDescription}
                  </Text>
                ) : null}
              </View>
              <Pressable
                onPress={() => setOpen(false)}
                style={styles.modalClose}
                accessibilityLabel={t("common.cancel")}
              >
                <X size={16} color={C.ink} />
              </Pressable>
            </View>

            <View style={styles.modalSearchRow}>
              <Search size={16} color={C.graphite} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder={t("common.searchCityPlaceholder")}
                placeholderTextColor={C.graphite}
                autoFocus
                style={styles.input}
              />
              {loading && <ActivityIndicator size="small" color={C.fiesta} />}
            </View>

            <ScrollView
              style={styles.modalResults}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
            >
              {results.map((place, idx) => (
                <React.Fragment key={place.id}>
                  {idx > 0 && <View style={styles.resultDivider} />}
                  <Pressable
                    onPress={async () => {
                      await setHomeLocation(geoPlaceToMobileSavedHome(place));
                      setQuery("");
                      setResults([]);
                      setOpen(false);
                    }}
                    style={styles.resultRow}
                  >
                    <MapPin size={15} color={C.fiesta} />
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
              ))}
            </ScrollView>

            <View style={styles.modalActions}>
              <Pressable
                onPress={async () => {
                  await requestLocation();
                  setOpen(false);
                }}
                style={styles.gpsBtn}
              >
                <LocateFixed size={15} color={C.fiesta} />
                <Text style={styles.gpsBtnText}>
                  {status === "locating" ? t("common.locating") : t("common.useCurrentLocation")}
                </Text>
              </Pressable>

              {status === "denied" && (
                <Text style={styles.hintText}>{t("common.locationDeniedHint")}</Text>
              )}

              {homeLocation && (
                <Pressable
                  onPress={async () => {
                    await clearHomeLocation();
                    setOpen(false);
                  }}
                  style={styles.clearBtn}
                >
                  <Text style={styles.clearBtnText}>{t("common.clearLocation")}</Text>
                </Pressable>
              )}
            </View>
          </View>
        </KeyboardSheetAvoider>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  pickerWrap: { gap: 6 },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: C.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.hairline,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  input: {
    flex: 1,
    fontSize: 14,
    color: C.ink,
    paddingVertical: 0,
  },
  resultsBox: {
    backgroundColor: C.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.hairline,
    overflow: "hidden",
  },
  resultRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  resultDivider: { height: 1, backgroundColor: C.hairline },
  resultTitle: { fontSize: 14, fontWeight: "700", color: C.ink },
  resultSub: { fontSize: 12, color: C.graphite, marginTop: 1 },
  headerPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: festitaRadii.pill,
    backgroundColor: "rgba(248, 246, 241, 0.1)",
    borderWidth: 1,
    borderColor: "rgba(248, 246, 241, 0.16)",
    maxWidth: 155,
  },
  headerPillText: {
    fontSize: 11,
    fontWeight: "700",
    color: C.stageInk,
    flexShrink: 1,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(11, 31, 30, 0.55)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    backgroundColor: C.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 10,
    gap: 12,
    maxHeight: "88%",
  },
  modalHandle: {
    width: 38,
    height: 4,
    borderRadius: 999,
    backgroundColor: C.hairline,
    alignSelf: "center",
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
  },
  modalTitle: { fontSize: 17, fontWeight: "800", color: C.ink },
  modalSub: { fontSize: 12, color: C.graphite, marginTop: 2 },
  modalClose: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: C.surfaceMuted,
    alignItems: "center",
    justifyContent: "center",
  },
  modalSearchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: C.canvas,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: C.hairline,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  // Shrinks (instead of overflowing) when the keyboard leaves little room for the sheet.
  modalResults: { maxHeight: 240, flexGrow: 0, flexShrink: 1 },
  modalActions: {
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: C.hairline,
    paddingTop: 12,
  },
  gpsBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: C.surfaceMuted,
    borderWidth: 1,
    borderColor: C.hairline,
    borderRadius: 12,
    paddingVertical: 11,
  },
  gpsBtnText: { fontSize: 13, fontWeight: "700", color: C.ink },
  hintText: { fontSize: 12, color: C.graphite, textAlign: "center", lineHeight: 17 },
  clearBtn: { alignItems: "center", paddingVertical: 6 },
  clearBtnText: { fontSize: 12, fontWeight: "600", color: C.graphite },
});

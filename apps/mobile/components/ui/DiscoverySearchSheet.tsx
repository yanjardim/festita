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
import { SafeAreaView } from "react-native-safe-area-context";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  Building2,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Globe,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Search,
  Sparkles,
  Tag,
  X,
} from "lucide-react-native";
import {
  TIME_FILTERS,
  countInclusiveDays,
  dateKeysToIsoBounds,
  getPresetCalendarDates,
  matchCategoriesForQuery,
  parseLocalDateKey,
  scoreEventSearchMatch,
  toLocalDateKey,
  type EventCardDto,
  type EventCategory,
  type EventSuggestionDto,
  type GeoPlaceDto,
  type GeoPlaceType,
  type TimeFilter,
  type VenueSuggestionDto,
} from "@festita/shared";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import {
  formatMonthYear,
  formatShortDate,
  formatTime24,
  getWeekdayHeaders,
  normalizeLocale,
  useTranslation,
  type SupportedLocale,
} from "@festita/i18n";
import { mobileApi } from "@/lib/auth";
import { useDiscoverySearch } from "@/lib/discovery-search";
import { useMobileLocation } from "@/lib/user-location";
import { KeyboardSheetAvoider } from "./keyboard";

const C = festitaColors.light;

const PLACE_TYPE_KEYS: Record<GeoPlaceType, string> = {
  country: "discover.placeTypeCountry",
  state: "discover.placeTypeState",
  city: "discover.placeTypeCity",
  neighborhood: "discover.placeTypeNeighborhood",
  street: "discover.placeTypeStreet",
  venue: "discover.placeTypeVenue",
};

function buildMonthGrid(year: number, month: number): (Date | null)[] {
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = [];
  for (let i = 0; i < firstDay; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d));
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

function formatCompactDate(d: Date, locale: SupportedLocale): string {
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(d);
}

function formatWeekdayDate(d: Date, locale: SupportedLocale): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(d);
}

function formatMobileWhenSummary(
  timeFilter: TimeFilter,
  dateFrom: string | null,
  dateTo: string | null,
  locale: SupportedLocale,
  t: (key: string) => string,
): { label: string; isActive: boolean } {
  if (dateFrom) {
    const start = parseLocalDateKey(dateFrom);
    const end = dateTo ? parseLocalDateKey(dateTo) : null;
    if (start && end && dateTo !== dateFrom) {
      return {
        label: `${formatCompactDate(start, locale)} – ${formatCompactDate(end, locale)}`,
        isActive: true,
      };
    }
    if (start) {
      return { label: formatWeekdayDate(start, locale), isActive: true };
    }
  }
  if (timeFilter !== "all") {
    return { label: t(`timeFilters.${timeFilter}`), isActive: true };
  }
  return { label: t("discover.searchWhenPlaceholder"), isActive: false };
}

function PlaceIcon({ type, color }: { type: GeoPlaceType; color: string }) {
  switch (type) {
    case "country":
      return <Globe size={16} color={color} />;
    case "state":
      return <MapIcon size={16} color={color} />;
    case "city":
      return <Building2 size={16} color={color} />;
    case "neighborhood":
      return <Compass size={16} color={color} />;
    default:
      return <MapPin size={16} color={color} />;
  }
}

export function DiscoverySearchTrigger({
  onPress,
  onDark = false,
}: {
  onPress: () => void;
  onDark?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const locale = normalizeLocale(i18n.language);
  const {
    query,
    locationMode,
    placeLabel,
    timeFilter,
    dateFrom,
    dateTo,
    setQuery,
    selectAnywhere,
    selectTimePreset,
  } = useDiscoverySearch();

  const whereSummary =
    locationMode === "place" && placeLabel
      ? placeLabel
      : locationMode === "map_area"
        ? t("discover.mapArea")
        : t("discover.anywhere");

  const whenSummary = formatMobileWhenSummary(timeFilter, dateFrom, dateTo, locale, (k) =>
    t(k as never),
  );

  const hasActive = Boolean(query.trim()) || locationMode === "place" || whenSummary.isActive;

  return (
    <Pressable
      onPress={onPress}
      style={[styles.triggerPill, onDark && styles.triggerPillDark]}
      accessibilityRole="button"
      accessibilityLabel={t("discover.searchModalTitle")}
    >
      <View style={[styles.triggerIconWrap, onDark && styles.triggerIconWrapDark]}>
        <Search size={15} color={onDark ? "#FFFFFF" : C.fiesta} />
      </View>
      <View style={styles.triggerCopy}>
        <Text
          style={[styles.triggerTitle, onDark && styles.triggerTitleDark]}
          numberOfLines={1}
        >
          {query.trim() ? query.trim() : t("discover.searchCompactEmpty")}
        </Text>
        <Text
          style={[styles.triggerSub, onDark && styles.triggerSubDark]}
          numberOfLines={1}
        >
          {whereSummary} · {whenSummary.label}
        </Text>
      </View>
      {hasActive ? (
        <Pressable
          onPress={(e) => {
            e.stopPropagation();
            setQuery("");
            if (locationMode === "place") selectAnywhere();
            if (whenSummary.isActive) selectTimePreset("all");
          }}
          hitSlop={8}
          style={[styles.triggerClearBtn, onDark && styles.triggerClearBtnDark]}
          accessibilityLabel={t("common.reset")}
        >
          <X size={13} color={onDark ? C.stageInk : C.ink} />
        </Pressable>
      ) : null}
    </Pressable>
  );
}

export function DiscoverySearchModal({
  visible,
  onClose,
  currentEvents = [],
  onPickedEvent,
  onPickedPlace,
}: {
  visible: boolean;
  onClose: () => void;
  currentEvents?: EventCardDto[];
  onPickedEvent?: (evt: EventSuggestionDto) => void;
  onPickedPlace?: (place: GeoPlaceDto) => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = normalizeLocale(i18n.language);
  const weekdays = React.useMemo(() => getWeekdayHeaders(locale), [locale]);
  const {
    query,
    setQuery,
    category,
    setCategory,
    timeFilter,
    dateFrom,
    dateTo,
    selectTimePreset,
    selectDateRange,
    locationMode,
    placeLabel,
    bounds,
    recentPlaces,
    clearRecentPlaces,
    selectPlace,
    selectNearMe,
    selectAnywhere,
    focusEventSuggestion,
    focusVenueSuggestion,
    resetAll,
  } = useDiscoverySearch();
  const { coords: userCoords, requestLocation } = useMobileLocation();

  const [activeTab, setActiveTab] = React.useState<"what" | "where" | "when">("what");
  const [whatDraft, setWhatDraft] = React.useState(query);
  const [whereDraft, setWhereDraft] = React.useState(
    locationMode === "place" && placeLabel ? placeLabel : "",
  );
  const [debouncedWhat, setDebouncedWhat] = React.useState(query);
  const [debouncedWhere, setDebouncedWhere] = React.useState("");

  const today = React.useMemo(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }, []);
  const todayKey = React.useMemo(() => toLocalDateKey(today), [today]);

  const [viewYear, setViewYear] = React.useState(today.getFullYear());
  const [viewMonth, setViewMonth] = React.useState(today.getMonth());

  React.useEffect(() => {
    if (visible) {
      setWhatDraft(query);
      setDebouncedWhat(query.trim());
      setWhereDraft(locationMode === "place" && placeLabel ? placeLabel : "");
      setDebouncedWhere("");
      const anchor = dateFrom ? parseLocalDateKey(dateFrom) ?? today : today;
      setViewYear(anchor.getFullYear());
      setViewMonth(anchor.getMonth());
    }
  }, [visible, query, locationMode, placeLabel, dateFrom, today]);

  React.useEffect(() => {
    const trimmed = whatDraft.trim();
    const timer = setTimeout(() => setDebouncedWhat(trimmed), 200);
    return () => clearTimeout(timer);
  }, [whatDraft]);

  React.useEffect(() => {
    const trimmed = whereDraft.trim();
    if (trimmed.length < 2) {
      setDebouncedWhere("");
      return;
    }
    const timer = setTimeout(() => setDebouncedWhere(trimmed), 230);
    return () => clearTimeout(timer);
  }, [whereDraft]);

  const isoDateBounds = React.useMemo(
    () => dateKeysToIsoBounds(dateFrom, dateTo),
    [dateFrom, dateTo],
  );

  const suggestQuery = useQuery({
    queryKey: [
      "mobile-event-suggest",
      debouncedWhat,
      category ?? "all",
      timeFilter,
      dateFrom ?? null,
      dateTo ?? null,
      bounds?.north ?? null,
      bounds?.south ?? null,
      bounds?.east ?? null,
      bounds?.west ?? null,
    ],
    queryFn: ({ signal }) =>
      mobileApi.suggestEvents(
        {
          q: debouncedWhat,
          category,
          time: timeFilter,
          dateFrom: isoDateBounds.dateFrom,
          dateTo: isoDateBounds.dateTo,
          north: bounds?.north,
          south: bounds?.south,
          east: bounds?.east,
          west: bounds?.west,
          limit: 6,
        },
        { signal },
      ),
    enabled: visible && activeTab === "what" && debouncedWhat.length >= 1,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });

  const localInstant = React.useMemo(() => {
    const q = whatDraft.trim();
    if (!q) return { inArea: [] as EventSuggestionDto[], categories: [] as EventCategory[] };
    return {
      categories: matchCategoriesForQuery(q).slice(0, 3),
      inArea: currentEvents
        .map((evt) => ({
          evt,
          score: scoreEventSearchMatch(q, {
            title: evt.title,
            venueName: evt.venueName,
            neighborhood: evt.neighborhood,
            description: evt.description,
            category: evt.category,
            hostDisplayName: evt.host.displayName,
            hostHandle: evt.host.handle,
          }),
        }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 4)
        .map(
          ({ evt }): EventSuggestionDto => ({
            id: evt.id,
            slug: evt.slug,
            title: evt.title,
            category: evt.category,
            startsAt: evt.startsAt,
            venueName: evt.venueName,
            neighborhood: evt.neighborhood,
            latitude: evt.latitude,
            longitude: evt.longitude,
            isApproximateLocation: evt.isApproximateLocation,
            coverUrl: evt.coverUrl,
            coverPreset: evt.coverPreset,
            goingCount: evt.goingCount,
            inBounds: true,
          }),
        ),
    };
  }, [whatDraft, currentEvents]);

  const effectiveSuggest = React.useMemo(() => {
    const trimmed = whatDraft.trim();
    if (!trimmed) {
      return {
        inArea: [] as EventSuggestionDto[],
        otherPlaces: [] as EventSuggestionDto[],
        categories: [] as EventCategory[],
        venues: [] as VenueSuggestionDto[],
      };
    }
    if (suggestQuery.data && debouncedWhat === trimmed) {
      return suggestQuery.data;
    }
    return {
      inArea: localInstant.inArea,
      otherPlaces: suggestQuery.data?.otherPlaces ?? [],
      categories: localInstant.categories,
      venues: suggestQuery.data?.venues ?? [],
    };
  }, [whatDraft, debouncedWhat, suggestQuery.data, localInstant]);

  const whereQuery = useQuery({
    queryKey: [
      "mobile-geo-discovery",
      debouncedWhere,
      userCoords ? `${userCoords.latitude.toFixed(1)},${userCoords.longitude.toFixed(1)}` : "none",
      locale,
    ],
    queryFn: ({ signal }) =>
      mobileApi.searchPlaces(debouncedWhere, {
        lat: userCoords?.latitude,
        lng: userCoords?.longitude,
        limit: 6,
        mode: "discovery",
        lang: locale,
        signal,
      }),
    enabled: visible && activeTab === "where" && debouncedWhere.length >= 2,
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  });

  const placeResults = debouncedWhere.length >= 2 ? (whereQuery.data?.places ?? []) : [];

  const whenSummary = formatMobileWhenSummary(timeFilter, dateFrom, dateTo, locale, (k) =>
    t(k as never),
  );

  const monthCells = React.useMemo(
    () => buildMonthGrid(viewYear, viewMonth),
    [viewYear, viewMonth],
  );
  const monthLabel = formatMonthYear(viewYear, viewMonth, locale);
  const canGoPrev =
    viewYear > today.getFullYear() ||
    (viewYear === today.getFullYear() && viewMonth > today.getMonth());

  const presetPreview = React.useMemo(() => {
    if (dateFrom) return null;
    const range = getPresetCalendarDates(timeFilter, today);
    if (!range) return null;
    return { from: toLocalDateKey(range.from), to: toLocalDateKey(range.to) };
  }, [dateFrom, timeFilter, today]);

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const handleDayPress = (dayKey: string) => {
    if (dayKey < todayKey) return;
    if (!dateFrom || (dateFrom && dateTo)) {
      selectDateRange(dayKey, null);
      return;
    }
    if (dayKey < dateFrom) {
      selectDateRange(dayKey, null);
      return;
    }
    selectDateRange(dateFrom, dayKey);
  };

  const getPresetSub = (preset: TimeFilter): string => {
    if (preset === "all") return t("discover.whenAllUpcomingSub");
    if (preset === "week") return t("discover.whenNext7Days");
    if (preset === "month") return t("discover.whenNext30Days");
    const range = getPresetCalendarDates(preset, today);
    if (!range) return "";
    const a = formatCompactDate(range.from, locale);
    const b = formatCompactDate(range.to, locale);
    return toLocalDateKey(range.from) === toLocalDateKey(range.to) ? a : `${a} – ${b}`;
  };

  const handleApplyAndClose = () => {
    setQuery(whatDraft.trim());
    onClose();
  };

  const handleChoosePlace = (place: GeoPlaceDto) => {
    setQuery(whatDraft.trim());
    selectPlace(place);
    onPickedPlace?.(place);
    onClose();
  };

  const handleChooseNearMe = async () => {
    const coords = userCoords ?? (await requestLocation());
    if (!coords) return;
    setQuery(whatDraft.trim());
    selectNearMe(coords, t("discover.nearMe"));
    onClose();
  };

  const handleChooseAnywhere = () => {
    setQuery(whatDraft.trim());
    selectAnywhere();
    onClose();
  };

  const handleChooseEvent = (evt: EventSuggestionDto) => {
    focusEventSuggestion(evt);
    onPickedEvent?.(evt);
    onClose();
  };

  const handleChooseVenue = (venue: VenueSuggestionDto) => {
    focusVenueSuggestion(venue);
    onClose();
  };

  const handleChooseCategory = (cat: EventCategory) => {
    setCategory(cat);
    setQuery("");
    onClose();
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.modalScreen} edges={["top", "bottom"]}>
        {/* Lifts the results + footer above the keyboard; the results list shrinks to fit. */}
        <KeyboardSheetAvoider>
          {/* Header */}
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>{t("discover.searchModalTitle")}</Text>
            <Pressable
              onPress={onClose}
              style={styles.modalCloseBtn}
              accessibilityLabel={t("common.cancel")}
            >
              <X size={18} color={C.ink} />
            </Pressable>
          </View>

          {/* 3-Segment What / Where / When Field Cards */}
          <View style={styles.inputStack}>
            <Pressable
              onPress={() => setActiveTab("what")}
              style={[styles.fieldCard, activeTab === "what" && styles.fieldCardActive]}
            >
              <Search size={17} color={C.fiesta} />
              <View style={styles.fieldInner}>
                <Text style={styles.fieldLabel}>{t("discover.searchWhatLabel")}</Text>
                <TextInput
                  value={whatDraft}
                  onFocus={() => setActiveTab("what")}
                  onChangeText={setWhatDraft}
                  onSubmitEditing={handleApplyAndClose}
                  placeholder={t("discover.searchWhatPlaceholder")}
                  placeholderTextColor={C.graphite}
                  returnKeyType="search"
                  style={styles.fieldInput}
                />
              </View>
              {whatDraft.length > 0 && (
                <Pressable onPress={() => setWhatDraft("")} hitSlop={8}>
                  <X size={15} color={C.graphite} />
                </Pressable>
              )}
            </Pressable>

            <Pressable
              onPress={() => setActiveTab("where")}
              style={[styles.fieldCard, activeTab === "where" && styles.fieldCardActive]}
            >
              <MapPin size={17} color={locationMode === "place" ? C.fiesta : C.graphite} />
              <View style={styles.fieldInner}>
                <Text style={styles.fieldLabel}>{t("discover.searchWhereLabel")}</Text>
                <TextInput
                  value={whereDraft}
                  onFocus={() => setActiveTab("where")}
                  onChangeText={(txt) => {
                    setWhereDraft(txt);
                    if (activeTab !== "where") setActiveTab("where");
                  }}
                  placeholder={
                    locationMode === "map_area"
                      ? t("discover.mapArea")
                      : t("discover.searchWherePlaceholder")
                  }
                  placeholderTextColor={C.graphite}
                  returnKeyType="search"
                  style={styles.fieldInput}
                />
              </View>
              {whereDraft.length > 0 && (
                <Pressable onPress={() => setWhereDraft("")} hitSlop={8}>
                  <X size={15} color={C.graphite} />
                </Pressable>
              )}
            </Pressable>

            <Pressable
              onPress={() => setActiveTab("when")}
              style={[styles.fieldCard, activeTab === "when" && styles.fieldCardActive]}
            >
              <CalendarDays size={17} color={whenSummary.isActive ? C.fiesta : C.graphite} />
              <View style={styles.fieldInner}>
                <Text style={styles.fieldLabel}>{t("discover.searchWhenLabel")}</Text>
                <Text
                  style={[styles.fieldValueText, !whenSummary.isActive && styles.fieldValueMuted]}
                  numberOfLines={1}
                >
                  {whenSummary.label}
                </Text>
              </View>
              {whenSummary.isActive && (
                <Pressable
                  onPress={(e) => {
                    e.stopPropagation();
                    selectTimePreset("all");
                  }}
                  hitSlop={8}
                >
                  <X size={15} color={C.graphite} />
                </Pressable>
              )}
            </Pressable>
          </View>

          {/* Active Panel Content */}
          <ScrollView
            style={styles.resultsScroll}
            contentContainerStyle={styles.resultsContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            {activeTab === "when" ? (
              <View style={styles.sectionGroup}>
                <Text style={styles.sectionHeading}>{t("discover.whenQuickRanges")}</Text>
                <View style={styles.presetGrid}>
                  {TIME_FILTERS.map((preset) => {
                    const selected = !dateFrom && timeFilter === preset;
                    return (
                      <Pressable
                        key={preset}
                        onPress={() => selectTimePreset(preset)}
                        style={[styles.presetCard, selected && styles.presetCardActive]}
                      >
                        <Text
                          style={[styles.presetTitle, selected && styles.presetTitleActive]}
                          numberOfLines={1}
                        >
                          {preset === "all"
                            ? t("discover.searchWhenPlaceholder")
                            : t(`timeFilters.${preset}`)}
                        </Text>
                        <Text
                          style={[styles.presetSub, selected && styles.presetSubActive]}
                          numberOfLines={1}
                        >
                          {getPresetSub(preset)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={[styles.sectionHeading, { marginTop: 12 }]}>
                  {t("discover.whenCustomDates")}
                </Text>

                <View style={styles.calendarCard}>
                  <View style={styles.calendarNav}>
                    <Pressable
                      disabled={!canGoPrev}
                      onPress={() => shiftMonth(-1)}
                      style={[styles.calNavBtn, !canGoPrev && { opacity: 0.35 }]}
                    >
                      <ChevronLeft size={16} color={C.ink} />
                    </Pressable>
                    <Text style={styles.calMonthTitle}>{monthLabel}</Text>
                    <Pressable onPress={() => shiftMonth(1)} style={styles.calNavBtn}>
                      <ChevronRight size={16} color={C.ink} />
                    </Pressable>
                  </View>

                  <View style={styles.calWeekRow}>
                    {weekdays.map((w, idx) => (
                      <Text key={`wk-${idx}`} style={styles.calWeekText}>
                        {w}
                      </Text>
                    ))}
                  </View>

                  <View style={styles.calDaysGrid}>
                    {monthCells.map((day, idx) => {
                      if (!day) return <View key={`e-${idx}`} style={styles.calCell} />;
                      const key = toLocalDateKey(day);
                      const isPast = key < todayKey;
                      const isToday = key === todayKey;
                      const isStart = dateFrom === key;
                      const isEnd = dateTo === key;
                      const isEndpoint = isStart || isEnd;
                      const isInRange = Boolean(
                        dateFrom && dateTo && key > dateFrom && key < dateTo,
                      );
                      const isInPreset = Boolean(
                        !dateFrom &&
                          presetPreview &&
                          key >= presetPreview.from &&
                          key <= presetPreview.to,
                      );
                      return (
                        <View
                          key={key}
                          style={[
                            styles.calCell,
                            isInRange && styles.calCellInRange,
                            isInPreset && styles.calCellPreset,
                          ]}
                        >
                          <Pressable
                            disabled={isPast}
                            onPress={() => handleDayPress(key)}
                            style={[
                              styles.calDayBtn,
                              isEndpoint && styles.calDayEndpoint,
                              isToday && !isEndpoint && styles.calDayToday,
                              isPast && { opacity: 0.3 },
                            ]}
                          >
                            <Text
                              style={[
                                styles.calDayText,
                                isEndpoint && styles.calDayTextSelected,
                              ]}
                            >
                              {day.getDate()}
                            </Text>
                          </Pressable>
                        </View>
                      );
                    })}
                  </View>

                  {dateFrom && (
                    <View style={styles.calSummaryBar}>
                      <Text style={styles.calSummaryText}>
                        {dateTo && dateTo !== dateFrom
                          ? `${whenSummary.label} · ${t("discover.whenDaysCount", {
                              count: countInclusiveDays(dateFrom, dateTo),
                            })}`
                          : `${whenSummary.label} · ${t("discover.whenSelectEndHint")}`}
                      </Text>
                    </View>
                  )}
                </View>
              </View>
            ) : activeTab === "where" ? (
              whereDraft.trim().length < 2 ? (
                <View style={styles.sectionGroup}>
                  <Pressable onPress={() => void handleChooseNearMe()} style={styles.rowItem}>
                    <View style={[styles.rowIcon, styles.rowIconAccent]}>
                      <LocateFixed size={16} color={C.fiesta} />
                    </View>
                    <View style={styles.rowText}>
                      <Text style={styles.rowTitle}>{t("discover.nearMe")}</Text>
                      <Text style={styles.rowSub}>{t("discover.nearMeSub")}</Text>
                    </View>
                  </Pressable>

                  <Pressable onPress={handleChooseAnywhere} style={styles.rowItem}>
                    <View style={styles.rowIcon}>
                      <Globe size={16} color={C.ink} />
                    </View>
                    <View style={styles.rowText}>
                      <Text style={styles.rowTitle}>{t("discover.anywhere")}</Text>
                      <Text style={styles.rowSub}>{t("discover.anywhereSub")}</Text>
                    </View>
                  </Pressable>

                  {recentPlaces.length > 0 && (
                    <View style={styles.subSection}>
                      <View style={styles.sectionHeaderRow}>
                        <Text style={styles.sectionHeading}>{t("discover.recentPlaces")}</Text>
                        <Pressable onPress={clearRecentPlaces}>
                          <Text style={styles.clearLink}>{t("discover.clearRecent")}</Text>
                        </Pressable>
                      </View>
                      {recentPlaces.map((place) => (
                        <Pressable
                          key={place.id}
                          onPress={() => handleChoosePlace(place)}
                          style={styles.rowItem}
                        >
                          <View style={styles.rowIcon}>
                            <Clock size={15} color={C.graphite} />
                          </View>
                          <View style={styles.rowText}>
                            <Text style={styles.rowTitle} numberOfLines={1}>
                              {place.title}
                            </Text>
                            {place.subtitle ? (
                              <Text style={styles.rowSub} numberOfLines={1}>
                                {place.subtitle}
                              </Text>
                            ) : null}
                          </View>
                          <View style={styles.typeChip}>
                            <Text style={styles.typeChipText}>
                              {t(PLACE_TYPE_KEYS[place.placeType] as never)}
                            </Text>
                          </View>
                        </Pressable>
                      ))}
                    </View>
                  )}
                </View>
              ) : (
                <View style={styles.sectionGroup}>
                  <Text style={styles.sectionHeading}>{t("discover.placesHeading")}</Text>
                  {whereQuery.isFetching && placeResults.length === 0 ? (
                    <View style={styles.loadingRow}>
                      <ActivityIndicator size="small" color={C.fiesta} />
                      <Text style={styles.rowSub}>{t("discover.searchingPlaces")}</Text>
                    </View>
                  ) : placeResults.length === 0 ? (
                    <Text style={styles.emptyHint}>{t("discover.noPlacesFound")}</Text>
                  ) : (
                    placeResults.map((place) => (
                      <Pressable
                        key={place.id}
                        onPress={() => handleChoosePlace(place)}
                        style={styles.rowItem}
                      >
                        <View style={styles.rowIcon}>
                          <PlaceIcon type={place.placeType} color={C.fiesta} />
                        </View>
                        <View style={styles.rowText}>
                          <Text style={styles.rowTitle} numberOfLines={1}>
                            {place.title}
                          </Text>
                          {place.subtitle ? (
                            <Text style={styles.rowSub} numberOfLines={1}>
                              {place.subtitle}
                            </Text>
                          ) : null}
                        </View>
                        <View style={styles.typeChip}>
                          <Text style={styles.typeChipText}>
                            {t(PLACE_TYPE_KEYS[place.placeType] as never)}
                          </Text>
                        </View>
                      </Pressable>
                    ))
                  )}
                </View>
              )
            ) : whatDraft.trim().length === 0 ? (
              <View style={styles.sectionGroup}>
                <Text style={styles.sectionHeading}>{t("discover.categoriesHeading")}</Text>
                <View style={styles.catWrap}>
                  {(
                    [
                      "music",
                      "food_drink",
                      "outdoors",
                      "sports",
                      "culture",
                      "house_party",
                      "tech",
                      "community",
                    ] as EventCategory[]
                  ).map((cat) => (
                    <Pressable
                      key={cat}
                      onPress={() => handleChooseCategory(cat)}
                      style={styles.catPill}
                    >
                      <Tag size={12} color={C.fiesta} />
                      <Text style={styles.catPillText}>{t(`categories.${cat}`)}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : (
              <View style={styles.sectionGroup}>
                {effectiveSuggest.categories.length > 0 && (
                  <View style={styles.subSection}>
                    <Text style={styles.sectionHeading}>{t("discover.categoriesHeading")}</Text>
                    <View style={styles.catWrap}>
                      {effectiveSuggest.categories.map((cat) => (
                        <Pressable
                          key={cat}
                          onPress={() => handleChooseCategory(cat)}
                          style={styles.catPill}
                        >
                          <Tag size={12} color={C.fiesta} />
                          <Text style={styles.catPillText}>{t(`categories.${cat}`)}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                )}

                {effectiveSuggest.inArea.length > 0 && (
                  <View style={styles.subSection}>
                    <Text style={styles.sectionHeading}>{t("discover.eventsInAreaHeading")}</Text>
                    {effectiveSuggest.inArea.map((evt) => (
                      <Pressable
                        key={evt.id}
                        onPress={() => handleChooseEvent(evt)}
                        style={styles.rowItem}
                      >
                        <View style={[styles.rowIcon, styles.rowIconAccent]}>
                          <Sparkles size={15} color={C.fiesta} />
                        </View>
                        <View style={styles.rowText}>
                          <Text style={styles.rowTitle} numberOfLines={1}>
                            {evt.title}
                          </Text>
                          <Text style={styles.rowSub} numberOfLines={1}>
                            {t("common.atTime", {
                              date: formatShortDate(evt.startsAt, locale),
                              time: formatTime24(evt.startsAt, locale),
                            })}
                            {" · "}
                            {evt.venueName}, {evt.neighborhood}
                          </Text>
                        </View>
                      </Pressable>
                    ))}
                  </View>
                )}

                {effectiveSuggest.otherPlaces.length > 0 && (
                  <View style={styles.subSection}>
                    <Text style={styles.sectionHeading}>{t("discover.eventsElsewhereHeading")}</Text>
                    {effectiveSuggest.otherPlaces.map((evt) => (
                      <Pressable
                        key={evt.id}
                        onPress={() => handleChooseEvent(evt)}
                        style={styles.rowItem}
                      >
                        <View style={styles.rowIcon}>
                          <MapPin size={15} color={C.fiesta} />
                        </View>
                        <View style={styles.rowText}>
                          <Text style={styles.rowTitle} numberOfLines={1}>
                            {evt.title}
                          </Text>
                          <Text style={styles.rowSub} numberOfLines={1}>
                            {t("common.atTime", {
                              date: formatShortDate(evt.startsAt, locale),
                              time: formatTime24(evt.startsAt, locale),
                            })}
                            {" · "}
                            {evt.neighborhood}
                          </Text>
                        </View>
                      </Pressable>
                    ))}
                  </View>
                )}

                {effectiveSuggest.venues.length > 0 && (
                  <View style={styles.subSection}>
                    <Text style={styles.sectionHeading}>{t("discover.venuesHeading")}</Text>
                    {effectiveSuggest.venues.map((venue) => (
                      <Pressable
                        key={`${venue.label}-${venue.neighborhood}`}
                        onPress={() => handleChooseVenue(venue)}
                        style={styles.rowItem}
                      >
                        <View style={styles.rowIcon}>
                          <Building2 size={15} color={C.ink} />
                        </View>
                        <View style={styles.rowText}>
                          <Text style={styles.rowTitle} numberOfLines={1}>
                            {venue.label}
                          </Text>
                          <Text style={styles.rowSub} numberOfLines={1}>
                            {venue.neighborhood}
                          </Text>
                        </View>
                      </Pressable>
                    ))}
                  </View>
                )}

                {effectiveSuggest.inArea.length === 0 &&
                  effectiveSuggest.otherPlaces.length === 0 &&
                  effectiveSuggest.venues.length === 0 &&
                  effectiveSuggest.categories.length === 0 && (
                    <View style={styles.loadingRow}>
                      {suggestQuery.isFetching ? (
                        <>
                          <ActivityIndicator size="small" color={C.fiesta} />
                          <Text style={styles.rowSub}>{t("discover.searchingEvents")}</Text>
                        </>
                      ) : (
                        <Text style={styles.emptyHint}>{t("discover.noSuggestionsFound")}</Text>
                      )}
                    </View>
                  )}
              </View>
            )}
          </ScrollView>

          {/* Bottom Footer */}
          <View style={styles.modalFooter}>
            <Pressable
              onPress={() => {
                resetAll();
                setWhatDraft("");
                setWhereDraft("");
              }}
              style={styles.resetBtn}
            >
              <Text style={styles.resetBtnText}>{t("common.clearFilters")}</Text>
            </Pressable>
            <Pressable onPress={handleApplyAndClose} style={styles.applyBtn}>
              <Search size={15} color="#FFFFFF" />
              <Text style={styles.applyBtnText}>{t("discover.searchDone")}</Text>
            </Pressable>
          </View>
        </KeyboardSheetAvoider>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  triggerPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: C.surface,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: C.hairlineStrong,
    paddingVertical: 8,
    paddingHorizontal: 12,
    shadowColor: "#0B1F1E",
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  triggerPillDark: {
    backgroundColor: "rgba(248, 246, 241, 0.12)",
    borderColor: "rgba(248, 246, 241, 0.2)",
    shadowOpacity: 0,
    elevation: 0,
  },
  triggerIconWrap: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: C.fiestaTint,
    alignItems: "center",
    justifyContent: "center",
  },
  triggerIconWrapDark: {
    backgroundColor: C.fiesta,
  },
  triggerCopy: { flex: 1, minWidth: 0 },
  triggerTitle: { fontSize: 13, fontWeight: "800", color: C.ink },
  triggerTitleDark: { color: C.stageInk },
  triggerSub: { fontSize: 11, fontWeight: "600", color: C.graphite, marginTop: 1 },
  triggerSubDark: { color: C.stageMuted },
  triggerClearBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: C.surfaceMuted,
    alignItems: "center",
    justifyContent: "center",
  },
  triggerClearBtnDark: {
    backgroundColor: "rgba(248, 246, 241, 0.16)",
  },
  modalScreen: {
    flex: 1,
    backgroundColor: C.canvas,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: C.hairline,
  },
  modalTitle: { fontSize: 18, fontWeight: "800", color: C.ink },
  modalCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.hairline,
    alignItems: "center",
    justifyContent: "center",
  },
  inputStack: {
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 8,
  },
  fieldCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: C.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.hairline,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  fieldCardActive: {
    borderColor: C.fiesta,
    backgroundColor: "#FFFFFF",
  },
  fieldInner: { flex: 1, minWidth: 0 },
  fieldLabel: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    color: C.graphite,
  },
  fieldInput: {
    fontSize: 15,
    fontWeight: "700",
    color: C.ink,
    paddingVertical: 2,
  },
  fieldValueText: {
    fontSize: 15,
    fontWeight: "700",
    color: C.ink,
    paddingVertical: 2,
  },
  fieldValueMuted: {
    fontWeight: "500",
    color: C.graphite,
  },
  resultsScroll: { flex: 1 },
  resultsContent: { padding: 16, paddingBottom: 32 },
  sectionGroup: { gap: 8 },
  subSection: { gap: 6, marginTop: 8 },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionHeading: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    color: C.graphite,
    marginBottom: 4,
  },
  clearLink: { fontSize: 12, fontWeight: "700", color: C.fiesta },
  presetGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  presetCard: {
    width: "48%",
    backgroundColor: C.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.hairline,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  presetCardActive: {
    backgroundColor: C.stage,
    borderColor: C.stage,
  },
  presetTitle: { fontSize: 13, fontWeight: "800", color: C.ink },
  presetTitleActive: { color: C.stageInk },
  presetSub: { fontSize: 11, color: C.graphite, marginTop: 2 },
  presetSubActive: { color: C.stageMuted },
  calendarCard: {
    backgroundColor: C.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 14,
  },
  calendarNav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  calNavBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.canvas,
    alignItems: "center",
    justifyContent: "center",
  },
  calMonthTitle: { fontSize: 15, fontWeight: "800", color: C.ink },
  calWeekRow: {
    flexDirection: "row",
    marginBottom: 6,
  },
  calWeekText: {
    flex: 1,
    textAlign: "center",
    fontSize: 10,
    fontWeight: "800",
    color: C.graphite,
    textTransform: "uppercase",
  },
  calDaysGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  calCell: {
    width: "14.2857%",
    height: 38,
    alignItems: "center",
    justifyContent: "center",
    marginVertical: 1,
  },
  calCellInRange: {
    backgroundColor: C.fiestaTint,
  },
  calCellPreset: {
    backgroundColor: C.marigoldTint,
    borderRadius: 19,
  },
  calDayBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  calDayEndpoint: {
    backgroundColor: C.fiesta,
  },
  calDayToday: {
    borderWidth: 1.5,
    borderColor: C.marigold,
  },
  calDayText: {
    fontSize: 13,
    fontWeight: "700",
    color: C.ink,
  },
  calDayTextSelected: {
    color: "#FFFFFF",
    fontWeight: "800",
  },
  calSummaryBar: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: C.hairline,
  },
  calSummaryText: {
    fontSize: 12,
    fontWeight: "700",
    color: C.ink,
    textAlign: "center",
  },
  rowItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: C.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.hairline,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  rowIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: C.canvas,
    alignItems: "center",
    justifyContent: "center",
  },
  rowIconAccent: {
    backgroundColor: C.fiestaTint,
  },
  rowText: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: 14, fontWeight: "800", color: C.ink },
  rowSub: { fontSize: 12, color: C.graphite, marginTop: 1 },
  typeChip: {
    backgroundColor: C.canvas,
    borderRadius: festitaRadii.pill,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  typeChipText: { fontSize: 10, fontWeight: "800", color: C.graphite },
  catWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  catPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.hairline,
    borderRadius: festitaRadii.pill,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  catPillText: { fontSize: 13, fontWeight: "700", color: C.ink },
  loadingRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 12 },
  emptyHint: { fontSize: 13, color: C.graphite, paddingVertical: 8 },
  modalFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: C.hairline,
    backgroundColor: C.surface,
  },
  resetBtn: { paddingVertical: 10, paddingHorizontal: 8 },
  resetBtnText: { fontSize: 13, fontWeight: "700", color: C.graphite, textDecorationLine: "underline" },
  applyBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: C.fiesta,
    borderRadius: festitaRadii.pill,
    paddingHorizontal: 20,
    paddingVertical: 11,
  },
  applyBtnText: { fontSize: 14, fontWeight: "800", color: "#FFFFFF" },
});

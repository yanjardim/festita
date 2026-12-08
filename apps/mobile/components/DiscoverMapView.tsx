import * as React from "react";
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronUp, List, LocateFixed, Map as MapIcon, MapPin, X } from "lucide-react-native";
import {
  EVENT_CATEGORIES,
  dateKeysToIsoBounds,
  haveGeoBoundsChanged,
  resolveEventDistanceKm,
  type EventCardDto,
  type GeoBounds,
} from "@festita/shared";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import {
  formatEventDistance,
  formatShortDate,
  formatTime24,
  normalizeLocale,
  useTranslation,
} from "@festita/i18n";
import { mobileApi } from "@/lib/auth";
import { useDiscoverySearch } from "@/lib/discovery-search";
import { trackMobileEventClick, trackMobileImpressions } from "@/lib/signals";
import { useMobileLocation } from "@/lib/user-location";
import {
  DiscoverySearchModal,
  DiscoverySearchTrigger,
} from "@/components/ui/DiscoverySearchSheet";
import { DistancePill } from "@/components/ui/DistancePill";
import {
  FestitaNativeMap,
  type MobileCameraTarget,
  type MobileMapBoundsMeta,
} from "@/components/ui/map";
import { Badge } from "@/components/ui/card";
import { EventPosterArt } from "@/components/ui/FestitaMark";
import { AvatarStack } from "@/components/ui/UserAvatar";

const C = festitaColors.light;
const SCREEN_WIDTH = Dimensions.get("window").width;
const CAROUSEL_CARD_WIDTH = Math.min(SCREEN_WIDTH - 28, 370);
const CAROUSEL_GAP = 10;
const CAROUSEL_SNAP = CAROUSEL_CARD_WIDTH + CAROUSEL_GAP;

export function DiscoverMapView({ onSwitchToList }: { onSwitchToList?: () => void }) {
  const { t, i18n } = useTranslation();
  const locale = normalizeLocale(i18n.language);
  const router = useRouter();

  const {
    query: searchQuery,
    category,
    setCategory,
    timeFilter,
    dateFrom,
    dateTo,
    locationMode,
    placeLabel,
    bounds,
    cameraTarget,
    selectedEventId: selectedId,
    setSelectedEventId: setSelectedId,
    applyMapBounds,
    selectNearMe,
    panToCoordinates,
  } = useDiscoverySearch();
  const {
    coords: userCoords,
    unit: distanceUnit,
    isApproximate: distanceIsApproximate,
    requestLocation,
  } = useMobileLocation();
  const [searchModalOpen, setSearchModalOpen] = React.useState(false);
  const [visitedIds, setVisitedIds] = React.useState<Set<string>>(() => new Set());
  const [sheetExpanded, setSheetExpanded] = React.useState(false);
  const isoDateBounds = React.useMemo(
    () => dateKeysToIsoBounds(dateFrom, dateTo),
    [dateFrom, dateTo],
  );

  const lastCommittedBoundsRef = React.useRef<GeoBounds | null>(null);
  const debounceTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const carouselRef = React.useRef<FlatList<EventCardDto> | null>(null);

  React.useEffect(() => {
    if (bounds) {
      lastCommittedBoundsRef.current = bounds;
    }
  }, [bounds]);

  React.useEffect(() => {
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, []);

  const { data, isFetching } = useQuery({
    queryKey: [
      "mobile-map-events",
      searchQuery.trim(),
      timeFilter,
      dateFrom,
      dateTo,
      category,
      bounds?.north ?? null,
      bounds?.south ?? null,
      bounds?.east ?? null,
      bounds?.west ?? null,
      userCoords?.latitude,
      userCoords?.longitude,
    ],
    queryFn: ({ signal }) =>
      mobileApi.discoverEvents(
        {
          q: searchQuery.trim() || undefined,
          time: timeFilter,
          dateFrom: isoDateBounds.dateFrom,
          dateTo: isoDateBounds.dateTo,
          category,
          sort: "recommended",
          surface: "map",
          north: bounds?.north,
          south: bounds?.south,
          east: bounds?.east,
          west: bounds?.west,
          lat: userCoords?.latitude,
          lng: userCoords?.longitude,
          limit: 50,
        },
        { signal },
      ),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });

  const events = data?.events ?? [];

  React.useEffect(() => {
    if (events.length > 0) {
      trackMobileImpressions(events, "map");
    }
  }, [events]);
  const selectedIndex = React.useMemo(
    () => (selectedId ? events.findIndex((e) => e.id === selectedId) : -1),
    [events, selectedId],
  );
  const hasActiveCard = selectedIndex >= 0;

  // Clear selection if selected event is no longer in the fetched viewport
  React.useEffect(() => {
    if (selectedId && selectedIndex === -1 && !isFetching) {
      setSelectedId(null);
    }
  }, [selectedId, selectedIndex, isFetching]);

  const initialCenter = React.useMemo<[number, number]>(
    () => [-46.671, -23.562],
    [],
  );

  const handleBoundsChange = React.useCallback(
    (nextBounds: GeoBounds, meta: MobileMapBoundsMeta) => {
      if (!meta.isInitial && !meta.isUserAction) return;
      if (!haveGeoBoundsChanged(lastCommittedBoundsRef.current, nextBounds)) return;

      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      const commit = () => {
        lastCommittedBoundsRef.current = nextBounds;
        applyMapBounds(nextBounds, meta);
      };

      if (meta.isInitial) {
        commit();
      } else {
        debounceTimerRef.current = setTimeout(commit, 280);
      }
    },
    [applyMapBounds],
  );

  const handleSelectPin = React.useCallback(
    (evt: EventCardDto) => {
      setSheetExpanded(false);
      setSelectedId(evt.id);
      setVisitedIds((prev) => {
        if (prev.has(evt.id)) return prev;
        const next = new Set(prev);
        next.add(evt.id);
        return next;
      });

      const idx = events.findIndex((e) => e.id === evt.id);
      if (idx >= 0) {
        requestAnimationFrame(() => {
          carouselRef.current?.scrollToIndex({ index: idx, animated: true });
        });
      }
    },
    [events],
  );

  const handleMapPress = React.useCallback(() => {
    setSelectedId(null);
    setSheetExpanded(false);
  }, []);

  const handleLocate = async () => {
    const coords = await requestLocation();
    if (!coords) return;
    selectNearMe(coords, t("discover.nearMe"));
  };

  const handleCarouselMomentumEnd = React.useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const x = e.nativeEvent.contentOffset.x;
      const idx = Math.round(x / CAROUSEL_SNAP);
      const evt = events[idx];
      if (!evt || evt.id === selectedId) return;

      setSelectedId(evt.id);
      setVisitedIds((prev) => {
        if (prev.has(evt.id)) return prev;
        const next = new Set(prev);
        next.add(evt.id);
        return next;
      });
      panToCoordinates({
        latitude: evt.latitude,
        longitude: evt.longitude,
        programmatic: true,
      });
    },
    [events, selectedId, setSelectedId, panToCoordinates],
  );

  const formatDistance = (evt: EventCardDto): string | null =>
    formatEventDistance(resolveEventDistanceKm(evt, userCoords), {
      unit: distanceUnit,
      locale,
      style: "away",
      approximate: distanceIsApproximate,
    });

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <View style={styles.stageHeader}>
        <View style={styles.headerRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.stageTitle} numberOfLines={1}>
              {locationMode === "place" && placeLabel ? placeLabel : t("map.title")}
            </Text>
            <Text style={styles.stageSub}>
              {bounds
                ? t("map.eventsInArea", { count: events.length })
                : t("map.eventsNearby", { count: events.length })}
            </Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            {onSwitchToList && (
              <Pressable
                onPress={onSwitchToList}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 6,
                  height: 36,
                  paddingHorizontal: 12,
                  borderRadius: 999,
                  backgroundColor: C.stageInk,
                }}
              >
                <List size={15} color={C.stage} />
                <Text style={{ color: C.stage, fontSize: 12.5, fontWeight: "800" }}>
                  {t("common.list")}
                </Text>
              </Pressable>
            )}
            <Pressable
              onPress={() => void handleLocate()}
              style={styles.locateBtn}
              accessibilityLabel={t("map.centerNearMe")}
            >
              <LocateFixed size={18} color={C.stageInk} />
            </Pressable>
          </View>
        </View>

        <DiscoverySearchTrigger onDark onPress={() => setSearchModalOpen(true)} />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.pills}
        >
          <Pressable
            onPress={() => setCategory(undefined)}
            style={[styles.pill, !category && styles.pillActive]}
          >
            <Text style={[styles.pillText, !category && styles.pillTextActive]}>
              {t("map.allNearby")}
            </Text>
          </Pressable>
          {EVENT_CATEGORIES.map((cat) => {
            const active = category === cat;
            return (
              <Pressable
                key={cat}
                onPress={() => setCategory(active ? undefined : cat)}
                style={[styles.pill, active && styles.pillActive]}
              >
                <Text style={[styles.pillText, active && styles.pillTextActive]}>
                  {t(`categories.${cat}`)}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <View style={styles.body}>
        <FestitaNativeMap
          events={events}
          selectedId={selectedId}
          visitedIds={visitedIds}
          initialCenter={initialCenter}
          cameraTarget={cameraTarget}
          onSelect={handleSelectPin}
          onMapPress={handleMapPress}
          onBoundsChange={handleBoundsChange}
        />

        {/* Floating top-center updating indicator pill */}
        {isFetching && (
          <View pointerEvents="none" style={styles.topPillWrap}>
            <View style={styles.updatingPill}>
              <ActivityIndicator size="small" color={C.fiesta} />
              <Text style={styles.updatingPillText}>{t("map.updatingArea")}</Text>
            </View>
          </View>
        )}

        {/* Mode A: Airbnb swipeable floating event card carousel when a pin is tapped */}
        {hasActiveCard && !sheetExpanded && (
          <View style={styles.carouselWrap}>
            <FlatList
              ref={carouselRef}
              horizontal
              data={events}
              keyExtractor={(item) => item.id}
              initialScrollIndex={selectedIndex}
              getItemLayout={(_, index) => ({
                length: CAROUSEL_SNAP,
                offset: CAROUSEL_SNAP * index,
                index,
              })}
              showsHorizontalScrollIndicator={false}
              snapToInterval={CAROUSEL_SNAP}
              decelerationRate="fast"
              contentContainerStyle={styles.carouselContent}
              onMomentumScrollEnd={handleCarouselMomentumEnd}
              renderItem={({ item }) => (
                <Pressable
                  onPress={() => {
                    trackMobileEventClick(item, "map");
                    router.push({ pathname: "/event/[slug]", params: { slug: item.slug } });
                  }}
                  style={styles.carouselCard}
                >
                  <View style={styles.carouselPosterWrap}>
                    <EventPosterArt
                      coverUrl={item.coverUrl}
                      coverPreset={item.coverPreset}
                      height={128}
                    />
                    <View style={styles.carouselCategoryBadge}>
                      <Badge label={t(`categories.${item.category}`)} tone="marigold" />
                    </View>
                  </View>

                  <View style={styles.carouselBody}>
                    <View style={styles.carouselTopRow}>
                      <Text style={styles.dateLine} numberOfLines={1}>
                        {t("common.atTime", {
                          date: formatShortDate(item.startsAt, locale),
                          time: formatTime24(item.startsAt, locale),
                        })}
                      </Text>
                      <Pressable
                        onPress={(e) => {
                          e.stopPropagation();
                          setSelectedId(null);
                        }}
                        hitSlop={10}
                        style={styles.closeBtn}
                        accessibilityLabel={t("common.cancel")}
                      >
                        <X size={14} color={C.ink} />
                      </Pressable>
                    </View>

                    <Text style={styles.cardTitle} numberOfLines={2}>
                      {item.title}
                    </Text>

                    <View style={styles.metaRow}>
                      <MapPin size={13} color={C.graphite} />
                      <Text style={styles.metaText} numberOfLines={1}>
                        {item.venueName}, {item.neighborhood}
                      </Text>
                    </View>

                    <View style={styles.cardFooter}>
                      <View style={styles.metaRow}>
                        <AvatarStack
                          users={item.goingPreview}
                          totalCount={item.goingCount}
                          max={3}
                          size={22}
                          borderColor={C.surface}
                        />
                        <Text style={styles.goingText}>
                          {t("common.goingCount", { count: item.goingCount })}
                        </Text>
                      </View>
                      {(() => {
                        const label = formatDistance(item);
                        return label ? <DistancePill label={label} /> : null;
                      })()}
                    </View>
                  </View>
                </Pressable>
              )}
            />
          </View>
        )}

        {/* Mode B: Airbnb expandable bottom sheet drawer showing events in current map area */}
        {!hasActiveCard && (
          <View style={[styles.drawer, sheetExpanded && styles.drawerExpanded]}>
            <Pressable
              onPress={() => setSheetExpanded((prev) => !prev)}
              style={styles.drawerHandleArea}
            >
              <View style={styles.grabHandle} />
              <View style={styles.drawerHeaderRow}>
                <Text style={styles.drawerTitle}>
                  {events.length > 0
                    ? t("map.eventsInArea", { count: events.length })
                    : t("map.noEventsInArea")}
                </Text>
                {events.length > 0 && (
                  <View style={styles.drawerTogglePill}>
                    {sheetExpanded ? (
                      <>
                        <MapIcon size={13} color="#FFFFFF" />
                        <Text style={styles.drawerToggleText}>{t("map.showMap")}</Text>
                      </>
                    ) : (
                      <>
                        <List size={13} color="#FFFFFF" />
                        <Text style={styles.drawerToggleText}>{t("map.showList")}</Text>
                        <ChevronUp size={13} color="#FFFFFF" />
                      </>
                    )}
                  </View>
                )}
              </View>
              {events.length === 0 && !sheetExpanded && (
                <Text style={styles.emptyHintText}>{t("map.zoomOutHint")}</Text>
              )}
            </Pressable>

            {sheetExpanded && (
              <FlatList
                data={events}
                keyExtractor={(item) => item.id}
                contentContainerStyle={styles.sheetListContent}
                ListEmptyComponent={
                  <View style={styles.sheetEmpty}>
                    <Text style={styles.sheetEmptyTitle}>{t("map.noEventsInArea")}</Text>
                    <Text style={styles.sheetEmptySub}>{t("map.zoomOutHint")}</Text>
                  </View>
                }
                renderItem={({ item }) => (
                  <Pressable
                    onPress={() =>
                      router.push({ pathname: "/event/[slug]", params: { slug: item.slug } })
                    }
                    style={styles.sheetRowCard}
                  >
                    <View style={styles.sheetThumbWrap}>
                      <EventPosterArt
                        coverUrl={item.coverUrl}
                        coverPreset={item.coverPreset}
                        height={84}
                      />
                    </View>
                    <View style={styles.sheetRowBody}>
                      <Text style={styles.dateLine} numberOfLines={1}>
                        {t("common.atTime", {
                          date: formatShortDate(item.startsAt, locale),
                          time: formatTime24(item.startsAt, locale),
                        })}
                      </Text>
                      <Text style={styles.sheetRowTitle} numberOfLines={1}>
                        {item.title}
                      </Text>
                      <Text style={styles.metaText} numberOfLines={1}>
                        {item.venueName}, {item.neighborhood}
                      </Text>
                      <View style={styles.sheetRowMeta}>
                        <AvatarStack
                          users={item.goingPreview}
                          totalCount={item.goingCount}
                          max={3}
                          size={20}
                          borderColor={C.surface}
                        />
                        <Text style={styles.goingText}>
                          {t("common.goingCount", { count: item.goingCount })}
                        </Text>
                        {(() => {
                          const label = formatDistance(item);
                          return label ? <DistancePill label={label} /> : null;
                        })()}
                      </View>
                    </View>
                  </Pressable>
                )}
              />
            )}
          </View>
        )}
      </View>
      <DiscoverySearchModal
        visible={searchModalOpen}
        onClose={() => setSearchModalOpen(false)}
        currentEvents={events}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.stage },
  stageHeader: {
    backgroundColor: C.stage,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 14,
    gap: 12,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  stageTitle: { fontSize: 24, fontWeight: "800", color: C.stageInk, letterSpacing: -0.6 },
  stageSub: { fontSize: 12, fontWeight: "600", color: C.stageMuted, marginTop: 2 },
  pills: { gap: 8, paddingRight: 8 },
  pill: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: festitaRadii.pill,
    backgroundColor: "rgba(248, 246, 241, 0.1)",
    borderWidth: 1,
    borderColor: "rgba(248, 246, 241, 0.16)",
  },
  pillActive: { backgroundColor: C.fiesta, borderColor: C.fiesta },
  pillText: { fontSize: 12, fontWeight: "700", color: C.stageInk },
  pillTextActive: { color: "#FFFFFF" },
  locateBtn: {
    width: 38,
    height: 38,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: "rgba(248, 246, 241, 0.2)",
    backgroundColor: "rgba(248, 246, 241, 0.1)",
    alignItems: "center",
    justifyContent: "center",
  },
  body: {
    flex: 1,
    backgroundColor: C.canvas,
    borderRadius: 26,
    overflow: "hidden",
  },
  topPillWrap: {
    position: "absolute",
    top: 12,
    left: 0,
    right: 0,
    alignItems: "center",
  },
  updatingPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(255, 253, 249, 0.96)",
    borderRadius: festitaRadii.pill,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: C.hairline,
    shadowColor: "#0B1F1E",
    shadowOpacity: 0.16,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
  updatingPillText: {
    fontSize: 12,
    fontWeight: "700",
    color: C.ink,
  },
  carouselWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 14,
  },
  carouselContent: {
    paddingHorizontal: 14,
    gap: CAROUSEL_GAP,
  },
  carouselCard: {
    width: CAROUSEL_CARD_WIDTH,
    flexDirection: "row",
    backgroundColor: C.surface,
    borderRadius: 20,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: C.hairline,
    shadowColor: "#0B1F1E",
    shadowOpacity: 0.22,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  carouselPosterWrap: {
    width: 112,
    height: 128,
    position: "relative",
  },
  carouselCategoryBadge: {
    position: "absolute",
    left: 6,
    bottom: 6,
  },
  carouselBody: {
    flex: 1,
    padding: 11,
    justifyContent: "space-between",
    gap: 4,
  },
  carouselTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  closeBtn: {
    width: 24,
    height: 24,
    borderRadius: festitaRadii.pill,
    backgroundColor: C.canvas,
    alignItems: "center",
    justifyContent: "center",
  },
  dateLine: { fontSize: 11, fontWeight: "700", color: C.fiesta, flex: 1 },
  cardTitle: { fontSize: 15, fontWeight: "800", color: C.ink, lineHeight: 19 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  metaText: { fontSize: 12, color: C.graphite, flex: 1 },
  cardFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 2,
  },
  goingText: { fontSize: 12, fontWeight: "700", color: C.ink },
  drawer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: C.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: C.hairline,
    shadowColor: "#0B1F1E",
    shadowOpacity: 0.16,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -4 },
    elevation: 10,
  },
  drawerExpanded: {
    height: "72%",
  },
  drawerHandleArea: {
    paddingTop: 10,
    paddingBottom: 14,
    paddingHorizontal: 18,
    alignItems: "center",
    gap: 8,
  },
  grabHandle: {
    width: 38,
    height: 4,
    borderRadius: festitaRadii.pill,
    backgroundColor: C.hairlineStrong,
  },
  drawerHeaderRow: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  drawerTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: C.ink,
  },
  drawerTogglePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: C.stage,
    borderRadius: festitaRadii.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  drawerToggleText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  emptyHintText: {
    width: "100%",
    fontSize: 12,
    color: C.graphite,
  },
  sheetListContent: {
    paddingHorizontal: 16,
    paddingBottom: 24,
    gap: 10,
  },
  sheetRowCard: {
    flexDirection: "row",
    gap: 12,
    backgroundColor: C.canvas,
    borderRadius: 16,
    padding: 10,
    borderWidth: 1,
    borderColor: C.hairline,
  },
  sheetThumbWrap: {
    width: 84,
    height: 84,
    borderRadius: 12,
    overflow: "hidden",
  },
  sheetRowBody: {
    flex: 1,
    justifyContent: "center",
    gap: 3,
  },
  sheetRowTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: C.ink,
  },
  sheetRowMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 2,
  },
  sheetEmpty: {
    alignItems: "center",
    paddingVertical: 32,
    gap: 6,
  },
  sheetEmptyTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: C.ink,
  },
  sheetEmptySub: {
    fontSize: 13,
    color: C.graphite,
    textAlign: "center",
  },
});

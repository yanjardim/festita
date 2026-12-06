import * as React from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CalendarDays, ChevronLeft, ChevronRight, Clock, X } from "lucide-react-native";
import { festitaColors, festitaRadii } from "@festita/design-tokens";
import { Button } from "./button";

const C = festitaColors.light;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const QUICK_TIMES = [
  { label: "14:00", hour: 14, minute: 0 },
  { label: "17:00", hour: 17, minute: 0 },
  { label: "18:30", hour: 18, minute: 30 },
  { label: "19:30", hour: 19, minute: 30 },
  { label: "20:00", hour: 20, minute: 0 },
  { label: "21:00", hour: 21, minute: 0 },
  { label: "22:00", hour: 22, minute: 0 },
  { label: "23:00", hour: 23, minute: 0 },
] as const;

function buildMonthGrid(year: number, month: number): (Date | null)[] {
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = [];
  for (let i = 0; i < firstDay; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d));
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function formatDateButtonLabel(date: Date): string {
  const d = date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${d} at ${hh}:${mm}`;
}

export function DateTimeCalendarField({
  label,
  value,
  onChange,
  optional = false,
  onClear,
}: {
  label: string;
  value: Date | null;
  onChange: (next: Date) => void;
  optional?: boolean;
  onClear?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [open, setOpen] = React.useState(false);

  const initialDate = React.useMemo(() => {
    if (value) return new Date(value);
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(19, 30, 0, 0);
    return d;
  }, [value]);

  const [draft, setDraft] = React.useState<Date>(initialDate);
  const [viewYear, setViewYear] = React.useState(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = React.useState(initialDate.getMonth());

  const openPicker = () => {
    const base = value ? new Date(value) : initialDate;
    setDraft(base);
    setViewYear(base.getFullYear());
    setViewMonth(base.getMonth());
    setOpen(true);
  };

  const today = React.useMemo(() => {
    const t = new Date();
    t.setHours(0, 0, 0, 0);
    return t;
  }, []);

  const cells = React.useMemo(() => buildMonthGrid(viewYear, viewMonth), [viewYear, viewMonth]);
  const monthTitle = new Date(viewYear, viewMonth, 1).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const selectDay = (day: Date) => {
    const next = new Date(draft);
    next.setFullYear(day.getFullYear(), day.getMonth(), day.getDate());
    setDraft(next);
  };

  const setTime = (hour: number, minute: number) => {
    const next = new Date(draft);
    next.setHours(hour, minute, 0, 0);
    setDraft(next);
  };

  const nudgeMinutes = (deltaMinutes: number) => {
    const next = new Date(draft.getTime() + deltaMinutes * 60_000);
    setDraft(next);
  };

  const hh = String(draft.getHours()).padStart(2, "0");
  const mm = String(draft.getMinutes()).padStart(2, "0");

  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.triggerRow}>
        <Pressable onPress={openPicker} style={styles.trigger}>
          <CalendarDays size={16} color={C.fiesta} />
          <Text style={[styles.triggerText, !value && styles.triggerPlaceholder]}>
            {value ? formatDateButtonLabel(value) : "Pick date & time from calendar"}
          </Text>
        </Pressable>
        {optional && value && onClear && (
          <Pressable onPress={onClear} style={styles.clearBtn} accessibilityLabel="Clear date">
            <X size={16} color={C.graphite} />
          </Pressable>
        )}
      </View>

      <Modal visible={open} animationType="slide" transparent onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{label}</Text>
              <Pressable onPress={() => setOpen(false)} style={styles.closeBtn}>
                <X size={18} color={C.stageInk} />
              </Pressable>
            </View>

            <View style={styles.sheetBody}>
              {/* Month navigation */}
              <View style={styles.monthBar}>
                <Pressable onPress={() => shiftMonth(-1)} style={styles.navArrow}>
                  <ChevronLeft size={18} color={C.ink} />
                </Pressable>
                <Text style={styles.monthTitle}>{monthTitle}</Text>
                <Pressable onPress={() => shiftMonth(1)} style={styles.navArrow}>
                  <ChevronRight size={18} color={C.ink} />
                </Pressable>
              </View>

              {/* Weekday header */}
              <View style={styles.weekRow}>
                {WEEKDAYS.map((w) => (
                  <Text key={w} style={styles.weekText}>
                    {w}
                  </Text>
                ))}
              </View>

              {/* Calendar days grid */}
              <View style={styles.grid}>
                {cells.map((day, idx) => {
                  if (!day) {
                    return <View key={`empty-${idx}`} style={styles.dayCell} />;
                  }
                  const isSelected = isSameDay(day, draft);
                  const isToday = isSameDay(day, today);
                  const isPast = day < today;
                  return (
                    <Pressable
                      key={day.toISOString()}
                      disabled={isPast}
                      onPress={() => selectDay(day)}
                      style={styles.dayCell}
                    >
                      <View
                        style={[
                          styles.dayCircle,
                          isToday && !isSelected && styles.dayToday,
                          isSelected && styles.daySelected,
                        ]}
                      >
                        <Text
                          style={[
                            styles.dayNum,
                            isPast && styles.dayPast,
                            isSelected && styles.daySelectedText,
                          ]}
                        >
                          {day.getDate()}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>

              {/* Time selector */}
              <View style={styles.timeSection}>
                <View style={styles.timeHeader}>
                  <View style={styles.timeTitleRow}>
                    <Clock size={15} color={C.fiesta} />
                    <Text style={styles.timeLabel}>Time</Text>
                  </View>
                  <View style={styles.timeStepper}>
                    <Pressable onPress={() => nudgeMinutes(-15)} style={styles.stepBtn}>
                      <Text style={styles.stepText}>-15m</Text>
                    </Pressable>
                    <Text style={styles.timeDisplay}>
                      {hh}:{mm}
                    </Text>
                    <Pressable onPress={() => nudgeMinutes(15)} style={styles.stepBtn}>
                      <Text style={styles.stepText}>+15m</Text>
                    </Pressable>
                  </View>
                </View>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.quickTimeRow}
                >
                  {QUICK_TIMES.map((slot) => {
                    const active = draft.getHours() === slot.hour && draft.getMinutes() === slot.minute;
                    return (
                      <Pressable
                        key={slot.label}
                        onPress={() => setTime(slot.hour, slot.minute)}
                        style={[styles.timeChip, active && styles.timeChipActive]}
                      >
                        <Text style={[styles.timeChipText, active && styles.timeChipTextActive]}>
                          {slot.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>

              <Button
                label={`Confirm ${formatDateButtonLabel(draft)}`}
                onPress={() => {
                  onChange(draft);
                  setOpen(false);
                }}
              />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  fieldWrap: { gap: 6 },
  label: { fontSize: 12, fontWeight: "700", color: C.ink },
  triggerRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  trigger: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: C.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.hairline,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  triggerText: { fontSize: 14, fontWeight: "600", color: C.ink },
  triggerPlaceholder: { color: C.graphite, fontWeight: "400" },
  clearBtn: {
    width: 40,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(11, 31, 30, 0.56)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: C.canvas,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: "hidden",
  },
  sheetHeader: {
    backgroundColor: C.stage,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  sheetTitle: { fontSize: 17, fontWeight: "800", color: C.stageInk },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(248, 246, 241, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  sheetBody: { padding: 16, gap: 14 },
  monthBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  monthTitle: { fontSize: 16, fontWeight: "800", color: C.ink },
  navArrow: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  weekRow: { flexDirection: "row" },
  weekText: {
    flex: 1,
    textAlign: "center",
    fontSize: 11,
    fontWeight: "700",
    color: C.graphite,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  dayCell: {
    width: "14.285%",
    aspectRatio: 1.08,
    alignItems: "center",
    justifyContent: "center",
  },
  dayCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  dayToday: {
    borderWidth: 1.5,
    borderColor: C.marigold,
    backgroundColor: C.marigoldTint,
  },
  daySelected: {
    backgroundColor: C.fiesta,
  },
  dayNum: { fontSize: 14, fontWeight: "700", color: C.ink },
  dayPast: { color: "#C2BEB4" },
  daySelectedText: { color: "#FFFFFF" },
  timeSection: {
    backgroundColor: C.surface,
    borderRadius: festitaRadii.poster,
    borderWidth: 1,
    borderColor: C.hairline,
    padding: 12,
    gap: 10,
  },
  timeHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  timeTitleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  timeLabel: { fontSize: 13, fontWeight: "700", color: C.ink },
  timeStepper: { flexDirection: "row", alignItems: "center", gap: 8 },
  stepBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: festitaRadii.pill,
    backgroundColor: C.surfaceMuted,
  },
  stepText: { fontSize: 12, fontWeight: "700", color: C.ink },
  timeDisplay: { fontSize: 16, fontWeight: "800", color: C.ink, minWidth: 50, textAlign: "center" },
  quickTimeRow: { gap: 8 },
  timeChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: festitaRadii.pill,
    borderWidth: 1,
    borderColor: C.hairline,
    backgroundColor: C.canvas,
  },
  timeChipActive: { backgroundColor: C.stage, borderColor: C.stage },
  timeChipText: { fontSize: 12, fontWeight: "700", color: C.ink },
  timeChipTextActive: { color: "#FFFFFF" },
});

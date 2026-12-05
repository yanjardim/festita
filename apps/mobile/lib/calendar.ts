import * as Calendar from "expo-calendar";
import { Linking, Platform } from "react-native";
import { buildGoogleCalendarUrl, type CalendarEventInput } from "@festita/shared";

export function buildNativeCalendarPayload(event: CalendarEventInput) {
  const startDate = new Date(event.startsAt);
  const endDate = event.endsAt
    ? new Date(event.endsAt)
    : new Date(startDate.getTime() + 2 * 60 * 60 * 1000);

  return {
    title: event.title,
    startDate,
    endDate,
    location: event.location ?? undefined,
    notes: [event.description?.trim(), event.url ? `Festita: ${event.url}` : ""]
      .filter(Boolean)
      .join("\n\n"),
    alarms: [{ relativeOffset: -120 }], // 2-hour reminder
  };
}

/**
 * Inserts an event directly into the native iOS/Android calendar via expo-calendar,
 * falling back cleanly to a Google Calendar deep link if permission is declined.
 */
export async function saveEventToDeviceCalendar(
  event: CalendarEventInput,
): Promise<{ savedNatively: boolean; calendarEventId?: string }> {
  try {
    const { status } = await Calendar.requestCalendarPermissionsAsync();
    if (status !== "granted") {
      await Linking.openURL(buildGoogleCalendarUrl(event));
      return { savedNatively: false };
    }

    const calendars = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
    const writable =
      calendars.find((c) => c.allowsModifications && c.isPrimary) ??
      calendars.find((c) => c.allowsModifications);

    let calendarId = writable?.id;
    if (!calendarId && Platform.OS === "ios") {
      const def = await Calendar.getDefaultCalendarAsync();
      calendarId = def.id;
    }

    if (!calendarId) {
      await Linking.openURL(buildGoogleCalendarUrl(event));
      return { savedNatively: false };
    }

    const id = await Calendar.createEventAsync(calendarId, buildNativeCalendarPayload(event));
    return { savedNatively: true, calendarEventId: id };
  } catch {
    await Linking.openURL(buildGoogleCalendarUrl(event));
    return { savedNatively: false };
  }
}

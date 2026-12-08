import * as React from "react";
import { Tabs } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CalendarDays, Compass, Flag, PlusCircle, User } from "lucide-react-native";
import { festitaColors } from "@festita/design-tokens";
import { useTranslation } from "@festita/i18n";

const C = festitaColors.light;

export default function TabsLayout() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, 10);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: {
          backgroundColor: C.stage,
        },
        tabBarActiveTintColor: C.stageInk,
        tabBarInactiveTintColor: C.stageMuted,
        tabBarStyle: {
          backgroundColor: C.stage,
          borderTopWidth: 0,
          elevation: 0,
          shadowOpacity: 0,
          height: 58 + bottomInset,
          paddingBottom: bottomInset,
          paddingTop: 10,
        },
        tabBarItemStyle: {
          paddingVertical: 2,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: "700",
          marginTop: 3,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t("common.discover"),
          tabBarIcon: ({ color, size, focused }) => (
            <Compass size={size} color={focused ? C.fiesta : color} />
          ),
        }}
      />
      <Tabs.Screen
        name="communities"
        options={{
          title: t("common.communities"),
          tabBarIcon: ({ color, size, focused }) => (
            <Flag size={size} color={focused ? C.fiesta : color} />
          ),
        }}
      />
      <Tabs.Screen
        name="create"
        options={{
          title: t("common.create"),
          tabBarIcon: ({ color, size, focused }) => (
            <PlusCircle size={size} color={focused ? C.fiesta : color} />
          ),
        }}
      />
      <Tabs.Screen
        name="my-events"
        options={{
          title: t("common.calendar"),
          tabBarIcon: ({ color, size, focused }) => (
            <CalendarDays size={size} color={focused ? C.fiesta : color} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: t("common.profile"),
          tabBarIcon: ({ color, size, focused }) => (
            <User size={size} color={focused ? C.fiesta : color} />
          ),
        }}
      />
    </Tabs>
  );
}

import * as React from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { festitaColors } from "@festita/design-tokens";
import { MobileI18nProvider } from "@/lib/i18n";
import { MobileAuthProvider } from "@/lib/auth";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 15_000, retry: 1 },
  },
});

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <MobileI18nProvider>
        <QueryClientProvider client={queryClient}>
          <MobileAuthProvider>
            <StatusBar style="light" />
            <Stack
              screenOptions={{
                headerStyle: { backgroundColor: festitaColors.light.stage },
                headerTintColor: festitaColors.light.stageInk,
                headerTitleStyle: { fontWeight: "800" },
                contentStyle: { backgroundColor: festitaColors.light.canvas },
              }}
            >
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
              <Stack.Screen
                name="event/[slug]"
                options={{
                  headerShown: false,
                  contentStyle: { backgroundColor: festitaColors.light.canvas },
                }}
              />
              <Stack.Screen
                name="manage/[slug]"
                options={{
                  headerShown: false,
                  contentStyle: { backgroundColor: festitaColors.light.stage },
                }}
              />
            </Stack>
          </MobileAuthProvider>
        </QueryClientProvider>
      </MobileI18nProvider>
    </SafeAreaProvider>
  );
}

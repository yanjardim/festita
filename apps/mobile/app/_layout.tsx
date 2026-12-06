import * as React from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { festitaColors } from "@festita/design-tokens";
import { MobileAuthProvider } from "@/lib/auth";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 15_000, retry: 1 },
  },
});

export default function RootLayout() {
  return (
    <SafeAreaProvider>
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
          </Stack>
        </MobileAuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

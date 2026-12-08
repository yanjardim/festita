import * as React from "react";

/**
 * State for a RefreshControl that only spins when the user actually pulls.
 *
 * Don't bind `refreshing` to React Query's `isRefetching`: background refetches
 * (after a vote, a reaction, or an SSE ping) would flip it to true, and iOS then
 * shifts the ScrollView to reveal the spinner, so the content jumps while the
 * user is reading or tapping.
 */
export function usePullToRefresh(refresh: () => Promise<unknown>) {
  const [refreshing, setRefreshing] = React.useState(false);
  const onRefresh = React.useCallback(async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }, [refresh]);
  return { refreshing, onRefresh };
}

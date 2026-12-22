import { QueryClient, installQueryRuntime } from "tanstack-query-nsh";

/**
 * Shared QueryClient for the app. The runtime bridge wires nsh's batch,
 * lifecycle and network signals into query-core; focus sync stays disabled
 * below so foreground refreshes remain owned by the existing app lifecycle.
 */
installQueryRuntime();

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      // Show the existing error copy and retry buttons promptly instead of
      // hiding the failure behind query-core's default three retries.
      retry: 0,
      refetchOnWindowFocus: false,
    },
  },
});

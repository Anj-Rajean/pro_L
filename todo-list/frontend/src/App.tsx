import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "react-router";
import { router } from "./routes/router";

// Une seule instance du cache pour toutes les pages.
const client = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});

export function App() {
  return (
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}

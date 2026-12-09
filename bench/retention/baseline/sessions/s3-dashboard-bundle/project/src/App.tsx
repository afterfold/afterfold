import { lazy, Suspense } from "react";
import { ThemeProvider } from "./shared/theme";
import { BillingPanel } from "./legacy/BillingPanel";

const ChartsRoute = lazy(() => import("./charts/ChartsRoute"));

export function App() {
  return (
    <ThemeProvider>
      <header>Ops dashboard</header>
      <Suspense fallback={<p>Loading charts…</p>}>
        <ChartsRoute />
      </Suspense>
      <BillingPanel />
    </ThemeProvider>
  );
}

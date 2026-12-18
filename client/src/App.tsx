import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Suspense, lazy } from "react";
import { Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";

// The chat screen (LiveKit, media players, emoji picker) dominates the bundle;
// loading it on demand keeps the first paint of the login screen small.
const Chat = lazy(() => import("./pages/Chat"));
const Admin = lazy(() => import("./pages/Admin"));
const Bots = lazy(() => import("./pages/Bots"));

function RouteFallback() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-[#0B1B33] text-cyan-100/70">
      <span className="animate-pulse font-mono text-xs uppercase tracking-widest">Carregando</span>
    </div>
  );
}

function Router() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <Switch>
        <Route path="/" component={Chat} />
        <Route path="/admin" component={Admin} />
        <Route path="/bots" component={Bots} />
        <Route path="/404" component={NotFound} />
        <Route component={NotFound} />
      </Switch>
    </Suspense>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="dark">
        <TooltipProvider>
          <Toaster position="bottom-right" theme="dark" />
          <Router />
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;

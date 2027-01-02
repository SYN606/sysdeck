import { Suspense, lazy, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Navigate, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import OsLogo from "./components/OsLogo";
import { DialogProvider } from "./components/DialogProvider";
import { ToastProvider } from "./components/ToastProvider";
import LoginPage from "./pages/LoginPage";
import { applyDistroTheme } from "./utils/distroTheme";
import type { UserIdentity } from "./types";

const OverviewPage = lazy(() => import("./pages/OverviewPage"));
const ProcessesPage = lazy(() => import("./pages/ProcessesPage"));
const FilesPage = lazy(() => import("./pages/FilesPage"));
const TerminalPage = lazy(() => import("./pages/TerminalPage"));
const ServicesPage = lazy(() => import("./pages/ServicesPage"));
const TasksPage = lazy(() => import("./pages/TasksPage"));
const LogsPage = lazy(() => import("./pages/LogsPage"));
const NetworkPage = lazy(() => import("./pages/NetworkPage"));
const FirewallPage = lazy(() => import("./pages/FirewallPage"));
const AccessPage = lazy(() => import("./pages/AccessPage"));
const UsersPage = lazy(() => import("./pages/UsersPage"));
const PluginPage = lazy(() => import("./pages/PluginPage"));

function PageFallback() {
  return (
    <div className="p-4 text-sm text-zinc-400">Loading module...</div>
  );
}

export default function App() {
  const [user, setUser] = useState<UserIdentity | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => setUser(data))
      .finally(() => setCheckingAuth(false));

    fetch("/api/auth/host")
      .then((res) => (res.ok ? res.json() : null))
      .then((host) => {
        if (!host) return;
        applyDistroTheme(host.os_id, host.os_id_like);
        if (host.hostname) {
          document.title = `SysDeck · ${host.hostname}`;
        }
        const container = document.createElement("div");
        const root = createRoot(container);
        flushSync(() => {
          root.render(<OsLogo osId={host.os_id} osIdLike={host.os_id_like} />);
        });
        let svg = container.innerHTML;
        root.unmount();
        if (!svg.includes("xmlns=")) {
          svg = svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
        }
        let link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
        if (!link) {
          link = document.createElement("link");
          link.rel = "icon";
          link.type = "image/svg+xml";
          document.head.appendChild(link);
        }
        link.href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
      })
      .catch(() => { });
  }, []);

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
  };

  if (checkingAuth) {
    return (
      <div className="grid min-h-screen place-items-center text-sm text-zinc-400">
        Loading SysDeck...
      </div>
    );
  }

  return (
    <ToastProvider>
      <DialogProvider>
        <Routes>
      <Route
        path="/login"
        element={user ? <Navigate to="/" replace /> : <LoginPage onSuccess={setUser} />}
      />
      <Route
        path="/"
        element={
          user ? (
            <Layout user={user} onUserUpdate={setUser} onLogout={handleLogout} />
          ) : (
            <Navigate to="/login" replace />
          )
        }
      >
        <Route
          index
          element={
            user ? (
              <Suspense fallback={<PageFallback />}>
                <OverviewPage currentUser={user} />
              </Suspense>
            ) : null
          }
        />
        <Route
          path="processes"
          element={
            user ? (
              <Suspense fallback={<PageFallback />}>
                <ProcessesPage currentUser={user} />
              </Suspense>
            ) : null
          }
        />
        <Route
          path="files"
          element={
            <Suspense fallback={<PageFallback />}>
              <FilesPage homeDir={user?.home_dir ?? "/"} />
            </Suspense>
          }
        />
        <Route
          path="terminal"
          element={
            <Suspense fallback={<PageFallback />}>
              <TerminalPage />
            </Suspense>
          }
        />
        <Route
          path="services"
          element={
            user ? (
              <Suspense fallback={<PageFallback />}>
                <ServicesPage currentUser={user} />
              </Suspense>
            ) : null
          }
        />
        <Route
          path="tasks"
          element={
            user ? (
              <Suspense fallback={<PageFallback />}>
                <TasksPage currentUser={user} />
              </Suspense>
            ) : null
          }
        />
        <Route
          path="logs"
          element={
            <Suspense fallback={<PageFallback />}>
              <LogsPage />
            </Suspense>
          }
        />
        <Route
          path="network"
          element={
            user ? (
              <Suspense fallback={<PageFallback />}>
                <NetworkPage currentUser={user} />
              </Suspense>
            ) : null
          }
        />
        <Route
          path="firewall"
          element={
            user ? (
              <Suspense fallback={<PageFallback />}>
                <FirewallPage currentUser={user} />
              </Suspense>
            ) : null
          }
        />
        <Route
          path="access"
          element={
            user ? (
              <Suspense fallback={<PageFallback />}>
                <AccessPage currentUser={user} />
              </Suspense>
            ) : null
          }
        />
        <Route
          path="users"
          element={
            user ? (
              <Suspense fallback={<PageFallback />}>
                <UsersPage currentUser={user} />
              </Suspense>
            ) : null
          }
        />
        <Route
          path="ext/:pluginId"
          element={
            <Suspense fallback={<PageFallback />}>
              <PluginPage />
            </Suspense>
          }
        />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </DialogProvider>
    </ToastProvider>
  );
}

import { Suspense, lazy, useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import LoginPage from "./pages/LoginPage";
import type { UserIdentity } from "./types";

const OverviewPage = lazy(() => import("./pages/OverviewPage"));
const FilesPage = lazy(() => import("./pages/FilesPage"));
const TerminalPage = lazy(() => import("./pages/TerminalPage"));
const UsersPage = lazy(() => import("./pages/UsersPage"));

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
            <Suspense fallback={<PageFallback />}>
              <OverviewPage />
            </Suspense>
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
          path="users"
          element={
            user ? (
              <Suspense fallback={<PageFallback />}>
                <UsersPage currentUser={user} />
              </Suspense>
            ) : null
          }
        />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

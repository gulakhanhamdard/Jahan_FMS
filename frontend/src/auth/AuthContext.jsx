import { useState, useMemo, useCallback, useEffect } from "react";
import {
  api,
  clearOfflineSession,
  setOfflineOwner,
  setUnauthorizedHandler,
} from "../api/client";
import { downloadOfflineLists } from "../api/offlineLists";
import { AuthContext } from "./auth-context";

// Only a non-secret account id is stored locally. The session itself is an
// HttpOnly cookie that JavaScript cannot read or exfiltrate.
const USER_KEY = "jahan_fms_user_id";
const LEGACY_TOKEN_KEY = "jahan_fms_token";

const storedUserId = () => {
  const raw = localStorage.getItem(USER_KEY);
  if (raw && Number.isInteger(Number(raw))) return Number(raw);

  // Upgrade sessions created by the old bearer-token build: keep the id,
  // discard the token. The cookie from login replaces the credential.
  const legacy = localStorage.getItem(LEGACY_TOKEN_KEY);
  localStorage.removeItem(LEGACY_TOKEN_KEY);
  if (legacy) {
    try {
      const payload = JSON.parse(
        atob(legacy.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
      );
      if (Number.isInteger(payload.id)) {
        localStorage.setItem(USER_KEY, String(payload.id));
        return payload.id;
      }
    } catch {
      // An unreadable token is discarded rather than trusted.
    }
  }
  return null;
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const restoreSession = useCallback(async () => {
    const userId = storedUserId();
    setOfflineOwner(userId);

    try {
      const data = await api.get("/users/me");
      if (!data?.user?.id) throw new Error("No active session");

      let currentUser = data.user;
      if (userId !== currentUser.id) {
        // The cookie belongs to a different account than the cached snapshots.
        clearOfflineSession();
        setOfflineOwner(currentUser.id);
        currentUser = (await api.get("/users/me"))?.user ?? currentUser;
      }

      localStorage.setItem(USER_KEY, String(currentUser.id));
      localStorage.removeItem(LEGACY_TOKEN_KEY);
      setUser(currentUser);
      downloadOfflineLists(currentUser);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Defer to a microtask so the effect body never calls setState directly.
    void Promise.resolve().then(restoreSession);
  }, [restoreSession]);

  const handleUnauthorized = useCallback(() => {
    clearOfflineSession();
    setUser(null);
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(LEGACY_TOKEN_KEY);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(handleUnauthorized);
    return () => setUnauthorizedHandler(null);
  }, [handleUnauthorized]);

  useEffect(() => {
    const onOnline = () => void restoreSession();
    const onStorage = (event) => {
      if (event.key !== USER_KEY && event.key !== LEGACY_TOKEN_KEY) return;
      setLoading(true);
      void restoreSession();
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("storage", onStorage);
    };
  }, [restoreSession]);

  const establishSession = useCallback(async (account) => {
    if (!account?.id) throw new Error("The server did not return an account");
    setOfflineOwner(account.id);
    try {
      const profile = await api.get("/users/me");
      localStorage.setItem(USER_KEY, String(profile.user.id));
      localStorage.removeItem(LEGACY_TOKEN_KEY);
      setUser(profile.user);
      downloadOfflineLists(profile.user);
      return profile.user;
    } catch (error) {
      clearOfflineSession();
      throw error;
    }
  }, []);

  const login = useCallback(
    async (email, password) => {
      const data = await api.post("/users/login", { email, password });
      if (data?.mfaRequired) {
        return { mfaRequired: true, mfaToken: data.mfaToken, user: data.user };
      }
      const user = await establishSession(data?.user);
      if (data?.mfaEnrollmentRequired) {
        return { ...user, mfaEnrollmentRequired: true };
      }
      return user;
    },
    [establishSession],
  );

  const verifyMfa = useCallback(
    async (mfaToken, code) => {
      const data = await api.post("/users/mfa/verify", { mfaToken, code });
      return establishSession(data?.user);
    },
    [establishSession],
  );

  const logout = useCallback(async () => {
    try {
      await api.post("/users/logout");
    } catch {
      // The local session is removed even when the device is offline.
    }
    clearOfflineSession();
    setUser(null);
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(LEGACY_TOKEN_KEY);
  }, []);

  const updateUser = useCallback(
    async (payload) => {
      const data = await api.patch("/users/me", payload);
      if (payload.password) await logout();
      else setUser((current) => ({ ...current, ...data }));
      return data;
    },
    [logout],
  );

  const hasPermission = useCallback(
    (permission) =>
      Boolean(
        user &&
          (user.role === "ADMIN" || user.permissions?.includes(permission)),
      ),
    [user],
  );

  const value = useMemo(
    () => ({
      user,
      loading,
      login,
      verifyMfa,
      logout,
      updateUser,
      hasPermission,
      isAuthenticated: Boolean(user),
      mfaSetupRequired: Boolean(user?.mfaSetupRequired),
      isAdmin: Boolean(user && user.role === "ADMIN"),
      isFinance: Boolean(user && user.role === "FINANCE"),
      isTeacher: Boolean(user && user.role === "TEACHER"),
      isStudent: Boolean(user && user.role === "STUDENT"),
    }),
    [user, loading, login, verifyMfa, logout, updateUser, hasPermission],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

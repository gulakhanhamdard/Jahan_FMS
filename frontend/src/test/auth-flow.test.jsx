import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, clearOfflineSession, setOfflineOwner, setUnauthorizedHandler } from "../api/client";
import { downloadOfflineLists } from "../api/offlineLists";
import { AuthProvider } from "../auth/AuthContext";
import { useAuth } from "../auth/auth-context";

vi.mock("../api/client", () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn() },
  clearOfflineSession: vi.fn(),
  setOfflineOwner: vi.fn(),
  setUnauthorizedHandler: vi.fn(),
}));

vi.mock("../api/offlineLists", () => ({ downloadOfflineLists: vi.fn() }));

const profile = { id: 7, name: "Finance User", role: "FINANCE", permissions: [] };

describe("authentication with cookie sessions and MFA", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    api.get.mockResolvedValue({ user: profile });
    downloadOfflineLists.mockImplementation(() => {});
  });

  it("keeps the login challenge separate from an established session", async () => {
    localStorage.setItem("jahan_fms_user_id", "7");
    api.post
      .mockResolvedValueOnce({
        mfaRequired: true,
        mfaToken: "short-lived-challenge",
        user: { id: 7, name: "Finance User" },
      })
      .mockResolvedValueOnce({ user: profile });

    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.user).toEqual(profile));
    const profileCallsBeforeLogin = api.get.mock.calls.length;

    let loginResult;
    await act(async () => {
      loginResult = await result.current.login("finance@example.com", "Password123!");
    });

    expect(loginResult).toMatchObject({ mfaRequired: true, mfaToken: "short-lived-challenge" });
    expect(api.post).toHaveBeenCalledWith("/users/login", {
      email: "finance@example.com",
      password: "Password123!",
    });
    expect(api.get).toHaveBeenCalledTimes(profileCallsBeforeLogin);

    await act(async () => {
      await result.current.verifyMfa("short-lived-challenge", "123456");
    });

    expect(api.post).toHaveBeenLastCalledWith("/users/mfa/verify", {
      mfaToken: "short-lived-challenge",
      code: "123456",
    });
    expect(result.current.user).toEqual(profile);
    expect(localStorage.getItem("jahan_fms_user_id")).toBe("7");
    expect(localStorage.getItem("jahan_fms_token")).toBeNull();
    expect(setOfflineOwner).toHaveBeenCalledWith(7);
    expect(setUnauthorizedHandler).toHaveBeenCalled();
    expect(clearOfflineSession).not.toHaveBeenCalled();
  });

  it("surfaces the production enrollment requirement after login", async () => {
    localStorage.setItem("jahan_fms_user_id", "7");
    api.post.mockResolvedValue({
      mfaEnrollmentRequired: true,
      user: { id: 7, role: "FINANCE" },
    });
    api.get.mockResolvedValue({
      user: { ...profile, mfaSetupRequired: true },
      mfaPolicy: { requiredForPrivileged: true },
    });

    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await waitFor(() => expect(result.current.user).toBeTruthy());

    let loginResult;
    await act(async () => {
      loginResult = await result.current.login("finance@example.com", "Password123!");
    });

    expect(loginResult.mfaEnrollmentRequired).toBe(true);
    expect(result.current.mfaSetupRequired).toBe(true);
    expect(api.get).toHaveBeenLastCalledWith("/users/me");
  });

  it("discards a legacy bearer token and keeps only the account id", async () => {
    const payload = btoa(JSON.stringify({ id: 7 }));
    localStorage.setItem("jahan_fms_token", `header.${payload}.signature`);

    renderHook(() => useAuth(), { wrapper: AuthProvider });

    await waitFor(() => expect(localStorage.getItem("jahan_fms_user_id")).toBe("7"));
    expect(localStorage.getItem("jahan_fms_token")).toBeNull();
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, clearOfflineSession, setOfflineOwner } from "../api/client";

const jsonResponse = (data) => ({
  ok: true,
  status: 200,
  headers: { get: (name) => (name === "Content-Type" ? "application/json" : null) },
  json: async () => data,
});

describe("cookie-backed API sessions", () => {
  beforeEach(() => {
    localStorage.clear();
    clearOfflineSession();
    vi.stubGlobal("navigator", { onLine: true, userAgent: "test" });
  });

  it("sends the session cookie without putting a bearer token in JavaScript storage", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({
      user: { id: 7, role: "FINANCE", permissions: [] },
      offline: { allowed: false, maxDays: 7 },
    }));
    vi.stubGlobal("fetch", fetchMock);
    localStorage.setItem("jahan_fms_token", "legacy-secret");

    setOfflineOwner(7);
    const data = await api.get("/users/me");

    expect(data.user.id).toBe(7);
    expect(fetchMock).toHaveBeenCalled();
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/users/me");
    expect(options.credentials).toBe("include");
    expect(options.headers.Authorization).toBeUndefined();
    expect(localStorage.getItem("jahan_fms_token")).toBe("legacy-secret");
  });

  it("does not invent an Authorization header for ordinary writes", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ id: 1 }));
    vi.stubGlobal("fetch", fetchMock);

    await api.post("/expenses", { description: "Paper", amount: 10 });

    const [, options] = fetchMock.mock.calls[0];
    expect(options.credentials).toBe("include");
    expect(options.headers.Authorization).toBeUndefined();
  });
});

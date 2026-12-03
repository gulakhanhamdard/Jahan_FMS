import { describe, expect, it } from "vitest";
import {
  canQueueChange,
  keepEntryDate,
  requiresRevision,
  revisionPaths,
} from "../api/offlineRoutes";

describe("attendance offline routing", () => {
  it("queues attendance sheet saves", () => {
    expect(canQueueChange("POST", "/attendance/sessions")).toBe(true);
  });

  it("requires the cached sheet revision before replaying attendance", () => {
    expect(requiresRevision("POST", "/attendance/sessions")).toBe(true);
    expect(requiresRevision("POST", "/students")).toBe(false);
    expect(requiresRevision("PATCH", "/students/7")).toBe(true);
  });

  it("keeps normal revision candidates and accepts an explicit sheet source", () => {
    expect(revisionPaths("/attendance/sessions")).toEqual(["/attendance/sessions"]);
    expect(keepEntryDate("POST", "/attendance/sessions", { date: "2026-12-03" })).toEqual({
      date: "2026-12-03",
    });
  });
});

import { beforeAll, describe, expect, it, vi } from "vitest";

const DB_NAME = "jahan-fms-offline";

const transactionDone = (transaction) => new Promise((resolve, reject) => {
  transaction.oncomplete = () => resolve();
  transaction.onabort = () => reject(transaction.error);
});

let store;

beforeAll(async () => {
  await new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = request.onerror = request.onblocked = () => resolve();
  });

  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      database.createObjectStore("reads", { keyPath: ["owner", "path"] })
        .createIndex("owner", "owner");
      database.createObjectStore("changes", { keyPath: "sequence", autoIncrement: true })
        .createIndex("owner", "owner");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const transaction = db.transaction("reads", "readwrite");
  transaction.objectStore("reads").put({
    owner: "legacy",
    path: "/students",
    data: [{ name: "Plaintext student" }],
    checkedAt: Date.now(),
  });
  await transactionDone(transaction);
  db.close();

  vi.resetModules();
  store = await import("../api/offlineStore");
});

describe("offline storage upgrade", () => {
  it("discards plaintext v1 snapshots instead of trusting them", async () => {
    expect(await store.readSnapshot("legacy", "/students")).toBeNull();
  });
});

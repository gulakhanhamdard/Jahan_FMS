import { beforeAll, describe, expect, it, vi } from "vitest";

const DB_NAME = "jahan-fms-offline";

const requestResult = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

const transactionDone = (transaction) => new Promise((resolve, reject) => {
  transaction.oncomplete = () => resolve();
  transaction.onabort = () => reject(transaction.error);
});

const deleteDatabase = () => new Promise((resolve) => {
  const request = indexedDB.deleteDatabase(DB_NAME);
  request.onsuccess = request.onerror = request.onblocked = () => resolve();
});

let store;

beforeAll(async () => {
  await deleteDatabase();
  vi.resetModules();
  store = await import("../api/offlineStore");
});

describe("encrypted offline storage", () => {
  it("stores snapshots and queued bodies as ciphertext, then decrypts them on read", async () => {
    const owner = JSON.stringify(["/api", 7]);
    await store.writeSnapshot({
      owner,
      path: "/students/12",
      data: { name: "Sensitive Student", fee: 1250 },
      revision: 3,
      checkedAt: Date.now(),
    });
    await store.addChange({
      owner,
      path: "/students/12",
      method: "PATCH",
      body: { name: "Sensitive Student" },
      deviceId: "device-1",
      id: "operation-1",
    });

    const db = await requestResult(indexedDB.open(DB_NAME, 2));
    const reads = await requestResult(db.transaction("reads").objectStore("reads").getAll());
    const changes = await requestResult(db.transaction("changes").objectStore("changes").getAll());
    db.close();

    expect(reads).toHaveLength(1);
    expect(reads[0].data.iv).toBeTruthy();
    expect(JSON.stringify(reads)).not.toContain("Sensitive Student");
    expect(JSON.stringify(changes)).not.toContain("Sensitive Student");

    const snapshot = await store.readSnapshot(owner, "/students/12");
    expect(snapshot.data).toEqual({ name: "Sensitive Student", fee: 1250 });
    const pending = await store.listChanges(owner);
    expect(pending[0].body).toEqual({ name: "Sensitive Student" });
  });

  it("marks a tampered queued body instead of replaying it", async () => {
    const owner = JSON.stringify(["/api", 8]);
    await store.addChange({
      owner,
      path: "/expenses",
      method: "POST",
      body: { description: "Tamper me", amount: 10 },
      deviceId: "device-2",
      id: "operation-2",
    });

    const db = await requestResult(indexedDB.open(DB_NAME, 2));
    const transaction = db.transaction("changes", "readwrite");
    const changes = transaction.objectStore("changes");
    const rows = (await requestResult(changes.getAll())).filter((row) => row.owner === owner);
    await requestResult(changes.put({ ...rows[0], body: { iv: "bad", data: "bad" } }));
    await transactionDone(transaction);
    db.close();

    const pending = await store.listChanges(owner);
    expect(pending[0].error).toMatch(/could not be decrypted/);
    expect(pending[0].body).toBeNull();
  });
});

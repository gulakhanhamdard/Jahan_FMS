const DB_NAME = "jahan-fms-offline";
const DB_VERSION = 2;
const KEY_ID = "snapshot-key";

let database;
let keyPromise;

const connect = () => {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("reads")) {
        db.createObjectStore("reads", { keyPath: ["owner", "path"] })
          .createIndex("owner", "owner");
      }
      if (!db.objectStoreNames.contains("changes")) {
        db.createObjectStore("changes", { keyPath: "sequence", autoIncrement: true })
          .createIndex("owner", "owner");
      }
      if (!db.objectStoreNames.contains("keys")) {
        db.createObjectStore("keys", { keyPath: "id" });
      }
      // v1 held plaintext student and fee records. They cannot be trusted and
      // are discarded rather than migrated into the encrypted store.
      if (request.oldVersion < 2) {
        request.transaction.objectStore("reads").clear();
        request.transaction.objectStore("changes").clear();
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    database = undefined;
    throw error;
  });
  return database;
};

const transact = async (storeName, mode, work) => {
  const db = await connect();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const request = work(tx.objectStore(storeName));
    tx.oncomplete = () => resolve(request?.result);
    tx.onabort = () => reject(tx.error);
  });
};

// CryptoKey objects are structured-cloneable and are stored non-extractable:
// same-origin scripts can use the key, but cannot read its raw bytes out.
const loadKey = async () => {
  const db = await connect();
  return new Promise((resolve, reject) => {
    const request = db.transaction("keys", "readonly").objectStore("keys").get(KEY_ID);
    request.onsuccess = () => resolve(request.result?.value ?? null);
    request.onerror = () => reject(request.error);
  });
};

const createKey = async () => {
  const withLock = async () => {
    const existing = await loadKey();
    if (existing) return existing;
    const key = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
    await transact("keys", "readwrite", (store) =>
      store.put({ id: KEY_ID, value: key }),
    );
    return loadKey();
  };

  if (navigator.locks) {
    return navigator.locks.request("jahan-fms-offline-key", withLock);
  }
  return withLock();
};

const getKey = () => {
  keyPromise ??= loadKey()
    .then((key) => key ?? createKey())
    .catch((error) => {
      keyPromise = undefined;
      throw error;
    });
  return keyPromise;
};

const encode = (buffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buffer)));

const decode = (text) =>
  Uint8Array.from(atob(text), (character) => character.charCodeAt(0));

const encrypt = async (value) => {
  const key = await getKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(value ?? null));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);
  return { iv: encode(iv), data: encode(ciphertext) };
};

const decrypt = async (payload) => {
  if (!payload?.iv || !payload?.data) return null;
  const key = await getKey();
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: decode(payload.iv) },
    key,
    decode(payload.data),
  );
  return JSON.parse(new TextDecoder().decode(plaintext));
};

export const readSnapshot = async (owner, path) => {
  const record = await transact("reads", "readonly", (store) =>
    store.get([owner, path]),
  );
  if (!record) return null;
  const data = await decrypt(record.data);
  return data === null ? null : { ...record, data };
};

export const writeSnapshot = async ({ owner, path, data, revision, checkedAt }) => {
  const encrypted = await encrypt(data);
  return transact("reads", "readwrite", (store) =>
    store.put({ owner, path, revision, checkedAt, data: encrypted }),
  );
};

export const deleteSnapshot = (owner, path) =>
  transact("reads", "readwrite", (store) => store.delete([owner, path]));

const removeSnapshots = (owner, shouldRemove) =>
  transact("reads", "readwrite", (store) => {
    const request = store.index("owner").openCursor(owner);
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      if (shouldRemove(cursor.value)) cursor.delete();
      cursor.continue();
    };
  });

export const clearSnapshots = (owner) => removeSnapshots(owner, () => true);
export const pruneSnapshots = (owner, cutoff) =>
  removeSnapshots(owner, ({ checkedAt }) => !checkedAt || checkedAt < cutoff);

export const addChange = async (change) => {
  const body = await encrypt(change.body ?? null);
  return transact("changes", "readwrite", (store) =>
    store.add({ ...change, body }),
  );
};

export const updateChange = async (change) => {
  const body = await encrypt(change.body ?? null);
  return transact("changes", "readwrite", (store) =>
    store.put({ ...change, body }),
  );
};

export const listChanges = async (owner) => {
  const rows = await transact("changes", "readonly", (store) =>
    store.index("owner").getAll(owner),
  );
  return Promise.all(rows.map(async (row) => {
    try {
      return { ...row, body: await decrypt(row.body) };
    } catch {
      return { ...row, body: null, error: "This saved change could not be decrypted. Review it before retrying." };
    }
  }));
};

export const deleteChange = (sequence) =>
  transact("changes", "readwrite", (store) => store.delete(sequence));

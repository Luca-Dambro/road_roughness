const DATABASE_NAME = "road-roughness-mapper";
const DATABASE_VERSION = 1;

function requestAsPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error("Transazione annullata"));
  });
}

export class TripStorage {
  constructor() {
    this.database = null;
  }

  async open() {
    if (this.database) return this.database;
    if (!globalThis.indexedDB) throw new Error("IndexedDB non è disponibile in questo browser.");

    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains("trips")) {
        const trips = database.createObjectStore("trips", { keyPath: "id" });
        trips.createIndex("startedAt", "startedAt");
        trips.createIndex("status", "status");
      }
      if (!database.objectStoreNames.contains("chunks")) {
        const chunks = database.createObjectStore("chunks", { keyPath: "id" });
        chunks.createIndex("tripId", "tripId");
      }
      if (!database.objectStoreNames.contains("settings")) {
        database.createObjectStore("settings", { keyPath: "key" });
      }
    };

    this.database = await requestAsPromise(request);
    return this.database;
  }

  async putTrip(trip) {
    const database = await this.open();
    const transaction = database.transaction("trips", "readwrite");
    transaction.objectStore("trips").put(structuredClone(trip));
    await transactionDone(transaction);
    return trip;
  }

  async getTrip(id) {
    const database = await this.open();
    const transaction = database.transaction("trips", "readonly");
    return requestAsPromise(transaction.objectStore("trips").get(id));
  }

  async getTrips() {
    const database = await this.open();
    const transaction = database.transaction("trips", "readonly");
    const trips = await requestAsPromise(transaction.objectStore("trips").getAll());
    return trips.sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt));
  }

  async saveChunk(tripId, kind, sequence, rows, columns) {
    if (!rows.length) return;
    const database = await this.open();
    const transaction = database.transaction("chunks", "readwrite");
    transaction.objectStore("chunks").put({
      id: `${tripId}:${kind}:${String(sequence).padStart(8, "0")}`,
      tripId,
      kind,
      sequence,
      columns,
      rows,
    });
    await transactionDone(transaction);
  }

  async getChunks(tripId, kind = null) {
    const database = await this.open();
    const transaction = database.transaction("chunks", "readonly");
    const index = transaction.objectStore("chunks").index("tripId");
    const chunks = await requestAsPromise(index.getAll(IDBKeyRange.only(tripId)));
    return chunks
      .filter((chunk) => !kind || chunk.kind === kind)
      .sort((a, b) => a.sequence - b.sequence);
  }

  async deleteTrip(id) {
    const database = await this.open();
    const transaction = database.transaction(["trips", "chunks"], "readwrite");
    transaction.objectStore("trips").delete(id);
    const chunkStore = transaction.objectStore("chunks");
    const index = chunkStore.index("tripId");
    const keys = await requestAsPromise(index.getAllKeys(IDBKeyRange.only(id)));
    for (const key of keys) chunkStore.delete(key);
    await transactionDone(transaction);
  }

  async setSetting(key, value) {
    const database = await this.open();
    const transaction = database.transaction("settings", "readwrite");
    transaction.objectStore("settings").put({ key, value });
    await transactionDone(transaction);
  }

  async getSetting(key, fallback = null) {
    const database = await this.open();
    const transaction = database.transaction("settings", "readonly");
    const record = await requestAsPromise(transaction.objectStore("settings").get(key));
    return record?.value ?? fallback;
  }
}


// Synthetic module fixture. Host transaction/identity rules are tested in Dart.
export function dataObjects(now) {
  const records = new Map();
  const open = (id, ttlSeconds = null) => ({
    async get(key) {
      return (await this.entry(key))?.value ?? null;
    },
    async entry(key) {
      const row = records.get(`${id}:${key}`);
      return row && (row.freshUntil === null || row.freshUntil > now()) ? structuredClone(row) : null;
    },
    async set(key, value) {
      records.set(`${id}:${key}`, {
        key,
        value: structuredClone(value),
        fetchedAt: now(),
        freshUntil: ttlSeconds === null ? null : now() + ttlSeconds * 1000,
      });
    },
    async delete(key) {
      records.delete(`${id}:${key}`);
    },
    async list({ prefix = "", afterKey = "", limit = 32 } = {}) {
      const result = [];
      for (const [address, row] of [...records].sort(([a], [b]) => a.localeCompare(b))) {
        if (
          address.startsWith(`${id}:`) &&
          row.key.startsWith(prefix) &&
          row.key > afterKey &&
          (await this.entry(row.key))
        )
          result.push(structuredClone(row));
      }
      return result.slice(0, limit);
    },
  });
  return { records, storage: { open: (id) => open(id) }, cache: { open: (id) => open(id, 300) } };
}

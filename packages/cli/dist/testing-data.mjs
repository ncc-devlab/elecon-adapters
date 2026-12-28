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
    async set(key, value, options) {
      const ttl = ttlSeconds === null ? null : (options?.ttlSeconds ?? ttlSeconds);
      records.set(`${id}:${key}`, {
        key,
        value: structuredClone(value),
        fetchedAt: now(),
        freshUntil: ttl === null ? null : now() + ttl * 1000,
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
    ...(ttlSeconds === null
      ? {
          async save(key, value) {
            await this.set(key, value);
          },
          async remove(key) {
            await this.delete(key);
          },
        }
      : {
          async getOrLoad(key, load, options) {
            const existing = await this.get(key);
            if (existing !== null) return existing;
            const loaded = await load();
            await this.set(key, loaded, options);
            return loaded;
          },
        }),
  });
  return { records, storage: { open: (id) => open(id) }, cache: { open: (id) => open(id, 300) } };
}

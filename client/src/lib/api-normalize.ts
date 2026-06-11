/** Coerce API payloads to arrays (Mongo vs PG response shape differences). */
export function asApiArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    for (const key of ["records", "data", "items", "notifications"]) {
      const nested = obj[key];
      if (Array.isArray(nested)) return nested as T[];
    }
  }
  return [];
}

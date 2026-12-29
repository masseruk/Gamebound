/** No imports, so it is safe in browser code. */
export function formatMinutes(minutes: number | null | undefined): string {
  if (minutes == null) return "Unknown";
  if (minutes < 1) return "0 min";
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h >= 100 || m === 0 ? `${h.toLocaleString("en-GB")} h` : `${h} h ${m} min`;
}
export const formatHours = (minutes: number | null | undefined) =>
  minutes == null ? "Unknown" : minutes < 60 ? `${Math.round(minutes)} min` : `${(minutes / 60).toFixed(minutes < 600 ? 1 : 0).replace(/\.0$/, "")} h`;
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
export function formatBytes(n: number | null | undefined) {
  if (n == null) return "Unknown";
  const units = ["bytes", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)} ${units[i]}`;
}

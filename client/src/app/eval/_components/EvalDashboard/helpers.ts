/** Map a 0..1 ratio to a whole percentage; null (not available) stays null. */
export function toPct(value: number | null | undefined): number | null {
  return value == null ? null : Math.round(value * 100);
}

export function fmtDate(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

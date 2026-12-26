export function formatEta(mins: number | null | undefined): string {
  if (mins === null || mins === undefined || !Number.isFinite(mins)) return "—";
  const total = Math.max(0, Math.round(mins));
  if (total < 60) {
    return `${total} ${total === 1 ? "min" : "mins"}`;
  }
  const hours = Math.floor(total / 60);
  const rem = total % 60;
  const hrLabel = `${hours} ${hours === 1 ? "hr" : "hrs"}`;
  if (rem === 0) return hrLabel;
  const minLabel = `${rem} ${rem === 1 ? "min" : "mins"}`;
  return `${hrLabel} ${minLabel}`;
}

/** Today’s calendar month as YYYY-MM. */
export function monthNowYm(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** Previous calendar month as YYYY-MM. */
export function previousMonth(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** Units consumed for invoice month = reading on1st of `month` minus reading on 1st of previous month. */
export function consumedFromReadings(
  readingCurrent: number | null | undefined,
  readingPrevious: number | null | undefined,
): number {
  if (
    readingCurrent == null ||
    readingPrevious == null ||
    !Number.isFinite(readingCurrent) ||
    !Number.isFinite(readingPrevious)
  ) {
    return 0;
  }
  return Math.max(0, readingCurrent - readingPrevious);
}

export function electricityChargeFromUnits(
  units: number,
  rate: number,
): number {
  return Math.round(Math.max(0, units) * Math.max(0, rate));
}

export function billTotal(
  rent: number,
  electricity: number,
  misc: number,
): number {
  return rent + electricity + misc;
}

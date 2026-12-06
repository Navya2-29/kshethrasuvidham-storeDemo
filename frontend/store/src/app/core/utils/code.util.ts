/**
 * Computes the next sequential numeric code starting from '1' for a list of master records.
 */
export function getNextNumericCode(records: any[] | null | undefined, codeKey: string): string {
  let maxCode = 0;
  for (const row of records || []) {
    const raw = String(row?.[codeKey] ?? '').trim();
    if (/^\d+$/.test(raw)) {
      const num = parseInt(raw, 10);
      if (num > maxCode) {
        maxCode = num;
      }
    }
  }
  return String(maxCode + 1);
}

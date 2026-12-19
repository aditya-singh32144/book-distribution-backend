export interface ParsedSheetDevotee {
  phoneNumber: string | null; // +91XXXXXXXXXX, or null if missing in sheet
  name: string;
  facilitator: string;
  teamClass: string;
  dailyTarget: number;
  totalDistributed: number;
  dailyCounts: Record<string, number>; // yyyy-MM-dd -> books
}

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

/**
 * Normalizes a phone number from the sheet into `+91XXXXXXXXXX`.
 * Returns null if the value does not contain a valid 10-digit Indian mobile.
 */
export function normalizeSheetPhone(raw: string | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  let ten = digits;
  if (digits.length === 12 && digits.startsWith('91')) {
    ten = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    ten = digits.slice(1);
  }
  if (!/^[6-9]\d{9}$/.test(ten)) {
    return null;
  }
  return `+91${ten}`;
}

/**
 * Parses `20-Oct-26` or `01-Nov-2026` into `YYYY-MM-DD`.
 */
export function parseSheetDateHeader(raw: string | undefined): string | null {
  if (!raw) return null;
  const match = raw.trim().match(/^(\d{1,2})-([A-Za-z]{3})-(\d{2,4})$/);
  if (!match) return null;
  const day = Number.parseInt(match[1], 10);
  const month = MONTH_MAP[match[2].toLowerCase()];
  let year = Number.parseInt(match[3], 10);
  if (!month || day < 1 || day > 31) return null;
  if (year < 100) year += 2000;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseIntSafe(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/,/g, '').trim();
  if (!cleaned) return 0;
  const n = Number.parseInt(cleaned, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function parseDistributionLogRows(rows: string[][]): ParsedSheetDevotee[] {
  if (rows.length === 0) return [];

  const headerIdx = rows.findIndex(
    (r) =>
      r.some((c) => c.trim().toLowerCase() === 'name') &&
      r.some((c) => c.trim().toLowerCase() === 'phone number'),
  );
  if (headerIdx === -1) return [];

  const header = rows[headerIdx].map((h) => h.trim());
  const colIndex = (name: string): number =>
    header.findIndex((h) => h.toLowerCase() === name.toLowerCase());

  const nameCol = colIndex('Name');
  const phoneCol = colIndex('Phone Number');
  const facilitatorCol = colIndex('Facilitator');
  const classCol = colIndex('Class');
  const targetCol = colIndex('Distribution Target');
  const totalCol = colIndex('Total Distributed');

  const dateCols: Array<{ index: number; dateKey: string }> = [];
  for (let i = 0; i < header.length; i++) {
    const dateKey = parseSheetDateHeader(header[i]);
    if (dateKey) {
      dateCols.push({ index: i, dateKey });
    }
  }

  const parsed: ParsedSheetDevotee[] = [];
  const seenPhones = new Set<string>();

  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.length === 0) continue;

    const name = (row[nameCol] ?? '').trim();
    const phone = normalizeSheetPhone(row[phoneCol]);
    if (!name) continue;
    if (phone && seenPhones.has(phone)) continue;
    if (phone) seenPhones.add(phone);

    const facilitator =
      facilitatorCol >= 0 ? (row[facilitatorCol] ?? '').trim() : '';
    const teamClass = classCol >= 0 ? (row[classCol] ?? '').trim() : '';
    const dailyTarget =
      targetCol >= 0 ? parseIntSafe(row[targetCol]) : 0;

    const dailyCounts: Record<string, number> = {};
    let computedSum = 0;
    for (const dc of dateCols) {
      const count = parseIntSafe(row[dc.index]);
      if (count > 0) {
        dailyCounts[dc.dateKey] = count;
        computedSum += count;
      }
    }

    const sheetTotal = totalCol >= 0 ? parseIntSafe(row[totalCol]) : 0;
    const totalDistributed = sheetTotal > 0 ? sheetTotal : computedSum;

    parsed.push({
      phoneNumber: phone,
      name,
      facilitator,
      teamClass,
      dailyTarget,
      totalDistributed,
      dailyCounts,
    });
  }

  return parsed;
}

/**
 * Net worth from a Google Sheet tab. The Apps Script reads the tab (see readSheets in google-apps-script.js).
 * The user owns the sheet layout (e.g. an INDmoney export), so the code picks columns by header name.
 */

import type { Holding, NetWorthSettings, SheetSource } from '../types';

/** Header row: the first row with at least two non-empty text cells */
export const findHeaderRow = (values: unknown[][]): number =>
  values.findIndex(row => row.filter(c => typeof c === 'string' && c.trim() && Number.isNaN(Number(c))).length >= 2);

/** Header names of the tab, without blanks and repeats (a tab can have several "-" columns) */
export const headerNames = (values: unknown[][]): string[] => {
  const index = findHeaderRow(values);
  return index < 0 ? [] : [...new Set(values[index].map(c => String(c ?? '').trim()).filter(Boolean))];
};

const pick = (headers: string[], patterns: RegExp[]) => {
  for (const pattern of patterns) {
    // "market_value" and "Market Value" match the same pattern
    const found = headers.find(h => pattern.test(h.toLowerCase().replace(/[_-]+/g, ' ')));
    if (found) return found;
  }
  return undefined;
};

export type SheetColumns = Omit<SheetSource, 'sheet' | 'rows'>;
const COLUMN_KEYS = ['nameColumn', 'valueColumn', 'groupColumn', 'investedColumn', 'gainColumn', 'memberColumn', 'xirrColumn', 'noteColumn'] as const;

/** Best guess of the sheet columns */
export const guessColumns = (headers: string[]): SheetColumns => ({
  nameColumn: pick(headers, [/^(asset|instrument|scheme|fund|stock|holding|security|investment)s?\s*name/, /^(name|investment|instrument|scheme)$/, /name/, /asset|instrument|scheme|holding|security|stock|fund/]),
  valueColumn: pick(headers, [/current\s*value/, /market\s*value/, /present\s*value/, /^value$/, /value/, /balance/, /amount/]),
  // Asset type (Mutual Fund, EPF, US Stock) before asset class (Indian Equity): the type names are more specific
  groupColumn: pick(headers, [/asset\s*type/, /asset\s*class/, /^(type|category|class)$/, /category|type|class|segment|product/]),
  investedColumn: pick(headers, [/invested\s*(amount|value)/, /^invested$/, /cost\s*(value|basis)?$/, /(buy|purchase)\s*value/]),
  gainColumn: pick(headers, [/^(total\s*)?(pnl|p&l|gain|profit)$/, /^(interest\s*total|total\s*interest)$/]),
  memberColumn: pick(headers, [/^(member|owner|holder)(\s*name)?$/]),
  xirrColumn: pick(headers, [/^xirr$/, /xirr/]),
  noteColumn: undefined,
});

/** The tabs to read. Settings from older versions have one tab in `sheet` and the column fields. */
export const sheetSources = (netWorth: NetWorthSettings | null): SheetSource[] => {
  if (netWorth?.sources) return netWorth.sources;
  if (!netWorth?.sheet) return [];
  const legacy: SheetSource = { sheet: netWorth.sheet };
  for (const key of COLUMN_KEYS) if (key in netWorth) legacy[key] = netWorth[key as keyof NetWorthSettings] as string | undefined;
  return [legacy];
};

/** Settings with `sources` and without the single-tab fields of older versions */
export const withSources = (netWorth: NetWorthSettings, sources: SheetSource[]): NetWorthSettings => {
  const next: Record<string, unknown> = { ...netWorth, sources };
  for (const key of ['sheet', ...COLUMN_KEYS]) delete next[key];
  return next as unknown as NetWorthSettings;
};

/** A tab gives rows when it has a value column, or both an invested and a gain column */
export const sourceComplete = (source: SheetColumns): boolean =>
  Boolean(source.valueColumn || (source.investedColumn && source.gainColumn));

const round = (n: number) => Math.round(n * 100) / 100;

const toNumber = (cell: unknown): number => {
  if (typeof cell === 'number') return cell;
  if (typeof cell !== 'string') return NaN;
  const negative = /^\s*\(.*\)\s*$/.test(cell) || /^\s*-/.test(cell);
  const n = parseFloat(cell.replace(/,/g, '').match(/\d+(?:\.\d+)?|(?<![a-z])\.\d+/i)?.[0] ?? '');
  return negative ? -n : n;
};

/**
 * Rows under the header with a numeric value, at most `source.rows` of them.
 * Value = value column, else invested + gain. Invested = invested column, else value − gain.
 * With a name column, rows without a name or named like a total are dropped, so a "Total" line does not count twice.
 * Without a name column, each row takes the tab name (e.g. a tab whose only row is its total).
 */
export const parseHoldings = (values: unknown[][], source: SheetSource): Holding[] => {
  const headerIndex = findHeaderRow(values);
  if (headerIndex < 0 || !sourceComplete(source)) return [];
  const headers = values[headerIndex].map(c => String(c ?? '').trim());
  const column = (name?: string) => (name ? headers.indexOf(name) : -1);
  const [nameCol, valueCol, groupCol, investedCol, gainCol, memberCol, xirrCol, noteCol] = COLUMN_KEYS.map(key => column(source[key]));
  if ((source.nameColumn && nameCol < 0) || (source.valueColumn && valueCol < 0)) return [];
  const number = (row: unknown[], col: number) => (col >= 0 ? toNumber(row[col]) : NaN);
  const text = (row: unknown[], col: number) => (col >= 0 ? String(row[col] ?? '').trim() : '');
  const rows = values.slice(headerIndex + 1);
  const holdings: Holding[] = [];
  for (const row of source.rows ? rows.slice(0, source.rows) : rows) {
    const name = nameCol >= 0 ? text(row, nameCol) : source.sheet;
    const gain = number(row, gainCol);
    const invested = investedCol >= 0 ? number(row, investedCol) : number(row, valueCol) - gain;
    const value = valueCol >= 0 ? number(row, valueCol) : invested + gain;
    if (!name || !Number.isFinite(value) || (nameCol >= 0 && /^(grand\s*)?total\b/i.test(name))) continue;
    const group = groupCol >= 0 ? text(row, groupCol) : source.sheet;
    const member = text(row, memberCol);
    const xirr = number(row, xirrCol);
    const noteCell = noteCol >= 0 ? row[noteCol] : '';
    const note = typeof noteCell === 'number' ? String(round(noteCell)) : String(noteCell ?? '').trim();
    holdings.push({
      name: name.slice(0, 200),
      value: round(value),
      ...(group ? { group: group.slice(0, 60) } : {}),
      ...(member ? { member: member.slice(0, 100) } : {}),
      ...(Number.isFinite(invested) ? { invested: round(invested) } : {}),
      ...(Number.isFinite(xirr) ? { xirr: round(xirr) } : {}),
      ...(note ? { note: `${source.noteColumn}: ${note}`.slice(0, 120) } : {}),
    });
  }
  return holdings.slice(0, MAX_HOLDINGS);
};

/** Firebase rules accept holdings 0-499 */
export const MAX_HOLDINGS = 500;
/** Firebase rules accept sources 0-9 */
export const MAX_SOURCES = 10;

/**
 * Reads every tab and joins the rows. A tab that fails or gives no rows fails the whole read,
 * so a refresh never saves a part of the net worth.
 * @throws Error that names the tab
 */
export const readSources = async (exportUrl: string, token: string, sources: SheetSource[]): Promise<Holding[]> => {
  const all = await Promise.all(sources.map(async source => {
    try {
      const body = await callScript(exportUrl, token, { action: 'read', sheet: source.sheet });
      const holdings = parseHoldings(body.values as unknown[][], source);
      if (holdings.length === 0) throw new Error('No rows found. The layout may have changed; open setup and pick the columns again.');
      return holdings;
    } catch (error) {
      throw new Error(`Tab "${source.sheet}": ${(error as Error).message}`);
    }
  }));
  return all.flat().slice(0, MAX_HOLDINGS);
};

/**
 * Gain of the holdings that have an invested amount. Rows without one (e.g. a vehicle) do not count.
 * @returns null when no row has an invested amount
 */
export const holdingGain = (holdings: Holding[]): { invested: number; gain: number } | null => {
  const withCost = holdings.filter(h => h.invested !== undefined);
  if (withCost.length === 0) return null;
  const invested = withCost.reduce((s, h) => s + h.invested!, 0);
  return { invested, gain: withCost.reduce((s, h) => s + h.value, 0) - invested };
};

/**
 * Value-weighted mean XIRR (percent) of the holdings that have one.
 * ponytail: a weighted mean of per-holding XIRR is an approximation, not a true portfolio XIRR.
 * A true XIRR needs the cash flow dates, and the sheet does not give them.
 * @returns null when no holding with a positive value has an XIRR
 */
export const weightedXirr = (holdings: Holding[]): number | null => {
  const rated = holdings.filter(h => h.xirr !== undefined && h.value > 0);
  const total = rated.reduce((s, h) => s + h.value, 0);
  return total > 0 ? round(rated.reduce((s, h) => s + h.xirr! * h.value, 0) / total) : null;
};

/** Totals per group, largest first */
export const groupHoldings = (holdings: Holding[]): [string, number][] => {
  const groups = new Map<string, number>();
  for (const h of holdings) groups.set(h.group || 'Investments', (groups.get(h.group || 'Investments') || 0) + h.value);
  return [...groups].sort(([, a], [, b]) => b - a);
};

/** Apps Script web app URL. Firebase rules check the same pattern for preferences.exportUrl. */
export const SCRIPT_URL_PATTERN = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;
/** Shortest token the script accepts (READ_TOKEN script property) */
export const MIN_SCRIPT_TOKEN = 24;

/**
 * Calls the Apps Script web app (export, sheets, read) with a text/plain POST. That is a "simple" request:
 * no CORS preflight, which Apps Script cannot answer. The app can read the JSON reply, so it sees a refusal.
 * The token goes in the body, never in the URL. The script refuses every action without it.
 * @throws Error when the URL is not an Apps Script URL, or with the script's message when it refuses
 */
export const callScript = async (exportUrl: string, token: string, params: Record<string, unknown>): Promise<Record<string, unknown>> => {
  if (!SCRIPT_URL_PATTERN.test(exportUrl)) throw new Error('The Web App URL must look like https://script.google.com/macros/s/.../exec. Fix it in Settings.');
  if (token.length < MIN_SCRIPT_TOKEN) throw new Error('Set the script token in Settings (the READ_TOKEN script property).');
  const response = await fetch(exportUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...params, token }) });
  let body: Record<string, unknown>;
  try {
    body = await response.json();
  } catch {
    throw new Error('The Apps Script did not return JSON. Update the script and deploy a new version (see Settings).');
  }
  if (!body.success) throw new Error(String(body.message || 'The Apps Script refused the request.'));
  return body;
};

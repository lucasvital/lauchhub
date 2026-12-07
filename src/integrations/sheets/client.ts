import { google, type sheets_v4 } from 'googleapis';
import { config } from '../../config.js';
import { getRawValue } from '../../db/global-config.js';
import { FatalError, TransientError, classifyHttpError } from '../_shared/errors.js';

let cachedClient: sheets_v4.Sheets | null = null;
let cachedCredsSource: string | null = null; // value-key the cache was built from

/**
 * Resolve the service account JSON from (in order):
 *   1. `global_config.google_service_account_json` row (set via painel /settings)
 *   2. `GOOGLE_SERVICE_ACCOUNT_JSON` env var (legacy / boot fallback)
 *
 * The painel-stored value wins so operators can rotate the JSON without
 * redeploying the gateway.
 */
async function resolveCredsString(): Promise<string | null> {
  const dbValue = await getRawValue('google_service_account_json');
  if (dbValue && dbValue.trim() !== '') return dbValue;
  const envValue = config.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (envValue && envValue.trim() !== '') return envValue;
  return null;
}

/**
 * Decode the Google service account credential from env. Accepts either:
 *   (a) Raw JSON — the original payload Google gives you
 *   (b) Base64-encoded JSON — workaround for environments that mangle the
 *       newlines in `private_key` (Coolify, Docker -e, etc.)
 *
 * Detection: starts with `{` → raw JSON; otherwise treat as base64.
 */
export function parseServiceAccount(raw: string): { client_email: string; private_key: string } {
  let jsonText = raw.trim();
  if (!jsonText.startsWith('{')) {
    try {
      jsonText = Buffer.from(jsonText, 'base64').toString('utf8').trim();
    } catch (err) {
      throw new FatalError(
        `GOOGLE_SERVICE_ACCOUNT_JSON is not raw JSON nor valid base64: ${String(err)}`,
        'bad_json',
      );
    }
  }
  try {
    return JSON.parse(jsonText) as { client_email: string; private_key: string };
  } catch (err) {
    throw new FatalError(
      `Invalid GOOGLE_SERVICE_ACCOUNT_JSON (length=${raw.length}): ${String(err)}`,
      'bad_json',
    );
  }
}

async function getClient(): Promise<sheets_v4.Sheets> {
  const raw = await resolveCredsString();
  if (!raw) {
    throw new FatalError(
      'Google service account not configured — set it in /settings (Service Account JSON) or via GOOGLE_SERVICE_ACCOUNT_JSON env var',
      'no_credentials',
    );
  }

  // Cache invalidates when the source string changes (e.g. user updates JSON
  // in /settings). Avoids stale auth after a rotation.
  if (cachedClient && cachedCredsSource === raw) return cachedClient;

  const creds = parseServiceAccount(raw);

  const auth = new google.auth.JWT({
    email: creds.client_email,
    key: creds.private_key,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });

  cachedClient = google.sheets({ version: 'v4', auth });
  cachedCredsSource = raw;
  return cachedClient;
}

/**
 * Canonical 33-column header — fixed schema dictated by the customer's
 * downstream pivot/formula sheets. Do NOT reorder. "Aquisição" (trailing) is
 * the per-campaign funnel label, filled from job.config.sheets_acquisition.
 *
 * Some columns are computed by spreadsheet formulas (Campaign Name, Adset
 * Name, Ad Name, utm_id=) so the worker writes empty strings for them and
 * lets the sheet's own formulas derive values from the s=/m=/c=/co=/t= cols.
 */
export const SHEETS_HEADER = [
  'ID',
  'Data Criação',
  'Evento',
  'Nome',
  'E-mail',
  'Telefone',
  'Instagram',
  'Cidade',
  'Moeda',
  'Valor oferta',
  'ID do produto',
  'Transaction',
  'Preço',
  'Order Bump?',
  'Produto',
  'Líquido',
  'sck',
  's=',
  'm=',
  'c=',
  'co=',
  't=',
  'utm_id=',
  'Campaign Name',
  'Adset Name',
  'Ad Name',
  'Moeda Produto',
  'Moeda Original',
  'Moeda de recebimento',
  'Preço Original',
  'Tipo Pagamento',
  'execution',
  'Aquisição',
] as const;

const HEADER_RANGE_ROW1 = 'A1:AG1';
const APPEND_RANGE_COLUMNS = 'A:AG'; // A..AG = the 33 canonical columns

// Per-(spreadsheet+tab) write serialization. appendRow reads the next free row
// then writes it; without this lock two concurrent jobs could compute the same
// row and clobber each other (the sheets worker runs at concurrency 5).
const sheetTails = new Map<string, Promise<unknown>>();

function withSheetLock<T>(key: string, task: () => Promise<T>): Promise<T> {
  const prev = sheetTails.get(key) ?? Promise.resolve();
  const run = prev.then(task, task); // run regardless of the previous outcome
  sheetTails.set(
    key,
    run.then(
      () => undefined,
      () => undefined,
    ),
  );
  return run;
}

function escapeTab(tab: string): string {
  // Sheet names with spaces / special chars must be wrapped in single quotes.
  return /^[A-Za-z0-9_]+$/.test(tab) ? tab : `'${tab.replace(/'/g, "''")}'`;
}

async function ensureHeader(
  client: sheets_v4.Sheets,
  spreadsheetId: string,
  tab: string,
): Promise<void> {
  const range = `${escapeTab(tab)}!${HEADER_RANGE_ROW1}`;
  try {
    const r = await client.spreadsheets.values.get({ spreadsheetId, range });
    const row = r.data.values?.[0];
    if (!row || row[0] !== SHEETS_HEADER[0]) {
      await client.spreadsheets.values.update({
        spreadsheetId,
        range,
        valueInputOption: 'RAW',
        requestBody: { values: [SHEETS_HEADER as unknown as string[]] },
      });
    }
  } catch (err) {
    const status = (err as { code?: number }).code;
    if (typeof status === 'number') throw classifyHttpError(status, err);
    throw new TransientError(`Sheets ensureHeader error: ${String(err)}`, 'network');
  }
}

export interface AppendInput {
  spreadsheetId: string;
  /** Tab/sheet name within the spreadsheet. Required. */
  tab: string;
  row: (string | number | null)[];
}

/**
 * Compute the first empty row (1-based). Reads the whole A:AG block so trailing
 * rows that have data only in far-right columns (legacy n8n leftovers) still
 * count — we append AFTER them instead of overwriting.
 */
async function findNextRow(
  client: sheets_v4.Sheets,
  spreadsheetId: string,
  tab: string,
): Promise<number> {
  const range = `${escapeTab(tab)}!${APPEND_RANGE_COLUMNS}`;
  const r = await client.spreadsheets.values.get({ spreadsheetId, range });
  return (r.data.values?.length ?? 0) + 1;
}

/**
 * Explicit-range writes (`A{n}:W{n}`) do NOT auto-grow the sheet the way
 * `values.append` does, so once a tab's rows fill up every append fails with
 * HTTP 400 "exceeds grid limits". Ensure the tab's grid has room for `neededRow`
 * before writing, expanding in a 1000-row chunk so this isn't needed on every append.
 * Best-effort: if the tab/sheetId can't be resolved we return and let the write
 * surface the real error instead of masking it.
 */
async function ensureRowCapacity(
  client: sheets_v4.Sheets,
  spreadsheetId: string,
  tab: string,
  neededRow: number,
): Promise<void> {
  const meta = await client.spreadsheets.get({
    spreadsheetId,
    fields: 'sheets(properties(sheetId,title,gridProperties(rowCount)))',
  });
  const props = meta.data.sheets?.find((s) => s.properties?.title === tab)?.properties;
  if (!props || props.sheetId == null) return;
  const rowCount = props.gridProperties?.rowCount ?? 0;
  if (neededRow <= rowCount) return;
  await client.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [
        {
          appendDimension: {
            sheetId: props.sheetId,
            dimension: 'ROWS',
            length: neededRow - rowCount + 1000, // generous buffer so we rarely expand
          },
        },
      ],
    },
  });
}

// Columns X, Y, Z (0-based 23, 24, 25 — "Campaign Name", "Adset Name",
// "Ad Name") are computed by the customer's own sheet formulas (typically an
// ARRAYFORMULA). We must NOT write them: overwriting a formula-owned cell with
// an empty value breaks the ARRAYFORMULA spill (#REF! "would overwrite data"),
// which wipes the computed column and leaves cells that look merged/blank. So
// the row is written in two segments around that gap: A:W and AA:AG.
const FORMULA_GAP_START = 23; // index of "Campaign Name" (column X)
const FORMULA_GAP_END = 26; // index of "Moeda Produto" (column AA) — first after the gap

/**
 * Split a full 33-column row into the two write segments that skip the
 * formula-owned columns X:Z — `before` = A:W (cols 0-22), `after` = AA:AG
 * (cols 26-32). Nulls become empty strings.
 */
export function splitRowForWrite(row: (string | number | null)[]): {
  before: (string | number)[];
  after: (string | number)[];
} {
  const clean = (v: string | number | null): string | number => (v == null ? '' : v);
  return {
    before: row.slice(0, FORMULA_GAP_START).map(clean),
    after: row.slice(FORMULA_GAP_END).map(clean),
  };
}

/**
 * Append a row to explicit ranges — `A{n}:W{n}` + `AA{n}:AG{n}`, skipping the
 * formula-owned columns X:Z. Explicit ranges (not `values.append`, which
 * auto-detects a "table" origin and drifted into column AA on messy tabs)
 * guarantee the row starts at column A. Serialized per sheet+tab so the
 * read-next-row / write pair is atomic.
 */
export async function appendRow(input: AppendInput): Promise<void> {
  const client = await getClient();
  await ensureHeader(client, input.spreadsheetId, input.tab);

  await withSheetLock(`${input.spreadsheetId}::${input.tab}`, async () => {
    try {
      const nextRow = await findNextRow(client, input.spreadsheetId, input.tab);
      // Grow the grid if the tab is full — explicit-range writes don't auto-expand.
      await ensureRowCapacity(client, input.spreadsheetId, input.tab, nextRow);
      const tab = escapeTab(input.tab);
      const { before, after } = splitRowForWrite(input.row);
      await client.spreadsheets.values.batchUpdate({
        spreadsheetId: input.spreadsheetId,
        requestBody: {
          valueInputOption: 'USER_ENTERED',
          data: [
            { range: `${tab}!A${nextRow}:W${nextRow}`, values: [before] },
            { range: `${tab}!AA${nextRow}:AG${nextRow}`, values: [after] },
          ],
        },
      });
    } catch (err) {
      const status = (err as { code?: number }).code;
      if (typeof status === 'number') throw classifyHttpError(status, err);
      throw new TransientError(`Sheets append error: ${String(err)}`, 'network');
    }
  });
}

// Column indexes (0-based, into the A:AG row) used by the refund lookup.
// Must stay in sync with SHEETS_HEADER / buildRow.
const COL_EVENT = 2; //  C — Evento
const COL_EMAIL = 4; //  E — E-mail
const COL_PRODUCT_ID = 10; // K — ID do produto
const COL_PRODUCT_NAME = 14; // O — Produto

// Event/status labels that mean a row is already refunded.
const REFUNDED_LABELS = new Set(['refunded', 'compra_reembolsada']);

export interface FindPurchaseInput {
  spreadsheetId: string;
  tab: string;
  email: string;
  productId?: string | null;
  productName?: string | null;
}

export interface FindPurchaseResult {
  /** 1-based sheet row of the most recent approved purchase to mark, or null. */
  rowNumber: number | null;
  /** True if a matching row is already flagged refunded (idempotency signal). */
  alreadyRefunded: boolean;
}

/**
 * Locate the buyer's approved-purchase row by email + product, so a later
 * refund/chargeback can flip its status. Matches on email (exact, case-
 * insensitive) AND product (product_id preferred, else product_name). Only
 * rows whose Evento is `compra_aprovada` are eligible; the most recent one
 * wins. Rows already marked refunded set `alreadyRefunded` instead.
 */
export async function findPurchaseRow(input: FindPurchaseInput): Promise<FindPurchaseResult> {
  const client = await getClient();
  const range = `${escapeTab(input.tab)}!A:AG`;
  let rows: string[][];
  try {
    const r = await client.spreadsheets.values.get({ spreadsheetId: input.spreadsheetId, range });
    rows = (r.data.values ?? []) as string[][];
  } catch (err) {
    const status = (err as { code?: number }).code;
    if (typeof status === 'number') throw classifyHttpError(status, err);
    throw new TransientError(`Sheets findPurchaseRow error: ${String(err)}`, 'network');
  }

  const targetEmail = input.email.trim().toLowerCase();
  const pid = input.productId?.trim() || null;
  const pname = input.productName?.trim().toLowerCase() || null;

  let rowNumber: number | null = null;
  let alreadyRefunded = false;

  // Skip header (row 0). Sheet rows are 1-based → array index i is sheet row i+1.
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i] ?? [];
    if ((row[COL_EMAIL] ?? '').trim().toLowerCase() !== targetEmail) continue;

    const rowPid = (row[COL_PRODUCT_ID] ?? '').trim();
    const rowPname = (row[COL_PRODUCT_NAME] ?? '').trim().toLowerCase();
    const productMatch = (pid !== null && rowPid === pid) || (pname !== null && rowPname === pname);
    if (!productMatch) continue;

    const event = (row[COL_EVENT] ?? '').trim().toLowerCase();
    if (REFUNDED_LABELS.has(event)) {
      alreadyRefunded = true;
      continue;
    }
    if (event === 'compra_aprovada') rowNumber = i + 1; // last approved purchase wins
  }

  return { rowNumber, alreadyRefunded };
}

const COL_NAME = 3; //  D — Nome

/** Extract and title-case the first name from a full name ("joão silva" → "João"). */
export function firstNameOf(fullName: string): string {
  const token = fullName.trim().split(/\s+/)[0] ?? '';
  if (!token) return '';
  return token.charAt(0).toUpperCase() + token.slice(1).toLowerCase();
}

export interface ListBuyerNamesInput {
  spreadsheetId: string;
  tab: string;
  /** Max names to return (after dedupe). */
  limit?: number;
  /** 'recent' = newest buyers first (default); 'first' = chronological. */
  order?: 'recent' | 'first';
}

/**
 * Evento/status values (column C) that mean a paid, non-refunded purchase.
 * LaunchHub's own sheets worker writes `compra_aprovada`; sheets populated by
 * Kiwify/n8n (or older flows) store the raw order status `paid`. Accept both
 * so the "list of contemplated buyers" broadcast works across data sources.
 */
const APPROVED_EVENTS = new Set([
  'compra_aprovada',
  'compra aprovada',
  'aprovada',
  'aprovado',
  'paid',
  'approved',
]);

/**
 * Pure: derive the first names of approved buyers from raw sheet rows (A:AG,
 * including the header row). One name per unique buyer (deduped by email so
 * order-bump / repeat-event rows don't double a person). Rows are in append
 * order (chronological); 'recent' returns the newest first, 'first' keeps
 * chronological. `limit` caps the count. A row counts when its Evento/status
 * column is one of APPROVED_EVENTS.
 */
export function extractApprovedFirstNames(
  rows: string[][],
  opts: { limit?: number; order?: 'recent' | 'first' } = {},
): string[] {
  const seen = new Set<string>(); // buyer emails already counted
  const names: string[] = []; // first names, in chronological (append) order

  // Skip header (row 0).
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i] ?? [];
    const event = (row[COL_EVENT] ?? '').trim().toLowerCase();
    if (!APPROVED_EVENTS.has(event)) continue;

    const email = (row[COL_EMAIL] ?? '').trim().toLowerCase();
    const dedupeKey = email || `__row_${i}`; // no email → treat as unique
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const name = firstNameOf(row[COL_NAME] ?? '');
    if (name) names.push(name);
  }

  const ordered = opts.order === 'first' ? names : names.slice().reverse();
  const limit = opts.limit && opts.limit > 0 ? opts.limit : ordered.length;
  return ordered.slice(0, limit);
}

/**
 * Read the campaign Sheet and return the first names of approved buyers. Used
 * by the scheduled "list of contemplated buyers" broadcast.
 */
export async function listApprovedFirstNames(input: ListBuyerNamesInput): Promise<string[]> {
  const client = await getClient();
  const range = `${escapeTab(input.tab)}!A:AG`;
  let rows: string[][];
  try {
    const r = await client.spreadsheets.values.get({ spreadsheetId: input.spreadsheetId, range });
    rows = (r.data.values ?? []) as string[][];
  } catch (err) {
    const status = (err as { code?: number }).code;
    if (typeof status === 'number') throw classifyHttpError(status, err);
    throw new TransientError(`Sheets listApprovedFirstNames error: ${String(err)}`, 'network');
  }
  return extractApprovedFirstNames(rows, { limit: input.limit, order: input.order });
}

export interface UpdateEventInput {
  spreadsheetId: string;
  tab: string;
  rowNumber: number;
  value: string;
}

/** Overwrite the Evento cell (column C) of a specific row. */
export async function updateEventCell(input: UpdateEventInput): Promise<void> {
  const client = await getClient();
  const range = `${escapeTab(input.tab)}!C${input.rowNumber}`;
  try {
    await client.spreadsheets.values.update({
      spreadsheetId: input.spreadsheetId,
      range,
      valueInputOption: 'USER_ENTERED',
      requestBody: { values: [[input.value]] },
    });
  } catch (err) {
    const status = (err as { code?: number }).code;
    if (typeof status === 'number') throw classifyHttpError(status, err);
    throw new TransientError(`Sheets updateEventCell error: ${String(err)}`, 'network');
  }
}

export interface SheetTab {
  /** Stable internal id (sheetId). Use as key, but display `title`. */
  id: number;
  title: string;
}

/**
 * List the tabs (sheets) inside a spreadsheet. Used by the painel to
 * populate the tab picker.
 */
export async function listSheetTabs(spreadsheetId: string): Promise<SheetTab[]> {
  const client = await getClient();
  try {
    const r = await client.spreadsheets.get({
      spreadsheetId,
      fields: 'sheets(properties(sheetId,title))',
    });
    const out: SheetTab[] = [];
    for (const s of r.data.sheets ?? []) {
      if (s.properties?.title != null && s.properties.sheetId != null) {
        out.push({ id: s.properties.sheetId, title: s.properties.title });
      }
    }
    return out;
  } catch (err) {
    const status = (err as { code?: number }).code;
    if (typeof status === 'number') throw classifyHttpError(status, err);
    throw new TransientError(`Sheets listTabs error: ${String(err)}`, 'network');
  }
}

/**
 * Test hook — allows tests to inject a fake client without going through googleapis.
 * Production code never calls this.
 */
export function __setClientForTests(c: sheets_v4.Sheets | null): void {
  cachedClient = c;
  cachedCredsSource = c ? '__test__' : null;
}

/**
 * Diagnostic-only: returns the raw credential string the client would use,
 * or null if neither source is configured. Used by the painel's
 * /api/sheets/diagnostic endpoint.
 */
export async function __getResolvedCredsString(): Promise<string | null> {
  return resolveCredsString();
}

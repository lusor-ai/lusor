const RESERVED = new Set(["row", "lusor_status", "lusor_status_note"]);
const MIN_DIGITS = 5;
const MAX_DIGITS = 40;
const MAX_NUMBERS = 20_000;
const MAX_TEXT_CHARS = 1_500_000;
const MAX_TEXT_ONE = 300_000;
const MAX_TOKENS_ONE = 4000;
const MAX_GROUPS_ONE = 2000;

type Row = Record<string, unknown>;

/** Digits grouped in threes (129,999), or the Indian way with twos before the last three (1,29,999). */
const NUMBER = /(?<!\d)\d{1,2}(?:,\d{2})+,\d{3}(?!\d|,\d)(?:\.\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?|(?<![\d.])(?:\+?\d{1,3}[\s-]?)?\(\d{1,4}\)[\s.-]?\d[\d ./-]*\d|\+?\d[\d ./-]*\d/g;
const DATE_OR_TIME = new RegExp([
  "\\b\\d{4}-\\d{1,2}-\\d{1,2}(?:[T ]\\d{1,2}:\\d{2}(?::\\d{2})?(?:\\.\\d+)?(?:Z|[+-]\\d{2}:?\\d{2})?)?\\b",
  "\\b\\d{1,2}[/.]\\d{1,2}[/.]\\d{2,4}\\b",
  "\\b\\d{1,2}:\\d{2}\\b",
].join("|"));

const digitsOf = (s: string): string => s.replace(/\D/g, "");
const normalise = (s: string): string => s.toLowerCase().replace(/\s+/g, " ").trim();

const MAX_WORDS = 300_000;
const BOUNDS = /\[\d+,\d+\]/g;
const NOT_CONTENT = new Set((
  "the and for with from into onto that this these those there here are was were has have had not but nor any all none " +
  "yes true false null unknown empty found its their our your his her you they them she him who what which when where " +
  "how why than then also only each both other more most less few many some such per via over under upon about after " +
  "before between within without again just very can will would should could may might must does did done item items " +
  "january february march april may june july august september october november december jan feb mar apr jun jul aug sep " +
  "sept oct nov dec monday tuesday wednesday thursday friday saturday sunday mon tue tues wed thu thur thurs fri sat sun " +
  "today tomorrow yesterday week weeks day days").split(" "));
const stem = (w: string): string => {
  const s = w.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  const cut = s.replace(/(?:ings|ing|ed|es|e|s)$/, "");
  return cut.length >= 3 ? cut : s;
};
const wordsOf = (text: string): string[] => text.replace(BOUNDS, " ").match(/\p{L}+/gu) ?? [];

const MAX_FACTS = 300_000;
const FACT_SUBTOKEN_SEP = /[-/\u2010-\u2014]+/;
const DIGIT_PREFIX_MODEL = /^\d+(\p{L}+\d[\p{L}\d]*)$/u;
const factTokensOf = (text: string): string[] => text.replace(/\\u([0-9a-fA-F]{4})/g, (_, h: string) => String.fromCharCode(Number.parseInt(h, 16)))
  .replace(/[\u2018\u2019]/g, "'").split(/[\s"`\\,;()[\]{}<>|=*~\u2248\u2264\u2265]+/)
  .map((t) => t.replace(/^[.:!?'\-_]+|[.:!?'\-_]+$/g, "")).filter((t) => t !== "");
const factKey = (token: string): string => token.toLowerCase().replace(/[^\p{L}\p{N}./:-]/gu, "");
const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*";
const DERIVED_TOKEN = new RegExp([
  "^[+\\-~\u2248]?\\d[\\d.,:]*(?:[a-z\u00b5]{1,4}|%|\u00b0[cf]?)$",
  "^(?:[$\u20ac\u00a3\u00a5\u20b9]|usd|eur|gbp)[\\d.,]+[kmb]?$",
  `^\\d{1,2}[-/.]?${MONTH}(?:[-/.]?\\d{2,4})?$`,
  `^${MONTH}[-/.]?\\d{1,4}(?:[-/.]\\d{2,4})?$`,
  "^\\d{1,2}(?::\\d{2}){1,2}(?:[ap]m|z)?$",
  "^\\d[\\d.,]*[a-z]{0,4}-[a-z]",
  "^[xywh][\\d.,:\\-\u2013]+$",
  "^\\d+x\\d+$",
].join("|"), "i");
const VERSION = /^\d+(?:\.\d+){2,}$/;
const DOTTED_DATE = /^\d{4}\.\d{1,2}\.\d{1,2}$/;
function factTokens(text: string): string[] {
  return factTokensOf(text).map((t) => t.replace(/'s$/i, "")).filter((t) => t.length >= 3 && /\d/.test(t) && !DATE_OR_TIME.test(t) && !DOTTED_DATE.test(t)
    && (VERSION.test(t) || (/\p{L}/u.test(t) && !DERIVED_TOKEN.test(t))));
}
const CONTRACTION = new Set(["it", "he", "let", "everything", "nothing", "something", "everyone", "someone", "nobody", "one"]);
const POSSESSIVE = /(?<![\p{L}\p{N}])(\p{Lu}\p{L}+)'s(?:\s+([\p{L}\p{N}][\p{L}\p{N}-]*))?/gu;

function numbersIn(text: string, limit = Infinity): Map<string, string> {
  const out = new Map<string, string>();
  const add = (key: string, shown: string) => {
    if (key.length >= MIN_DIGITS && key.length <= MAX_DIGITS && !out.has(key)) out.set(key, shown.trim());
  };
  let seen = 0;
  for (const m of text.matchAll(NUMBER)) {
    if (digitsOf(m[0]).length < MIN_DIGITS) continue;
    if (++seen > limit) { out.set("", ""); break; }
    add(digitsOf(m[0]), m[0]);
    const groups = m[0].split(/\s+/).filter((g) => /\d/.test(g));
    if (groups.length > 4 || digitsOf(m[0]).length > MAX_DIGITS) {
      const upTo = Math.min(groups.length, MAX_GROUPS_ONE);
      if (groups.length > upTo) out.set("", "");
      for (let i = 0; i < upTo; i++) {
        for (let n = 1; n <= 4 && i + n <= groups.length; n++) {
          const run = groups.slice(i, i + n).join(" ");
          add(digitsOf(run), run);
        }
      }
    }
  }
  return out;
}

export class ReadEvidence {
  private readonly nums = new Map<string, string>();
  private readonly texts: string[] = [];
  private textChars = 0;
  private readonly words = new Set<string>();
  private readonly facts = new Set<string>();

  note(text: string, withWords = true): void {
    if (!text) return;
    if (withWords) { this.noteWords(text); this.noteFacts(text); }
    for (const [key, shown] of numbersIn(text, MAX_TOKENS_ONE)) {
      if (key === "") { this.numbersLost = true; continue; }
      this.nums.delete(key);
      this.nums.set(key, shown);
    }
    while (this.nums.size > MAX_NUMBERS) { this.nums.delete(this.nums.keys().next().value as string); this.numbersLost = true; }
    if (text.length > MAX_TEXT_ONE) { this.textLost = true; return; }
    this.texts.push(normalise(text));
    this.textChars += text.length;
    while (this.textChars > MAX_TEXT_CHARS && this.texts.length > 1) { this.textChars -= this.texts.shift()!.length; this.textLost = true; }
  }

  numbersLost = false;
  textLost = false;
  wordsLost = false;
  factsLost = false;
  imageSeen = false;

  private noteWords(text: string): void {
    if (this.wordsLost) return;
    for (const w of wordsOf(text)) this.words.add(stem(w));
    if (this.words.size > MAX_WORDS) this.wordsLost = true;
  }

  private addFactSubtokens(token: string): void {
    const addSuffix = (part: string) => {
      const m = DIGIT_PREFIX_MODEL.exec(part);
      if (m && m[1]!.length >= 3) this.facts.add(factKey(m[1]!));
    };
    addSuffix(token);
    const parts = token.split(FACT_SUBTOKEN_SEP).filter(Boolean);
    if (parts.length <= 1) return;
    for (const part of parts) {
      if (!/\d/.test(part)) continue;
      this.facts.add(factKey(part));
      addSuffix(part);
    }
    this.facts.add(factKey(parts.join("")));
  }

  private noteFacts(text: string): void {
    if (this.factsLost) return;
    const tokens = factTokensOf(text);
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i]!, next = tokens[i + 1];
      if (/\d/.test(t)) {
        this.facts.add(factKey(t));
        this.addFactSubtokens(t);
      }
      if (next !== undefined && (/\d/.test(t) || /\d/.test(next))) this.facts.add(factKey(t + next));
    }
    if (this.facts.size > MAX_FACTS) this.factsLost = true;
  }

  hasFact(token: string): boolean {
    const key = factKey(token);
    if (this.facts.has(key)) return true;
    if (key.length < 5) return false;
    for (const f of this.facts) if (f.length > key.length && f.includes(key)) return true;
    return false;
  }

  noteImage(): void {
    this.imageSeen = true;
  }

  noteTyped(input: unknown): void {
    if (!input || typeof input !== "object") return;
    const { progress: _progress, ...entered } = input as Record<string, unknown>;
    try {
      this.note(JSON.stringify(input), false);
      const typed = JSON.stringify(entered);
      this.noteWords(typed);
      this.noteFacts(typed);
    } catch {  }
  }

  hasWord(word: string): boolean {
    return this.words.has(stem(word));
  }

  hasNumber(digits: string): boolean {
    for (const key of this.nums.keys()) if (key.includes(digits)) return true;
    return false;
  }

  hasText(value: string): boolean {
    const v = normalise(value);
    return this.texts.some((t) => t.includes(v));
  }

}

const cellText = (v: unknown): string | null => (typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : null);

function dataCells(row: Row): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const [column, value] of Object.entries(row)) {
    const text = cellText(value);
    if (!RESERVED.has(column) && text !== null && text.trim() !== "") out.push([column, text]);
  }
  return out;
}

const checkedNumbers = (text: string): string[] => (DATE_OR_TIME.test(text) ? [] : [...numbersIn(text).keys()]);

export function numbersRead(text: string, ev: ReadEvidence): boolean | null {
  const nums = checkedNumbers(text);
  if (nums.length === 0) return null;
  return ev.numbersLost || nums.every((n) => ev.hasNumber(n));
}

function cellRead(text: string, ev: ReadEvidence): boolean {
  return numbersRead(text, ev) ?? (text.trim().length < 3 || ev.textLost || ev.hasText(text));
}

const statesComputation = (row: Row): boolean => typeof row.lusor_status_note === "string" && /computed:/i.test(row.lusor_status_note);

interface UnreadCell { row: Row; column: string; value: string; items: string[]; soft: boolean }

const COMPOSE = /\b(?:suggest|suggestions?|write|compose|draft|come up with|make up|invent|brainstorm|propose|think of)\b|\bname (?:a|an|one|two|three|some|\d+)\b/i;
export const composesAnswer = (task: string): boolean => COMPOSE.test(task);

const TEXT_VALUE_COLUMN = /(?:^|[_\s-])(?:answers?|titles?|names?)$/i;

const PROSE_ITEM = /^(?:plus|but|not|also|which)\b/i;
const MAX_ITEM_WORDS = 12;

function unreadTextItems(column: string, text: string, ev: ReadEvidence): string[] {
  if (ev.wordsLost || !TEXT_VALUE_COLUMN.test(column)) return [];
  const value = text.replace(/\([^()]*\)|\[[^\]]*\]|\{[^}]*\}/g, " ");
  if (/[.!?]["'\u201d)]*\s+\S/.test(value) || (/[.!]["'\u201d]*\s*$/.test(value) && wordsOf(value).length > 6)) return [];
  const items = value.split(/[,;|\n]+/).map((raw) => raw.trim().replace(/^(?:and|or)\s+/i, ""));
  if (items.some((item) => PROSE_ITEM.test(item) || wordsOf(item).length > MAX_ITEM_WORDS)) return [];
  const out: string[] = [];
  for (const item of items) {
    if (item === "" || /\d/.test(item) || item.endsWith("?") || /^(?:no|none|not|nothing)\b/i.test(item)) continue;
    const content = wordsOf(item).filter((w) => w.length >= 3 && !NOT_CONTENT.has(w.toLowerCase()));
    const missing = content.filter((w) => !ev.hasWord(w)).length;
    if (missing > (wordsOf(item).length > 6 ? 1 : 0)) out.push(item);
  }
  return out;
}

export function unreadCells(rows: readonly Row[], ev: ReadEvidence, opts: { composed?: boolean } = {}): UnreadCell[] {
  const out: UnreadCell[] = [];
  for (const row of rows) {
    if (statesComputation(row)) continue;
    for (const [column, value] of dataCells(row)) {
      const numbers = ev.numbersLost ? [] : checkedNumbers(value).filter((n) => !ev.hasNumber(n));
      const text = unreadTextItems(column, value, ev);
      if (numbers.length > 0) out.push({ row, column, value, items: numbers, soft: false });
      else if (text.length > 0) out.push({ row, column, value, items: text, soft: ev.imageSeen || opts.composed === true });
    }
  }
  return out;
}

export function mentionsUnread(text: unknown, unread: readonly UnreadCell[]): boolean {
  if (typeof text !== "string" || text === "") return false;
  const t = normalise(text);
  let textNumbers: Set<string> | undefined;
  return unread.some((u) => u.items.some((item) => {
    if (/^\d+$/.test(item)) return (textNumbers ??= new Set(numbersIn(text).keys())).has(item);
    const i = normalise(item);
    if (i.length < 3 || /\d/.test(i)) return false;
    const escaped = i.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "u").test(t);
  }));
}

export function withoutUnreadCells(rows: readonly Row[], unread: readonly UnreadCell[]): Row[] {
  return rows.map((row) => {
    const columns = new Set(unread.filter((u) => u.row === row).map((u) => u.column));
    for (const [column, value] of Object.entries(row)) {
      if (column !== "lusor_status" && column !== "lusor_status_note" && mentionsUnread(value, unread)) columns.add(column);
    }
    if (columns.size === 0) return row;
    const next: Row = { ...row, lusor_status: "partial" };
    for (const c of columns) delete next[c];
    const note = `${[...columns].join(", ")} not given: the value was not found in anything the agent read`;
    next.lusor_status_note = typeof row.lusor_status_note === "string" && row.lusor_status_note ? `${row.lusor_status_note}; ${note}` : note;
    return next;
  });
}

export function unreadBounce(unread: readonly UnreadCell[]): string {
  const lines = unread.filter((_, i) => i < 4).map((u) => `- ${rowLabel(u.row)} · ${u.column}: the value "${u.value}" appears in nothing this session read.`);
  return `done() rejected: a value in your rows was not read from the device.\n${lines.join("\n")}\n` +
    "These values appear in no screen or tool result of this session, so they are not from the device. Do not recall or " +
    "guess them: read that field again on the screen and copy it exactly, then re-call done() NOW. If a value was computed, " +
    "put \"computed:\" and how in that row's lusor_status_note.";
}

const rowLabel = (row: Row): string => (typeof row.row === "string" && row.row ? `row "${row.row}"` : "a row");

const REMARK_COLUMN = /^(notes?|summary|remarks?|comments?|message)$/i;

function sameValue(a: string, b: string): boolean {
  const na = checkedNumbers(a), nb = checkedNumbers(b);
  return na.length > 0 || nb.length > 0 ? na.length === nb.length && na.every((n, i) => n === nb[i]) : normalise(a) === normalise(b);
}

export function withoutJunkLedgerRows<T extends { id: string; row: Row }>(ledger: readonly T[], modelRows: readonly Row[], ev: ReadEvidence): T[] {
  const named = new Set(modelRows.map((r) => (typeof r.row === "string" ? r.row : null)).filter((x): x is string => x !== null));
  const columnsOf = (row: Row) => new Set(dataCells(row).map(([c]) => c));
  return ledger.filter((l) => {
    if (named.has(l.id) || (l.row.lusor_status !== undefined && l.row.lusor_status !== "succeeded")) return true;
    const cells = dataCells(l.row);
    if (cells.length === 0) return true;
    const readCells = cells.filter(([, v]) => !ev.numbersLost && !ev.textLost && cellRead(v, ev));
    if (readCells.length > 0 && modelRows.some((m) => readCells.every(([c, v]) => { const mv = cellText(m[c]); return mv !== null && sameValue(v, mv); }))) return false;
    const others = [...ledger.filter((o) => o !== l).map((o) => o.row), ...modelRows];
    const mine = columnsOf(l.row);
    const remark = [...mine].every((c) => REMARK_COLUMN.test(c));
    if (remark && !cells.some(([, v]) => digitsOf(v).length >= MIN_DIGITS) && !others.some((o) => [...columnsOf(o)].some((c) => mine.has(c))) &&
      others.some((o) => [...columnsOf(o)].some((c) => !REMARK_COLUMN.test(c)))) return false;
    return true;
  });
}

/**
 * the evidence of a session that already ran: the tool results, the user's turns and what the agent typed, from the
 * journal entries pi resumed. A new extension is built per run, so a follow-up turn or a resume after a
 * human-in-the-loop park starts with none of it. Same bounds as `note`.
 */
export function seedEvidence(ev: ReadEvidence, entries: ReadonlyArray<unknown>): void {
  for (const entry of entries) {
    const e = entry as { type?: string; message?: { role?: string; toolName?: string; content?: unknown } };
    const c = entry as { type?: string; customType?: string; content?: unknown };
    if (c?.type === "custom_message" && c.customType === "lusor-initial-screen" && typeof c.content === "string") { ev.note(c.content); continue; }
    if (e?.type !== "message" || !e.message) continue;
    const { role, toolName, content } = e.message;
    if (role === "toolResult" && (toolName === "done" || toolName === "read")) continue;
    if (typeof content === "string") { if (role === "user") ev.note(content); continue; }
    if (!Array.isArray(content)) continue;
    for (const part of content as Array<{ type?: string; text?: unknown; name?: unknown; arguments?: unknown }>) {
      if (part?.type === "text" && typeof part.text === "string" && (role === "toolResult" || role === "user")) ev.note(part.text);
      else if (part?.type === "image" && (role === "toolResult" || role === "user")) ev.noteImage();
      else if (part?.type === "toolCall" && (part.name === "type" || part.name === "type_text" || part.name === "set_value" || part.name === "chain")) {
        ev.noteTyped(part.arguments);
      }
    }
  }
}

interface UnsupportedValue { where: string; value: string; row?: Row }

function noteUnsupported(where: string, text: unknown, ev: ReadEvidence, add: (where: string, value: string) => void): void {
  if (typeof text !== "string" || text === "") return;
  const value = text.replace(/[\u2018\u2019]/g, "'");
  if (!ev.factsLost) for (const t of factTokens(value)) if (!ev.hasFact(t)) add(where, t);
  if (!ev.wordsLost) {
    for (const m of value.matchAll(POSSESSIVE)) {
      const name = m[1]!.toLowerCase();
      if (!NOT_CONTENT.has(name) && !CONTRACTION.has(name) && !ev.hasWord(m[1]!)) add(where, m[2] ? `${m[1]}'s ${m[2]}` : `${m[1]}'s`);
    }
  }
}

export function unsupportedValues(summary: unknown, evidence: unknown, rows: readonly Row[], ev: ReadEvidence): UnsupportedValue[] {
  const fields: Array<[string, unknown, Row?]> = [["summary", summary]];
  const e = evidence as { objective_evidence?: unknown; key_signals?: unknown } | undefined;
  fields.push(["evidence", e?.objective_evidence]);
  if (Array.isArray(e?.key_signals)) for (const k of e.key_signals) fields.push(["evidence", k]);
  for (const row of rows) {
    if (statesComputation(row)) continue;
    for (const [column, value] of dataCells(row)) fields.push([`${rowLabel(row)} · ${column}`, value, row]);
  }
  const out: UnsupportedValue[] = [];
  const seen = new Set<string>();
  const add = (where: string, value: string, row?: Row) => {
    const key = `${where}\u0000${value.toLowerCase()}`;
    if (!seen.has(key)) { seen.add(key); out.push({ where, value, ...(row ? { row } : {}) }); }
  };
  for (const [where, value, row] of fields) noteUnsupported(where, value, ev, (w, v) => add(w, v, row));
  return out;
}

const MAX_ANSWER_DEPTH = 8;
const MAX_ANSWER_LEAVES = 2000;
const MAX_ANSWER_NODES = 10_000;

const DEPTH_LIMIT = "<answer exceeded verification depth limit>";
const SIZE_LIMIT = "<answer exceeded verification size limit>";

interface AnswerWalk { leaves: Array<[string, string]>; nodes: number; overLimit?: [string, string] }

function hasOwnEnumerable(value: object): boolean {
  for (const key in value) if (Object.hasOwn(value, key)) return true;
  return false;
}

function answerLeaves(value: unknown, path: string, walk: AnswerWalk, depth = 0): void {
  if (walk.overLimit) return;
  if (++walk.nodes > MAX_ANSWER_NODES) { walk.overLimit = [path, SIZE_LIMIT]; return; }
  const text = cellText(value);
  if (text !== null) {
    if (text.trim() === "") return;
    if (depth > MAX_ANSWER_DEPTH) walk.overLimit = [path, DEPTH_LIMIT];
    else if (walk.leaves.length >= MAX_ANSWER_LEAVES) walk.overLimit = [path, SIZE_LIMIT];
    else walk.leaves.push([path, text]);
    return;
  }
  if (!value || typeof value !== "object") return;
  if (depth > MAX_ANSWER_DEPTH) {
    if (hasOwnEnumerable(value)) walk.overLimit = [path, DEPTH_LIMIT];
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length && !walk.overLimit; i++) answerLeaves(value[i], `${path}[${i}]`, walk, depth + 1);
    return;
  }
  for (const key in value) {
    if (!Object.hasOwn(value, key)) continue;
    if (walk.overLimit) return;
    answerLeaves((value as Record<string, unknown>)[key], path ? `${path}.${key}` : key, walk, depth + 1);
  }
}

export function unsupportedAnswerValues(answer: unknown, ev: ReadEvidence): UnsupportedValue[] {
  const walk: AnswerWalk = { leaves: [], nodes: 0 };
  answerLeaves(answer, "answer", walk);
  const out: UnsupportedValue[] = [];
  const seen = new Set<string>();
  const add = (where: string, value: string) => {
    const key = `${where}\u0000${value.toLowerCase()}`;
    if (!seen.has(key)) { seen.add(key); out.push({ where, value }); }
  };
  for (const [where, value] of walk.leaves) noteUnsupported(where, value, ev, add);
  if (walk.overLimit && !(ev.factsLost && ev.wordsLost)) add(...walk.overLimit);
  return out;
}

export function unsupportedTextValues(where: string, text: unknown, ev: ReadEvidence): UnsupportedValue[] {
  const out: UnsupportedValue[] = [];
  noteUnsupported(where, text, ev, (w, value) => out.push({ where: w, value }));
  return out;
}

const SUBSCHEMA = ["additionalProperties", "items", "additionalItems", "contains", "propertyNames", "not", "if", "then", "else",
  "unevaluatedItems", "unevaluatedProperties", "contentSchema"];
const SUBSCHEMA_MAP = ["properties", "patternProperties", "$defs", "definitions", "dependentSchemas", "dependencies"];
const SUBSCHEMA_LIST = ["allOf", "anyOf", "oneOf", "prefixItems", "items"];

export function schemaEnumValues(schema: unknown, out: string[] = [], depth = 0, seen = new WeakSet<object>()): string[] {
  if (depth > MAX_ANSWER_DEPTH || !schema || typeof schema !== "object" || Array.isArray(schema) || seen.has(schema) || out.length >= MAX_ANSWER_LEAVES) return out;
  seen.add(schema);
  const node = schema as Record<string, unknown>;
  if (Array.isArray(node.enum)) for (const v of node.enum) if (typeof v === "string" || typeof v === "number") out.push(String(v));
  if (typeof node.const === "string" || typeof node.const === "number") out.push(String(node.const));
  const sub = (v: unknown) => schemaEnumValues(v, out, depth + 1, seen);
  for (const k of SUBSCHEMA) sub(node[k]);
  for (const k of SUBSCHEMA_LIST) { const list = node[k]; if (Array.isArray(list)) for (const v of list) sub(v); }
  for (const k of SUBSCHEMA_MAP) {
    const map = node[k];
    if (map && typeof map === "object" && !Array.isArray(map)) for (const v of Object.values(map)) sub(v);
  }
  return out;
}

export function unsupportedBounce(values: readonly UnsupportedValue[]): string {
  const lines = values.filter((_, i) => i < 6).map((v) => `- ${v.where}: "${v.value}"`);
  return `done() rejected: your report states values that appear in nothing this session read from the device.\n${lines.join("\n")}\n` +
    "Do not recall or guess a value: take it from the screen (read the field again and copy it exactly), or leave it out of " +
    "the report. If a row value was computed, put \"computed:\" and how in that row's lusor_status_note. Then re-call done() NOW.";
}

export function markUnverified<S>(summary: S, rows: readonly Row[], values: readonly UnsupportedValue[]): { summary: S | string; rows: Row[] } {
  const unique = [...new Set(values.map((v) => v.value))];
  const quoted = unique.map((v) => `"${v}"`).join(", ");
  const note = `Couldn't confirm on screen: ${quoted}.`;
  const nextSummary = typeof summary === "string" && summary.trim() !== "" ? `${summary.trim()} (${note})` : note;
  const nextRows = rows.map((row) => {
    const own = [...new Set(values.filter((v) => v.row === row).map((v) => v.value))];
    if (own.length === 0) return row;
    const rowNote = `couldn't confirm ${own.map((v) => `"${v}"`).join(", ")} on screen`;
    const prior = typeof row.lusor_status_note === "string" && row.lusor_status_note ? `${row.lusor_status_note}; ` : "";
    return { ...row, lusor_status_note: `${prior}${rowNote}` };
  });
  return { summary: nextSummary, rows: nextRows };
}

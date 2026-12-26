/* Same-origin data layer for the panel API served by internal/panels. Every
 * shape here mirrors the Go contract in internal/panels/types.go: the stable
 * panel/v1 envelope plus one payload type per versioned kind. Components never
 * build URLs or touch fetch results directly — they call loadPanel and render
 * whatever envelope comes back, so a data fault degrades one panel and can
 * never break the page. */

import { formatDateRange } from './periods.ts';

export type PanelStatus = 'ok' | 'stale' | 'unavailable';

/* The envelope schema is stable forever by design (see internal/panels);
 * evolution happens inside kind-versioned payloads, never out here. */
export const panelEnvelopeSchema = 'panel/v1';

/* Versioned panel kinds. A breaking payload change mints a new kind version;
 * it never mutates an existing one. */
export const panelKinds = {
  tokenUsage: 'token-usage/v2',
  vcsActivity: 'vcs-activity/v1',
  bossLog: 'boss-log/v1',
  codingProjects: 'coding-projects/v2'
} as const;

export interface PanelEnvelope<Data = unknown> {
  schema: string;
  id: string;
  kind: string;
  title: string;
  generatedAt?: string;
  status: PanelStatus;
  /* null whenever the panel is unavailable — identity intact, data absent. */
  data: Data | null;
}

/* token-usage/v2 — token consumption windows grouped per labeled source.
 * Source labels are data supplied by the origin, never frontend constants.
 *
 * v2 is a strict superset of v1: it adds a per-day MODEL partition of each
 * source's series and an optional window on either breakdown. It is a new
 * KIND rather than another optional section because the models section binds
 * CROSS-FIELD rules — a window contained in the series, and an exact per-day
 * partition of its totals — that a consumer cannot skip and still be telling
 * the truth about what it renders. The breaking change is what a compliant
 * consumer must CHECK, not the shape. */
export interface TokenUsageWindow {
  period: string;
  inputTokens: number;
  outputTokens: number;
  utilizationPct?: number;
  resetsAt?: string;
}

/* Stat tiles, the activity series, and insights were added to token-usage/v1
 * after it shipped. Every one of them is optional, so a payload written before
 * they existed still renders — an additive extension inside the same kind
 * version, exactly as the envelope contract requires. `recorded` marks a
 * figure the sealed push recorded rather than a live fetch: provenance the
 * envelope's readers can see, which the page no longer prints (issue 299). */
export type TokenStatUnit = 'tokens' | 'days' | 'seconds' | 'count';

export interface TokenUsageStat {
  key: string;
  label: string;
  value: number | null;
  unit: TokenStatUnit;
  recorded?: boolean;
}

export interface TokenUsageSeries {
  startDate: string;
  totals: number[];
  /* True when the series came from the sealed one-way push rather than a
   * live fetch. It is the series' own provenance, and it is what the insight
   * rows derived from the series inherit, so a derived figure carries the
   * same flag a tile does. */
  recorded?: boolean;
  /* Optional per-day breakdown of the same series by accounting category
   * (input, output, cache reads, ...). The origin guarantees the categories
   * PARTITION the totals — per day they sum exactly to the total — and
   * serves them in one canonical order; the panel admission re-checks the
   * structure and the machine-shaped keys. */
  categories?: TokenUsageCategory[];
  /* Optional per-day breakdown of the same series by MODEL, under exactly
   * the same partition guarantee and re-checked exactly as strictly. It is
   * the section that made this kind v2. Unlike the categories it is normally
   * WINDOWED: one integer per day per model across the full history would
   * outweigh the whole payload ceiling, so the origin serves a declared
   * trailing window and every row says which one. */
  models?: TokenUsageCategory[];
}

export interface TokenUsageCategory {
  /* Stable machine-shaped identifier (lowercase letters, digits, hyphens). */
  key: string;
  /* The calendar date this row's first value falls on, when the breakdown
   * covers only a TRAILING WINDOW of the owning series; absent when it is
   * aligned with the series, which is what every breakdown produced before
   * windows existed says by omission. Repeated per row so a row is
   * self-describing to a consumer that admits rows one at a time. */
  startDate?: string;
  /* Per-day counts, indexed from startDate when one is declared and from the
   * owning series' startDate when it is not. */
  totals: number[];
}

export interface TokenUsageInsight {
  label: string;
  pct: number | null;
  recorded?: boolean;
}

/* One model's LIFETIME accounting, by class — the figures a source's own
 * tool reports rather than anything a daily series can define. It is what
 * lets a models card print a share of a lifetime and the classes behind it,
 * where the windowed series can only report the window it covers. Optional
 * on the wire: a source that reports no such accounting simply has none, and
 * its card reads its window totals instead. */
export interface TokenUsageModelStat {
  key: string;
  totals: TokenUsageClassTotals;
}

/* The accounting classes a model's lifetime split may name: the FIVE the
 * origin serves a daily partition by (categoryServeOrder in
 * internal/panels/types.go), the fifth being the reasoning class the second
 * tool reports. On the wire a class the member never spent is ABSENT rather
 * than zero (the origin's contract; the producer drops a nought class), so
 * the boundary reads absence as the zero it is and this type carries all
 * five, every one a true figure. The shape is pinned across the producer,
 * the exporter, the origin and the page by one fixture,
 * internal/panels/testdata/model-stats-shapes.json, and the vocabulary by
 * the capture suite's parity pin over the three sources. */
export type TokenUsageClassKey = 'input' | 'output' | 'cache-read' | 'cache-write' | 'reasoning';
export type TokenUsageClassTotals = Record<TokenUsageClassKey, number>;

export interface TokenUsageSource {
  label: string;
  account?: string;
  windows: TokenUsageWindow[];
  stats?: TokenUsageStat[];
  series?: TokenUsageSeries;
  insights?: TokenUsageInsight[];
  modelStats?: TokenUsageModelStat[];
}

/* vcs-activity/v1 — contribution weeks, totals, streak, recent commits. */
export interface VCSCommit {
  repo: string;
  /* The commit's full lowercase-hex identity, carried through so a subject
   * line that resolves no pull-request reference still has a real
   * destination to link to (issue 157). The embedded snapshot predates this
   * field and may still serve an empty string for old rows; that is
   * truthful absence, not a decode fault. */
  sha: string;
  message: string;
  at: string;
}

/* A recently merged pull request and a recently published release (issue
 * #401), from the same history document as the commits. `sha` is the full
 * identity of the commit the merge produced or the tag names; a release's
 * `title` is that commit's subject line. */
export interface VCSMerge {
  repo: string;
  number: number;
  title: string;
  at: string;
  sha: string;
}

export interface VCSRelease {
  repo: string;
  tag: string;
  title: string;
  at: string;
  sha: string;
}

/* Which producer answered for the calendar. The two count different things
 * while both being live and both being true: 'public' is what an anonymous
 * reader may see, 'complete' is the account holder's own record with private
 * repositories included. Absent means the payload declared none, which is what
 * the embedded snapshot and every payload written before this field existed
 * say by omission. */
export type VCSCoverage = 'public' | 'complete';

/* One day of PRIVATE contribution, counted and never named (issue #315). It
 * is how the owner's ruling — private work is marked the way its host marks
 * it — is served without serving a private repository: an aggregate is the
 * whole row, and no name, URL, identity or subject of a private repository
 * ever reaches it. */
export interface VCSPrivateDay {
  date: string;
  contributions: number;
  repositories: number;
}

export interface VCSActivityData {
  totalContributions: number;
  weeks: number[][];
  streak: number;
  /* The commits pushed each day, in the same week columns as `weeks`, and
   * their total — the "Commits Pushed" figure (owner direction, 2026-10-16).
   * Optional: additive inside the kind, so a payload from a replica that
   * predates them still renders, and the figure reads as the page's dash. */
  commitWeeks?: number[][];
  totalCommits?: number;
  /* The private days, newest first. Optional: additive inside the kind, so a
   * payload from a replica that predates it still renders — this chart runs a
   * RollingUpdate, and a browser holding the new frontend can reach an old
   * replica mid-rollout. */
  privateActivity?: VCSPrivateDay[];
  /* See VCSCoverage. Optional: additive inside the same kind version, so a
   * payload from a replica that predates it still renders — this chart runs a
   * RollingUpdate, and a browser holding the new frontend can reach an old
   * replica mid-rollout. */
  coverage?: VCSCoverage;
  /* The calendar date (YYYY-MM-DD) of the last day the window covers. The
   * final week is padded to seven days like every other, so without this the
   * padding is indistinguishable from real quiet days. Optional: added after
   * the kind shipped, so a payload without it still renders. */
  endDate?: string;
  recentCommits: VCSCommit[];
  /* The merge and release feeds, newest first: the newest thirty among each
   * active repository's thirty most recently updated merged pull requests,
   * and among its thirty most recently created releases less the drafts and
   * pre-releases, a bounded selection the origin never paginates. Optional:
   * additive inside the kind, so a payload from a replica that predates them
   * still renders, and their feeds say they hold nothing. */
  recentMerges?: VCSMerge[];
  recentReleases?: VCSRelease[];
}

/* boss-log/v1 — one game account's skill table and boss tallies. Every figure
 * is nullable because the hiscores legitimately report none below their
 * listing threshold; null is data and renders as "--", never as a zero. */
export interface BossLogEntry {
  name: string;
  kc: number | null;
  rank: number | null;
  score?: number | null;
}

/* One skill row. Optional on the payload because skills were added to
 * boss-log/v1 after it shipped — an additive extension inside the same kind
 * version, exactly like the token panel's tiles, so a payload written before
 * they existed still renders. */
export interface BossLogSkill {
  name: string;
  level: number | null;
  rank: number | null;
  xp?: number | null;
}

export interface BossLogData {
  account: string;
  skills?: BossLogSkill[];
  bosses: BossLogEntry[];
}

/* coding-projects/v2 — the owner's repositories as their host describes them
 * RIGHT NOW. Every figure is nullable and every row carries its own
 * provenance, so a row whose live read failed serves the shipped values and
 * says so rather than borrowing the freshness of the rows beside it. */
export interface CodingProjectRow {
  name: string;
  /* The repository's own description. Empty is a real state — a repository
   * with no description has none — never a placeholder. */
  description: string;
  /* Null means the host reported no tally, rendered as a dash. */
  stars: number | null;
  /* The last push, as an ISO instant; absent when unreported. The page turns
   * it into a sentence against the reader's own clock, and ORDERS the feed by
   * it (issue 252). */
  pushedAt?: string;
  /* How many pull requests the repository has merged or closed, all time
   * (issue #317). ABSENT rather than null when unknown, because the producer
   * omits the key — which is exactly what makes it additive: a payload written
   * before it existed decodes here unchanged and renders unchanged. Absent
   * draws a dash, which says "not known"; a reported zero is a figure and
   * draws as one. */
  closedPulls?: number;
  /* The latest release tag exactly as the host names it, absent for a
   * repository that has never released. Both render as the dash: "no release"
   * and "not read" are both "no version to show", and neither is a number this
   * page may invent. */
  release?: string;
  /* When that release was published, and the full identity of the commit its
   * tag names (issue #399): the stream marks THAT commit with the version.
   * Absent when the host reported none, or when the origin could not vouch
   * for one; either way no commit is marked. */
  releasedAt?: string;
  releaseSha?: string;
  /* True when the owner has PINNED this repository on the host (owner
   * directive, 2026-09-11). It is curation expressed where the owner already
   * expresses it, carried as a flag rather than acted on by the origin:
   * which rows the page LISTS is the page's decision. Absent means not
   * pinned. */
  pinned?: boolean;
  /* True when this row came from the shipped snapshot rather than a live
   * read, exactly as `recorded` marks a token-usage tile. */
  recorded?: boolean;
}

export interface CodingProjectsData {
  repos: CodingProjectRow[];
}

/* The panel API's base path, and the ONE place it is written down: panelUrl
 * builds every per-panel URL from it, kept behind a helper exactly like
 * mediaUrl in media.ts so components never assemble API paths by hand.
 *
 * The origin also SERVES this path as a registry listing, but no client reads
 * it — every panel is mounted by hardcoded id from its binding module under
 * lib/blocks/. The reading half was removed rather than left as an unused
 * import surface, so adding a discovery caller back means writing a parser
 * again. */
export const panelsIndexUrl = '/api/panels';

/* Panel ids are lowercase hyphenated registry identifiers; anything else can
 * only produce the origin's opaque 404, so it is rejected before a request
 * exists. */
const safePanelId = /^[a-z0-9][a-z0-9-]*$/;

export function panelUrl(id: string): string {
  if (!safePanelId.test(id)) {
    throw new Error('panel id must be a lowercase hyphenated identifier');
  }
  return `${panelsIndexUrl}/${id}`;
}

const panelStatuses: ReadonlySet<string> = new Set(['ok', 'stale', 'unavailable']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/* parsePanelEnvelope admits only documents carrying the exact envelope
 * contract: schema pin, string identity fields, a known status, and a data
 * key that may be null but must exist. Anything else throws, and loadPanel
 * turns that throw into an unavailable envelope. */
export function parsePanelEnvelope(document: unknown): PanelEnvelope {
  if (!isRecord(document)) {
    throw new Error('panel envelope must be a JSON object');
  }
  const { schema, id, kind, title, status, generatedAt } = document;
  if (schema !== panelEnvelopeSchema) {
    throw new Error(`panel envelope schema must be ${panelEnvelopeSchema}`);
  }
  if (typeof id !== 'string' || id.length === 0) {
    throw new Error('panel envelope id must be a non-empty string');
  }
  if (typeof kind !== 'string' || kind.length === 0) {
    throw new Error('panel envelope kind must be a non-empty string');
  }
  if (typeof title !== 'string') {
    throw new Error('panel envelope title must be a string');
  }
  if (typeof status !== 'string' || !panelStatuses.has(status)) {
    throw new Error('panel envelope status must be ok, stale, or unavailable');
  }
  if (generatedAt !== undefined && typeof generatedAt !== 'string') {
    throw new Error('panel envelope generatedAt must be a string when present');
  }
  if (!('data' in document)) {
    throw new Error('panel envelope must carry a data key, null included');
  }
  const envelope: PanelEnvelope = {
    schema,
    id,
    kind,
    title,
    status: status as PanelStatus,
    data: document.data ?? null
  };
  if (typeof generatedAt === 'string') {
    envelope.generatedAt = generatedAt;
  }
  return envelope;
}

/* unavailablePanel is the fail-soft envelope a component receives when the
 * request itself failed: same shape, honest status, null data. */
export function unavailablePanel(id: string, title = ''): PanelEnvelope<never> {
  return {
    schema: panelEnvelopeSchema,
    id,
    kind: '',
    title,
    status: 'unavailable',
    data: null
  };
}

/* How long one read may take before it is ended (issue 427). Generous, because
 * a limit that cuts a slow link short leaves its panels empty for good. At
 * 400 kbps the largest payload takes 3 s alone, but a first load shares the
 * link with the whole page: about 2.9 MB with four payloads at the origin's
 * cap, 57 s if a panel came last. And just under three refresh intervals, so
 * the slot is free when the third tick after a stalled read comes. */
export const panelReadTimeoutMs = 85_000;

export type PanelFetcher = (url: string, signal: AbortSignal) => Promise<Response>;

/* EVERY PANEL READ REVALIDATES, stated on this side rather than assumed from
 * the other. The origin already sends `Cache-Control: no-cache` on every panel
 * envelope (internal/panels/handler.go, pinned by its own Go test) — but that
 * is a fact about the SERVER, and a refresh gesture depending on it is one
 * upstream stale-while-revalidate policy or freshness-rewriting edge away from
 * resolving out of a memory cache with no request leaving the page.
 *
 * `no-cache` and NOT `no-store`: `no-store` also refuses to send the
 * validators, so every read would download the whole envelope — up to 104,508
 * bytes for the token-usage panel — instead of the empty 304 the panel API's
 * digest ETags exist to produce. */
const defaultFetcher: PanelFetcher = (url, signal) => globalThis.fetch(url, { cache: 'no-cache', signal });

/* loadPanel performs exactly one same-origin request — no retries, no
 * backoff; the origin already serves prepared bytes and a failure simply
 * renders as unavailable until the next natural page load. It also logs why
 * (owner directive, issue 179): the page carries no manual refresh control
 * any more, so a failure has to say so somewhere instead of silently
 * degrading and waiting for a visitor to notice and press a button that no
 * longer exists. The non-ok branch throws into the same catch precisely so
 * there is one call site for that, not two.
 *
 * AND EVERY READ ENDS (issue 427). The signal aborts the request and its body
 * alike, so a connection that went quiet becomes an ordinary failure, logged
 * here and retried by nobody but the next tick. The timer is this file's own
 * because AbortSignal.timeout needs Safari 16. */
export async function loadPanel<Data = unknown>(
  id: string,
  fetcher: PanelFetcher = defaultFetcher
): Promise<PanelEnvelope<Data>> {
  const url = panelUrl(id);
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new DOMException(`no complete answer in ${panelReadTimeoutMs / 1000}s`, 'TimeoutError')),
    panelReadTimeoutMs
  );
  try {
    const response = await fetcher(url, controller.signal);
    if (!response.ok) {
      throw new Error(`panel "${id}" responded ${response.status}`);
    }
    return parsePanelEnvelope(await response.json()) as PanelEnvelope<Data>;
  } catch (error) {
    /* The signal's own reason when there is one: WebKit reports an ended read
       as "Fetch is aborted" and does not say it ran out of time. */
    console.error(`panel "${id}" failed to load`, controller.signal.reason ?? error);
    return unavailablePanel(id);
  } finally {
    clearTimeout(timer);
  }
}

/* panelRefreshIntervalMs is how often a mounted panel re-reads its envelope.
 * Thirty seconds is the owner's documented freshness floor. The origin now
 * wakes fetch-backed panels each minute and the sealed data root every thirty
 * seconds, so a long-open tab sees the first prepared answer after either
 * source advances. Hidden tabs still make no requests, and unchanged visible
 * reads are conditional 304s with no response body because the API serves
 * digest ETags. */
export const panelRefreshIntervalMs = 30_000;

/* panelsPendingAttribute is where the page says how many mounted panels have
 * not yet received their FIRST envelope (issue 210). It is an honest state,
 * not test scaffolding: between mount and arrival the document is genuinely
 * mid-answer, and anything measuring the page must tell "nothing is happening
 * yet" from "nothing is happening any more" — a paused height cannot, and the
 * rendering lane that snapshotted in that gap blamed a reading-mode swap for a
 * panel's own 1071px of growth.
 *
 * FIRST envelope only. Counting a later background refresh would make the
 * attribute mean "a request is open", a different and much weaker claim. */
export const panelsPendingAttribute = 'data-panels-pending';

let panelsPending = 0;

/* Reflected onto the document root, or nowhere at all outside a browser —
 * this module is executed by the dependency-free runner, which has no
 * document and needs none. Stamped once at module scope so the attribute
 * EXISTS from the moment the bundle runs: an absent attribute and a zero one
 * mean opposite things, and a reader that cannot tell them apart would treat
 * a page whose panels have not started as a page whose panels have finished. */
function reflectPanelsPending(): void {
  if (typeof document === 'undefined') {
    return;
  }
  document.documentElement.setAttribute(panelsPendingAttribute, String(panelsPending));
}

reflectPanelsPending();

/* PanelWatchHost is the seam between the polling loop and the browser: the
 * transport, the timer, and the page's visibility state. Production binds it
 * to the globals; tests inject fakes and drive the loop by hand, so nothing
 * in this file's behavior depends on a real timer or a real document. */
export interface PanelWatchHost {
  fetcher: PanelFetcher;
  schedule(callback: () => void, ms: number): unknown;
  cancel(handle: unknown): void;
  hidden(): boolean;
  onVisible(callback: () => void): () => void;
}

/* The default host degrades cleanly outside a browser: with no document there
 * is no visibility to honor, so the page counts as visible and the
 * subscription is a no-op. */
export const defaultWatchHost: PanelWatchHost = {
  fetcher: defaultFetcher,
  schedule: (callback, ms) => globalThis.setInterval(callback, ms),
  cancel: (handle) => globalThis.clearInterval(handle as ReturnType<typeof setInterval>),
  hidden: () => (typeof document === 'undefined' ? false : document.hidden),
  onVisible: (callback) => {
    if (typeof document === 'undefined') {
      return () => {};
    }
    const listener = () => {
      if (!document.hidden) {
        callback();
      }
    };
    document.addEventListener('visibilitychange', listener);
    return () => document.removeEventListener('visibilitychange', listener);
  }
};

export interface PanelWatchOptions {
  intervalMs?: number;
  host?: Partial<PanelWatchHost>;
}

/* PanelWatcher is what watchPanel hands back. Calling it stops the loop for
 * good; refresh() forces one immediate read past both the cadence and the
 * hidden-page check, and resolves only once that read has settled, so a caller
 * can stay busy for exactly as long as the request is. It is a callable
 * carrying a method rather than an object so no existing call site changes
 * shape. */
export interface PanelWatcher {
  (): void;
  refresh(): Promise<void>;
}

/* watchPanel keeps one panel current: an immediate first read, then one read
 * per interval, plus any forced read a caller asks for, then a stop that ends
 * the loop for good. Four rules make it cheap and safe to leave running:
 *
 *   - A hidden page is not polled. A background tab produces no requests at
 *     all, and becoming visible again triggers an immediate catch-up read
 *     rather than waiting out the remaining interval.
 *   - At most one request is in flight per panel. A slow origin can never
 *     stack requests behind itself.
 *   - A forced read that arrives while one is already in flight JOINS it
 *     instead of queueing a second: a visitor hammering refresh costs the
 *     origin exactly one request, and still sees the control settle when real
 *     data lands.
 *   - After stop() nothing is delivered, even from a read already in flight,
 *     so an unmounted component can never write to a dead state. */
/* ONE LOOP PER PANEL PER HOST (owner directive, 2026-09-03, issue 287). Two
 * blocks can read the same panel — the commits cycler and the token board both
 * read token-usage — and the origin should hear from this page once per tick
 * per panel, not once per block. So watchPanel hands the second reader the
 * loop the first one started: same fetcher, same tick, same last envelope
 * delivered on subscription, and the loop stops when its last reader does.
 * The share is keyed on the host object as well as the id, so a caller that
 * brings its own host — every test does — never hears another host's
 * fetcher, and each real loop's refresh() reaches that loop exactly once. */
type SharedLoop = {
  readonly subscribers: Set<(envelope: PanelEnvelope) => void>;
  last: PanelEnvelope | null;
  stop: PanelWatcher;
};
const sharedLoops = new WeakMap<object, Map<string, SharedLoop>>();

export function watchPanel<Data = unknown>(
  id: string,
  onEnvelope: (envelope: PanelEnvelope<Data>) => void,
  options: PanelWatchOptions = {}
): PanelWatcher {
  const hostKey: object = options.host ?? defaultWatchHost;
  const loops = sharedLoops.get(hostKey) ?? new Map<string, SharedLoop>();
  sharedLoops.set(hostKey, loops);
  const key = `${options.intervalMs ?? ''}|${id}`;
  let loop = loops.get(key);
  if (loop === undefined) {
    const subscribers = new Set<(envelope: PanelEnvelope) => void>();
    const started: SharedLoop = { subscribers, last: null, stop: undefined as unknown as PanelWatcher };
    started.stop = startWatch<unknown>(
      id,
      (envelope) => {
        started.last = envelope;
        for (const subscriber of [...subscribers]) {
          subscriber(envelope);
        }
      },
      options
    );
    loops.set(key, started);
    loop = started;
  }
  const subscriber = onEnvelope as (envelope: PanelEnvelope) => void;
  loop.subscribers.add(subscriber);
  if (loop.last !== null) {
    subscriber(loop.last);
  }
  const shared = loop;
  return Object.assign(
    () => {
      shared.subscribers.delete(subscriber);
      if (shared.subscribers.size === 0 && loops.get(key) === shared) {
        loops.delete(key);
        shared.stop();
      }
    },
    { refresh: () => shared.stop.refresh() }
  );
}

function startWatch<Data = unknown>(
  id: string,
  onEnvelope: (envelope: PanelEnvelope<Data>) => void,
  options: PanelWatchOptions = {}
): PanelWatcher {
  const host = { ...defaultWatchHost, ...options.host };
  let stopped = false;
  let inFlight = false;
  let pending: Promise<void> = Promise.resolve();
  /* The last envelope the origin served WITH data. A read that fails in
     transport after one that succeeded delivers this, marked stale, rather
     than blanking a rendered panel for a whole interval (issue 285): it is
     the origin's own rule for its upstreams — the last good payload keeps
     serving and says it is stale — applied at the page's boundary, and a
     phone on a flaky connection is exactly where a background read fails.
     loadPanel's fail-soft envelope is told apart by its EMPTY kind, which
     parsePanelEnvelope admits from no origin, so an envelope the origin
     genuinely served as unavailable is still delivered as the origin said,
     and forgets the last good one with it. */
  let lastGood: PanelEnvelope<Data> | null = null;
  /* That envelope's payload as text. A read whose payload says the same thing
     is delivered with the SAME data object (issue 427), so an adapter can tell
     "nothing changed" by comparing objects. The envelope around it is always a
     new one: its timestamp may have moved, and an adapter that writes ages has
     to run again. */
  let lastGoodText = '';
  /* This panel joins the pending count the moment it is watched and leaves it
     on its first delivery — or on stop(), because a panel torn down before it
     ever answered is no longer something the page is waiting for. `settled`
     makes both exits idempotent, so the count can never drift below zero or
     be decremented twice by a stop that races its own delivery. */
  let settled = false;
  const settle = (): void => {
    if (settled) {
      return;
    }
    settled = true;
    panelsPending -= 1;
    reflectPanelsPending();
  };
  panelsPending += 1;
  reflectPanelsPending();
  const read = (force: boolean): Promise<void> => {
    if (stopped) {
      return Promise.resolve();
    }
    if (inFlight) {
      return pending;
    }
    if (!force && host.hidden()) {
      return Promise.resolve();
    }
    inFlight = true;
    pending = loadPanel<Data>(id, host.fetcher)
      .catch(() => unavailablePanel(id) as PanelEnvelope<Data>)
      .then((envelope) => {
        inFlight = false;
        // Settled on ARRIVAL, whatever arrived: a refused fetch delivers an
        // unavailable envelope, the block renders it, and the page has
        // finished waiting for this panel exactly as much as if it had
        // succeeded. Counting only successes would leave a broken origin
        // looking like a page that never finished loading.
        settle();
        if (stopped) {
          return;
        }
        if (envelope.kind === '' && lastGood !== null) {
          onEnvelope({ ...lastGood, status: 'stale' });
          return;
        }
        if (envelope.kind !== '') {
          const text = JSON.stringify(envelope.data);
          if (lastGood !== null && text === lastGoodText) {
            envelope.data = lastGood.data;
          }
          lastGood = envelope.status === 'unavailable' ? null : envelope;
          lastGoodText = text;
        }
        onEnvelope(envelope);
      });
    return pending;
  };
  read(true);
  const handle = host.schedule(() => read(false), options.intervalMs ?? panelRefreshIntervalMs);
  const unsubscribe = host.onVisible(() => read(true));
  const watcher: PanelWatcher = Object.assign(
    () => {
      stopped = true;
      settle();
      host.cancel(handle);
      unsubscribe();
    },
    { refresh: () => read(true) }
  );
  return watcher;
}

/* No page-wide fan-out any more. refreshPanels() and the live registry that
 * backed it existed for one caller, the pull-to-refresh gesture (issue 219);
 * with that gesture gone (owner ruling, 2026-09-04, issue 294) a fan-out
 * nothing fans out to is the dead code issue 179 removed once already, so it
 * is removed again rather than kept warm. Each watcher's own refresh() —
 * the thirty-second poll and the visibility catch-up — is what refreshes a
 * panel, exactly as before. */

/* panelAge renders an ISO instant as a coarse human age. Its one live caller
 * is lib/activity.ts, which stamps each recent-commit row with how long ago
 * that commit landed.
 *
 * Coarse on purpose and NOT ticked: an age is recomputed when its row is
 * rebuilt, which every delivery from watchPanel does, each thirty seconds,
 * whether or not the payload changed — faster than a "3m ago" would need — so
 * there is no second timer and no rendered age can outlive its own panel's
 * data. An adapter that writes ages must therefore not skip a delivery. */
export function panelAge(generatedAt: string | undefined, now: Date = new Date()): string {
  if (!generatedAt) {
    return '';
  }
  const at = Date.parse(generatedAt);
  if (Number.isNaN(at)) {
    return '';
  }
  const seconds = Math.floor((now.getTime() - at) / 1000);
  if (seconds < 0) {
    return '';
  }
  if (seconds < 60) {
    return 'just now';
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes}m ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 48) {
    return `${hours}h ago`;
  }
  return `${Math.floor(hours / 24)}d ago`;
}

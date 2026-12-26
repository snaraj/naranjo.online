/* Executes the live-refresh loop. Every timer, every fetch, and the page's
 * visibility state are injected through the PanelWatchHost seam, so these are
 * real behavioral tests of watchPanel — no browser, no wall clock, no
 * sleeping, and no nondeterminism. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { bossTickerProps } from '../src/lib/bossLog.ts';
import { chronicleAdapter, chronicleProps } from '../src/lib/chronicle.ts';
import { projectsCommitsProps } from '../src/lib/commits.ts';
import {
  panelEnvelopeSchema,
  panelKinds,
  panelReadTimeoutMs,
  panelRefreshIntervalMs,
  watchPanel
} from '../src/lib/panels.ts';
import { knownSourceKeys } from '../src/lib/token-usage.ts';

/* flush drains the microtask queue so an awaited fetch settles before the
 * assertion reads its effect. */
const flush = () => new Promise((resolve) => setImmediate(resolve));

function envelopeBody(id, generatedAt) {
  return {
    schema: panelEnvelopeSchema,
    id,
    kind: 'token-usage/v1',
    title: 'Token usage',
    generatedAt,
    status: 'ok',
    data: { sources: [] }
  };
}

/* fakeHost records every interaction and hands the loop a controllable timer,
 * transport, and visibility state. */
function fakeHost() {
  const host = {
    requests: [],
    scheduled: [],
    canceled: [],
    unsubscribes: 0,
    isHidden: false,
    visibleListener: null,
    respond: (url) => ({
      ok: true,
      json: async () => envelopeBody(url.split('/').at(-1), '2026-08-12T00:00:00Z')
    }),
    fetcher: async (url) => {
      host.requests.push(url);
      return host.respond(url);
    },
    schedule(callback, ms) {
      host.scheduled.push({ callback, ms });
      return host.scheduled.length - 1;
    },
    cancel(handle) {
      host.canceled.push(handle);
    },
    hidden: () => host.isHidden,
    onVisible(callback) {
      host.visibleListener = callback;
      return () => {
        host.unsubscribes += 1;
      };
    }
  };
  return host;
}

test('watchPanel reads once immediately and once per interval tick', async () => {
  const host = fakeHost();
  const seen = [];
  const stop = watchPanel('token-usage', (envelope) => seen.push(envelope.status), { host });
  await flush();
  assert.deepEqual(host.requests, ['/api/panels/token-usage'], 'the first read must not wait an interval');
  assert.deepEqual(seen, ['ok']);

  assert.equal(host.scheduled.length, 1, 'exactly one repeating timer per watched panel');
  assert.equal(host.scheduled[0].ms, panelRefreshIntervalMs, 'the default cadence must be the exported constant');

  host.scheduled[0].callback();
  await flush();
  host.scheduled[0].callback();
  await flush();
  assert.equal(host.requests.length, 3, 'each tick must produce one read');
  assert.deepEqual(seen, ['ok', 'ok', 'ok']);
  stop();
});

test('watchPanel leaves a hidden page alone and catches up when it returns', async () => {
  const host = fakeHost();
  const stop = watchPanel('token-usage', () => {}, { host });
  await flush();
  assert.equal(host.requests.length, 1);

  host.isHidden = true;
  host.scheduled[0].callback();
  host.scheduled[0].callback();
  await flush();
  assert.equal(host.requests.length, 1, 'a hidden page must produce no requests at all');

  // The catch-up read is fired with the page STILL reporting hidden, so the
  // only thing that can carry it past the hidden check is the force flag.
  // Letting the host go visible first would make this assertion pass even if
  // the catch-up were an ordinary unforced read — it would be testing the
  // interval's own condition, not the catch-up at all.
  host.visibleListener();
  await flush();
  assert.equal(
    host.requests.length,
    2,
    'the catch-up read must be forced past the hidden check, not merely permitted by it'
  );

  // And once the page is genuinely visible again the ordinary cadence
  // resumes, so the hidden branch releases rather than latching.
  host.isHidden = false;
  host.scheduled[0].callback();
  await flush();
  assert.equal(host.requests.length, 3, 'a visible page must resume its ordinary cadence');
  stop();
});

test('watchPanel starts even on a page that is hidden at mount', async () => {
  const host = fakeHost();
  host.isHidden = true;
  const seen = [];
  const stop = watchPanel('token-usage', (envelope) => seen.push(envelope.status), { host });
  await flush();
  assert.equal(host.requests.length, 1, 'the first read is forced: a hidden tab must still have data when shown');
  assert.deepEqual(seen, ['ok']);
  stop();
});

test('watchPanel never stacks requests behind a slow origin', async () => {
  const host = fakeHost();
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  host.respond = () => pending.then(() => ({ ok: true, json: async () => envelopeBody('token-usage') }));
  const stop = watchPanel('token-usage', () => {}, { host });
  await flush();
  host.scheduled[0].callback();
  host.scheduled[0].callback();
  await flush();
  assert.equal(host.requests.length, 1, 'a read in flight must suppress the next tick');
  release();
  await flush();
  await flush();
  host.scheduled[0].callback();
  await flush();
  assert.equal(host.requests.length, 2, 'the loop must resume once the in-flight read settles');
  stop();
});

test('watchPanel stops for good: no delivery, no timer, no subscription', async () => {
  const host = fakeHost();
  const seen = [];
  const stop = watchPanel('token-usage', (envelope) => seen.push(envelope), { host });
  await flush();
  assert.equal(seen.length, 1);

  stop();
  assert.deepEqual(host.canceled, [0], 'the repeating timer must be cancelled');
  assert.equal(host.unsubscribes, 1, 'the visibility subscription must be released');

  host.scheduled[0].callback();
  host.visibleListener();
  await flush();
  assert.equal(host.requests.length, 1, 'a stopped watcher must issue no further reads');
  assert.equal(seen.length, 1, 'a stopped watcher must deliver nothing further');
});

test('watchPanel delivers nothing from a read that was in flight when it stopped', async () => {
  // The delivery-side guard, isolated. The scenario above stops the watcher
  // AFTER its read has settled, which a watcher missing the guard survives —
  // there is nothing left in flight to deliver. This one stops the watcher
  // WHILE a read is outstanding and only then lets it finish, which is the
  // real hazard: an unmounted component being written to by a request that
  // outlived it.
  const host = fakeHost();
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  host.respond = () => pending.then(() => ({ ok: true, json: async () => envelopeBody('token-usage') }));

  const seen = [];
  const stop = watchPanel('token-usage', (envelope) => seen.push(envelope), { host });
  await flush();
  assert.equal(host.requests.length, 1, 'the read must be in flight before the watcher stops');
  assert.equal(seen.length, 0, 'nothing can have been delivered yet');

  stop();
  release();
  // Twice: once for the transport promise, once for the parse that follows.
  await flush();
  await flush();

  assert.deepEqual(seen, [], 'a stopped watcher must deliver nothing, even from a read it started');
});

test('watchPanel delivers an unavailable envelope when the read itself fails', async () => {
  const host = fakeHost();
  host.fetcher = async () => {
    host.requests.push('boom');
    throw new Error('network down');
  };
  const seen = [];
  const stop = watchPanel('token-usage', (envelope) => seen.push(envelope), { host });
  await flush();
  assert.equal(seen.length, 1);
  assert.equal(seen[0].status, 'unavailable', 'a failed read renders honestly, never as stale success');

  // The in-flight guard must have been released, or the loop would be dead.
  host.scheduled[0].callback();
  await flush();
  assert.equal(host.requests.length, 2, 'a failed read must not wedge the loop');
  stop();
});

/* THE LAST GOOD ENVELOPE OUTLIVES A FAILED READ (issue 285). The origin's own
 * rule for its upstreams — a failed refresh keeps the last good payload
 * serving as stale — applied at the page's boundary: a background read that
 * fails in transport after one that succeeded must not blank a rendered panel
 * for a whole interval, which on a phone's flaky connection is exactly how a
 * card that was there a moment ago reads as never having rendered. */
test('watchPanel keeps the last good envelope, marked stale, across a read that fails in transport', async () => {
  const host = fakeHost();
  const seen = [];
  const stop = watchPanel('token-usage', (envelope) => seen.push(envelope), { host });
  await flush();
  assert.equal(seen[0].status, 'ok');

  host.respond = () => {
    throw new Error('network down');
  };
  host.scheduled[0].callback();
  await flush();
  assert.equal(seen.length, 2);
  assert.equal(seen[1].status, 'stale', 'a transport failure blanked a rendered panel');
  assert.deepEqual(seen[1].data, seen[0].data, 'the stale envelope is not the one the origin served');
  assert.equal(seen[1].generatedAt, seen[0].generatedAt, 'the stale envelope borrowed a freshness it never had');

  // The origin's own unavailable answer is delivered as the origin said it —
  // this is a rule about transport, never about disagreeing with the origin —
  // and it forgets the last good envelope with it.
  host.respond = () => ({
    ok: true,
    json: async () => ({ ...envelopeBody('token-usage', '2026-08-12T00:05:00Z'), status: 'unavailable', data: null })
  });
  host.scheduled[0].callback();
  await flush();
  assert.equal(seen[2].status, 'unavailable');
  host.respond = () => {
    throw new Error('network down');
  };
  host.scheduled[0].callback();
  await flush();
  assert.equal(seen[3].status, 'unavailable', 'a forgotten envelope came back as stale');

  // ...and a read that succeeds again is delivered fresh, and remembered again.
  host.respond = (url) => ({
    ok: true,
    json: async () => envelopeBody(url.split('/').at(-1), '2026-08-12T00:10:00Z')
  });
  host.scheduled[0].callback();
  await flush();
  assert.equal(seen[4].status, 'ok');
  assert.equal(seen[4].generatedAt, '2026-08-12T00:10:00Z');
  stop();
});

test('watchPanel refuses an unrenderable id without wedging the loop', async () => {
  const host = fakeHost();
  const seen = [];
  // panelUrl throws synchronously for a malformed id; the watcher must turn
  // that into the same honest unavailable envelope rather than an unhandled
  // rejection that leaves the panel blank forever.
  const stop = watchPanel('Token Usage', (envelope) => seen.push(envelope), { host });
  await flush();
  assert.equal(host.requests.length, 0, 'a malformed id must never reach the transport');
  assert.equal(seen.length, 1);
  assert.equal(seen[0].status, 'unavailable');
  stop();
});

// watchPanel's forced-read contract (issue #78). No control calls refresh()
// today — the per-card and page-header refresh buttons both left at issue 179
// — but the watcher itself rides the same forced path on a visibility
// catch-up, and refresh() stays exported so a future caller joins the
// single-flight request instead of opening a second one. Every property that
// contract rests on is executed here rather than asserted about in source.
test('refresh() forces a read a hidden page would otherwise skip', async () => {
  const host = fakeHost();
  const seen = [];
  const watcher = watchPanel('token-usage', (envelope) => seen.push(envelope.status), { host });
  await flush();
  assert.equal(host.requests.length, 1);

  // Hidden page: the cadence produces nothing, and the forced read still must.
  host.isHidden = true;
  host.scheduled[0].callback();
  await flush();
  assert.equal(host.requests.length, 1, 'the cadence must stay quiet on a hidden page');

  await watcher.refresh();
  assert.equal(host.requests.length, 2, 'refresh() must be forced past the hidden check');
  assert.deepEqual(seen, ['ok', 'ok'], 'and must deliver what it read');
  watcher();
});

test('refresh() resolves only once the read it rode has settled', async () => {
  const host = fakeHost();
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  host.respond = () => pending.then(() => ({ ok: true, json: async () => envelopeBody('token-usage') }));
  const watcher = watchPanel('token-usage', () => {}, { host });
  await flush();

  // The first read is still outstanding. Two more presses must JOIN it — one
  // request total — and none of the three promises may settle early, or the
  // control would stop spinning while the origin is still thinking.
  let settled = 0;
  const rides = [watcher.refresh(), watcher.refresh()].map((ride) => ride.then(() => (settled += 1)));
  await flush();
  assert.equal(host.requests.length, 1, 'a forced read must join the read in flight, never stack behind it');
  assert.equal(settled, 0, 'no ride may settle while its read is outstanding');

  release();
  await Promise.all(rides);
  assert.equal(settled, 2, 'every ride settles when the read it joined lands');

  // And the loop is not wedged: the next press is a fresh request.
  await watcher.refresh();
  assert.equal(host.requests.length, 2);
  watcher();
});

test('refresh() after stop() is inert, and a failed read still releases it', async () => {
  const stopped = fakeHost();
  const watcher = watchPanel('token-usage', () => {}, { host: stopped });
  await flush();
  watcher();
  await watcher.refresh();
  assert.equal(stopped.requests.length, 1, 'a stopped watcher must issue no forced read either');

  // A read that fails resolves like any other, so a control awaiting it can
  // never latch busy forever; the envelope it delivers is the honest one.
  const failing = fakeHost();
  failing.fetcher = async () => {
    failing.requests.push('boom');
    throw new Error('network down');
  };
  const seen = [];
  const live = watchPanel('token-usage', (envelope) => seen.push(envelope.status), { host: failing });
  await flush();
  await live.refresh();
  assert.equal(failing.requests.length, 2);
  assert.deepEqual(seen, ['unavailable', 'unavailable']);
  live();
});

test('the watcher is still the stop function every caller had before', async () => {
  const host = fakeHost();
  const watcher = watchPanel('token-usage', () => {}, { host });
  await flush();
  assert.equal(typeof watcher, 'function', 'the return value must stay directly callable');
  assert.equal(typeof watcher.refresh, 'function');
  // Svelte binds $effect cleanup to the returned value, so calling it must
  // still tear the loop down completely.
  watcher();
  assert.deepEqual(host.canceled, [0]);
  assert.equal(host.unsubscribes, 1);
});

test("the exported cadence is the owner's thirty-second freshness floor, exactly", () => {
  // Issue #290 fixed the visible poll at the documented floor: the origin
  // wakes the sealed data root every thirty seconds, so a slower browser poll
  // would add a whole extra wait on top of it. A band let the old minute come
  // back unnoticed (2026-09-04 security review, finding 2); the exact value
  // is pinned, and a change here is a conscious edit of both this line and
  // the rationale in lib/panels.ts.
  assert.equal(panelRefreshIntervalMs, 30_000, 'the visible panel poll is exactly 30s');
});


/* THE PAGE SAYS WHETHER IT IS STILL WAITING (issue 210).
 *
 * A panel-bound block renders nothing until its envelope arrives, and two of
 * the three render a loading face and then replace it — so between mount and
 * arrival the document is genuinely mid-answer and had no way to say so. The
 * rendering lanes settle on this attribute; a lane that settled on a height
 * instead once snapshotted a page mid-arrival and blamed a reading-mode swap
 * for 1071px of panel growth.
 *
 * Executed against a document stub rather than pinned as source text, and the
 * module is loaded through a distinct specifier so it evaluates fresh — the
 * count is module state, and a second instance is the only way to observe it
 * from zero. */
test('the document states how many panels have not answered yet', async () => {
  const attributes = new Map();
  const priorDocument = globalThis.document;
  globalThis.document = {
    hidden: false,
    addEventListener: () => {},
    removeEventListener: () => {},
    documentElement: {
      setAttribute: (name, value) => attributes.set(name, value)
    }
  };
  try {
    const fresh = await import('../src/lib/panels.ts?panels-pending-probe');
    const read = () => attributes.get(fresh.panelsPendingAttribute);
    // Stamped at module scope: absent and zero mean opposite things, and a
    // reader that saw nothing would call an unstarted page a finished one.
    assert.equal(read(), '0', 'the attribute is not stamped before any panel mounts');

    const host = fakeHost();
    const first = fresh.watchPanel('token-usage', () => {}, { host });
    assert.equal(read(), '1', 'a watched panel does not count as pending');
    const second = fresh.watchPanel('vcs-activity', () => {}, { host });
    assert.equal(read(), '2');
    await flush();
    assert.equal(read(), '0', 'the panels answered and the page still says it is waiting');

    // A refresh an hour later is not the page still loading. Counting it
    // would turn the attribute into "a request is open", which is a
    // different and much weaker claim.
    await first.refresh();
    await flush();
    assert.equal(read(), '0', 'a background refresh re-armed the first-load signal');

    first();
    second();
    assert.equal(read(), '0', 'stopping a settled panel moved the count');

    // A panel torn down before it ever answered is no longer something the
    // page is waiting for — and the exit must not double-count when the stop
    // races the delivery it was already owed.
    const slow = fakeHost();
    let release;
    const held = new Promise((resolve) => {
      release = resolve;
    });
    slow.respond = () => held.then(() => ({ ok: true, json: async () => envelopeBody('osrs-stats') }));
    const third = fresh.watchPanel('osrs-stats', () => {}, { host: slow });
    await flush();
    assert.equal(read(), '1', 'a panel with a read still in flight is not pending');
    third();
    assert.equal(read(), '0', 'a panel stopped before answering left the page waiting forever');
    release();
    // Twice: once for the transport promise, once for the parse that follows.
    await flush();
    await flush();
    assert.equal(read(), '0', 'the delivery decremented a count its own stop had already released');
  } finally {
    if (priorDocument === undefined) {
      delete globalThis.document;
    } else {
      globalThis.document = priorDocument;
    }
  }
});

/* ONE LOOP PER PANEL PER HOST (owner directive, 2026-09-03, issue 287): the
 * commits cycler and the token board both read token-usage, and the origin
 * should hear from this page once per tick for that panel, not once per
 * block. The second reader joins the first reader's loop, hears the last
 * envelope at once, and the loop outlives either reader alone. */
test('two readers of one panel share one loop, and the loop stops with its last reader', async () => {
  const host = fakeHost();
  const first = [];
  const second = [];
  const stopFirst = watchPanel('token-usage', (envelope) => first.push(envelope.status), { host });
  await flush();
  const stopSecond = watchPanel('token-usage', (envelope) => second.push(envelope.status), { host });
  await flush();
  assert.deepEqual(host.requests, ['/api/panels/token-usage'], 'the second reader must not start a second read');
  assert.equal(host.scheduled.length, 1, 'one repeating timer for one panel, however many blocks read it');
  assert.deepEqual(second, ['ok'], 'a late reader hears the envelope already in hand, without a fetch');

  host.scheduled[0].callback();
  await flush();
  assert.equal(host.requests.length, 2, 'one tick is one read for both readers');
  assert.deepEqual(first, ['ok', 'ok']);
  assert.deepEqual(second, ['ok', 'ok']);

  stopFirst();
  host.scheduled[0].callback();
  await flush();
  assert.equal(host.requests.length, 3, 'the loop survives the first reader leaving');
  assert.deepEqual(first, ['ok', 'ok'], 'a stopped reader hears nothing further');
  assert.deepEqual(second, ['ok', 'ok', 'ok']);

  stopSecond();
  assert.deepEqual(host.canceled, [0], 'the last reader leaving cancels the one timer');
  assert.equal(host.unsubscribes, 1);

  // The same panel on a different host is its own loop — and the share is
  // keyed on the host WHILE both are live, not merely after one has left:
  // two hosts reading the same id at once each read once, hold one timer
  // each, and one leaving cancels nothing of the other's.
  const left = fakeHost();
  const right = fakeHost();
  const stopLeft = watchPanel('token-usage', () => {}, { host: left });
  const stopRight = watchPanel('token-usage', () => {}, { host: right });
  await flush();
  assert.deepEqual(left.requests, ['/api/panels/token-usage'], 'the left host reads for itself');
  assert.deepEqual(right.requests, ['/api/panels/token-usage'], 'the right host reads for itself, not through the left');
  assert.equal(left.scheduled.length, 1);
  assert.equal(right.scheduled.length, 1, 'each live host holds its own timer');
  stopLeft();
  assert.deepEqual(left.canceled, [0]);
  assert.deepEqual(right.canceled, [], 'one host leaving cancels nothing of the other');
  stopRight();
  assert.deepEqual(right.canceled, [0]);
});

/* AN UNCHANGED PAYLOAD COSTS NOTHING TO DRAW (issue 427). Every tab reads every
 * panel each thirty seconds, and most answers carry what is already drawn. The
 * loop says so by handing over the SAME data object, and the diagram's adapter
 * works its props out again only for a new one. */
const envelopeOf = (id, kind, data) => ({
  schema: panelEnvelopeSchema,
  id,
  kind,
  title: id,
  generatedAt: '2026-08-06T09:00:00Z',
  status: 'stale',
  data
});
const served = {
  activity: envelopeOf('vcs-activity', panelKinds.vcsActivity, {
    totalContributions: 10,
    weeks: [[1, 0, 3, 2, 0, 1, 0], [0, 1, 0, 2, 0, 0, 0]],
    endDate: '2026-08-06',
    streak: 1,
    recentCommits: [{ repo: 'fixture', sha: 'a'.repeat(40), message: 'a change (#1)', at: '2026-08-06T08:00:00Z' }]
  }),
  usage: envelopeOf('token-usage', panelKinds.tokenUsage, {
    sources: [
      {
        label: knownSourceKeys[0],
        windows: [{ period: 'week', inputTokens: 1, outputTokens: 2 }],
        stats: [{ key: 'lifetime', label: 'Lifetime', unit: 'tokens', value: 1_000 }],
        series: { startDate: '2026-08-01', totals: [5, 0, 7, 1, 2, 3] }
      }
    ]
  }),
  projects: envelopeOf('coding-projects', panelKinds.codingProjects, {
    repos: [{ name: 'fixture', description: '', stars: 0, pushedAt: '2026-08-01T00:00:00Z', closedPulls: 3 }]
  }),
  bosses: envelopeOf('boss-log', panelKinds.bossLog, {
    account: 'fixture',
    skills: [],
    bosses: [{ name: 'Fixture', kc: 1, rank: 2 }]
  })
};

/* watched drives one panel over a list of answers, one per tick, and returns
 * what the loop delivered. An answer is an envelope, or an Error to throw. */
async function watched(id, answers) {
  const host = fakeHost();
  const seen = [];
  let at = 0;
  host.respond = () => {
    const answer = answers[at];
    at += 1;
    if (answer instanceof Error) {
      throw answer;
    }
    return { ok: true, json: async () => structuredClone(answer) };
  };
  const stop = watchPanel(id, (envelope) => seen.push(envelope), { host });
  await flush();
  while (at < answers.length) {
    host.scheduled[0].callback();
    await flush();
  }
  stop();
  return seen;
}

test('a read that says the same thing delivers the same data object, whatever its timestamp and status', async () => {
  const later = '2026-12-25T00:01:00Z';
  const changed = structuredClone(served.activity);
  changed.data.totalContributions += 1;
  const seen = await watched('vcs-activity', [
    served.activity,
    served.activity,
    { ...served.activity, generatedAt: later },
    { ...served.activity, status: 'ok' },
    new Error('network down'),
    { ...served.activity, status: 'ok' },
    changed
  ]);
  assert.equal(seen.length, 7, 'an unchanged answer was not delivered, so nothing that ages can move');
  for (const [index, envelope] of seen.slice(0, 6).entries()) {
    assert.equal(envelope.data, seen[0].data, `delivery ${index} brought a new object for the same payload`);
    assert.ok(index === 0 || envelope !== seen[index - 1], 'a delivery reused the envelope, so its adapter would not run');
  }
  assert.equal(seen[2].generatedAt, later, 'the new timestamp was dropped with the unchanged payload');
  assert.deepEqual(
    seen.slice(3, 6).map((envelope) => envelope.status),
    ['ok', 'stale', 'ok'],
    'the status of an unchanged payload stopped moving'
  );
  assert.notEqual(seen[6].data, seen[0].data);
  assert.deepEqual(seen[6].data, changed.data, 'a changed payload was not delivered as it was served');
});

test('the diagram is worked out again for a new payload or a new UTC day, and for nothing else', async () => {
  const adapt = chronicleAdapter();
  const day = served.activity.data.endDate;
  const morning = new Date(`${day}T08:00:00Z`);
  const envelopes = [served.activity, served.usage, served.projects];
  const first = adapt(envelopes, morning);
  assert.deepEqual(first, chronicleProps(envelopes, morning));
  const drawn = Object.keys(first).filter((key) => key !== 'status' && key !== 'generatedAt');

  /* Every drawn prop is the same value or object, so nothing under it runs. */
  const moved = [{ ...served.activity, status: 'ok', generatedAt: '2026-12-25T00:01:00Z' }, { ...served.usage }, { ...served.projects }];
  const evening = new Date(`${day}T23:59:59Z`);
  const again = adapt(moved, evening);
  for (const key of drawn) {
    assert.equal(again[key], first[key], `an unchanged payload worked out "${key}" again`);
  }
  assert.equal(again.status, 'ok', 'the status of an unchanged payload is not shown');
  assert.equal(again.generatedAt, '2026-12-25T00:01:00Z', 'the timestamp of an unchanged payload is not shown');
  assert.deepEqual(again, chronicleProps(moved, evening), 'the clock changes something within one day, and the held props hide it');

  /* Midnight, with nothing else changed. */
  const midnight = new Date(evening.getTime() + 1000);
  const tomorrow = adapt(moved, midnight);
  assert.notEqual(tomorrow.days, first.days, 'the calendar did not turn over with the UTC day');
  assert.deepEqual(tomorrow, chronicleProps(moved, midnight));
  assert.ok(tomorrow.days[tomorrow.lastDay].date > first.days[first.lastDay].date);

  /* Each payload in its turn, and a panel that has nothing any more. */
  for (const index of [0, 1, 2]) {
    const other = [...moved];
    other[index] = { ...moved[index], data: structuredClone(moved[index].data) };
    const before = adapt(moved, midnight);
    assert.notEqual(adapt(other, midnight).days, before.days, `a new payload in slot ${index} was not drawn`);
    const gone = [...moved];
    gone[index] = null;
    assert.deepEqual(adapt(gone, midnight), chronicleProps(gone, midnight));
    gone[index] = { ...moved[index], kind: '', status: 'unavailable', data: null };
    assert.deepEqual(adapt(gone, midnight), chronicleProps(gone, midnight), 'a failed panel reads as one still on its way');
  }
  assert.equal(adapt([null, null, null], midnight), null);
});

test('a usage window that says when it resets does not make the held diagram wrong', () => {
  const day = served.activity.data.endDate;
  const usage = structuredClone(served.usage);
  usage.data.sources[0].windows = [
    { period: 'week', inputTokens: 1, outputTokens: 2, utilizationPct: 40, resetsAt: new Date(Date.now() + 90 * 60_000).toISOString() }
  ];
  const envelopes = [served.activity, usage, served.projects];
  const props = chronicleProps(envelopes, new Date(`${day}T08:00:00Z`));
  assert.ok(props.accounts[0].facts.length > 0);
  /* The day is the adapter's only clock because no figure here ages by the
     minute. One that starts to must widen the adapter's key. */
  assert.doesNotMatch(JSON.stringify(props), /resets in|\bago\b/, 'the diagram shows an age that the held props would freeze');
});

test('the ages in the stream move while the payload does not', async () => {
  const seen = await watched('vcs-activity', [served.activity, served.activity, served.activity]);
  const newest = Date.parse(served.activity.data.recentCommits[0].at);
  const ages = seen.map((envelope, index) => projectsCommitsProps([null, envelope], new Date(newest + (index + 3) * 60_000)).rows);
  assert.deepEqual(
    ages.map((rows) => rows.find((row) => row.kind !== 'private').age),
    ['3m ago', '4m ago', '5m ago'],
    'an unchanged payload froze the ages drawn from it'
  );
});

/* The loop keeps one payload for as long as it does not change, so an adapter
 * that wrote into it would spoil every later delivery. */
test('no adapter writes into the payload it reads', () => {
  const frozen = (value) => {
    if (typeof value === 'object' && value !== null) {
      Object.values(value).forEach(frozen);
      Object.freeze(value);
    }
    return value;
  };
  const { activity, usage, projects, bosses } = frozen(structuredClone(served));
  const now = new Date(`${activity.data.endDate}T12:00:00Z`);
  assert.ok(chronicleProps([activity, usage, projects], now));
  assert.ok(projectsCommitsProps([projects, activity], now).rows.length > 0);
  assert.ok(bossTickerProps(bosses, new Map()).items.length > 0);
});

/* The two components on that path. Deep state would hand every adapter a new
 * proxy for the same payload; props read straight from the one object they
 * arrive in would all move when the timestamp does. The browser lanes measure
 * the result; these name the line. */
test('the host keeps payloads raw, and the diagram takes each prop as a value of its own', async () => {
  const source = (name) => readFile(new URL(`../src/lib/components/${name}.svelte`, import.meta.url), 'utf8');
  const block = await source('Block');
  assert.equal(block.match(/\$state\.raw\b/g)?.length, 3);
  assert.doesNotMatch(block, /\$state(?!\.raw\b)/, 'Block.svelte keeps something in deep state again');
  assert.match(await source('Chronicle'), /const \{[^}]*\bdays\b[^}]*\} = \$derived\(given\);/);
});

/* EVERY READ ENDS (issue 427). A connection that went quiet used to hold the
 * loop's one in-flight slot for good, so its panel never read again. The
 * transport here is the production one over a stubbed fetch and clock. */
test('a read that never settles is aborted, logged, and tried again on the next tick', async (t) => {
  const realFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = realFetch;
  });
  const logged = t.mock.method(console, 'error', () => {});
  t.mock.timers.enable({ apis: ['setTimeout'] });
  /* The engines differ in what an ended read rejects with; WebKit's words name no timeout. */
  const never = (signal) =>
    new Promise((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('Fetch is aborted', 'AbortError'))));
  let reads = 0;
  let answer;
  globalThis.fetch = async (_, { signal }) => {
    reads += 1;
    return answer(signal);
  };
  const ok = async () => ({ ok: true, json: async () => ({ ...structuredClone(served.activity), status: 'ok' }) });

  const { fetcher: _, ...host } = fakeHost();
  const seen = [];
  answer = ok;
  const stop = watchPanel('vcs-activity', (envelope) => seen.push(envelope), { host });
  await flush();
  assert.equal(seen[0].status, 'ok');

  /* Once with no answer at all, once with a body that stops part-way. */
  for (const stalled of [never, async (signal) => ({ ok: true, json: () => never(signal) })]) {
    const before = { seen: seen.length, reads, logs: logged.mock.callCount() };
    answer = stalled;
    host.scheduled[0].callback();
    await flush();
    host.scheduled[0].callback();
    await flush();
    assert.equal(reads, before.reads + 1, 'a second read was stacked behind the stalled one');
    t.mock.timers.tick(panelReadTimeoutMs - 1);
    await flush();
    assert.equal(seen.length, before.seen, 'the read was cut before its time');

    t.mock.timers.tick(1);
    await flush();
    assert.equal(seen.length, before.seen + 1, 'the read never ended');
    assert.equal(seen.at(-1).status, 'stale');
    assert.equal(seen.at(-1).data, seen[0].data, 'the last good payload did not outlive the timeout');
    assert.equal(logged.mock.callCount(), before.logs + 1);
    assert.match(logged.mock.calls.at(-1).arguments[0], /"vcs-activity" failed to load/);
    assert.equal(logged.mock.calls.at(-1).arguments[1].name, 'TimeoutError', 'the log does not say it was a timeout');
    assert.equal(reads, before.reads + 1, 'a timeout was retried at once rather than on the next tick');

    answer = ok;
    host.scheduled[0].callback();
    await flush();
    assert.equal(seen.at(-1).status, 'ok', 'the panel did not recover once the origin did');
  }
  stop();
});

test('the limit on a read leaves a slow first load room, and frees the slot before the third tick', () => {
  /* The whole cold page with four payloads at the origin's cap, at 400 kbps. */
  const slowestFirstLoadMs = (2_900_000 / 50_000) * 1000;
  assert.ok(panelReadTimeoutMs > slowestFirstLoadMs * 1.4, 'a slow phone would have its first load cut short');
  assert.ok(panelReadTimeoutMs < 3 * panelRefreshIntervalMs);
});

// The one place the fill route is chosen, and the only place that knows each route's wire shape.
//
// Two routes exist and they are not interchangeable in cost. The account already runs a translation worker
// (datum-tr, aethongroup/ai-spend's contract): it answers POST /translate with m2m100 at about 0.33 neurons
// a call, it takes `product` from the body so the call is attributable, and it needs no credential in this
// sandbox - which is why it is the default.
//
// THE THIRD ROUTE'S DOOR IS GONE, AND THE ROUTE STAYS. workers/lang-fill/src was a Worker that took one
// prompt and returned the model's answer untouched, llama-3.1-8b at about 2.3 neurons a call, gated by
// GitHub OIDC and capped per day in KV. It never answered - a 404 error 1042, a placeholder KV id and no
// secret - and no fill ever ran through it, because this file's default has been datum-tr since the driver
// was written. The door, its wrangler.toml, its deploy workflow and its own two tests were removed on
// 2026-12-28. The route below is kept because it is the only one a test can drive: fill.test.mjs and
// stale.test.mjs run the driver against a local stub that speaks this shape, and deleting the entry deletes
// the driver's only offline cases. It has no address and no door; a run that names it still refuses with
// "no address", which is the behaviour its own test asserts.
//
// A route nobody recognises is a stop, not a fallback: an unknown name must not quietly become the
// expensive one or the cheap one.
export const ROUTES = {
  'datum-tr': {
    key: 'datum-tr',
    kind: 'datum-tr',
    label: 'datum-tr /translate m2m100',
    base: 'https://datum-tr.aethongroup.workers.dev',
    endpoint: '/translate',
    health: '/health',
    model: 'm2m100',
    neuronsPerCall: 0.33,
  },
  instruct: {
    key: 'instruct',
    kind: 'datum-tr',
    label: 'datum-tr /translate-instruct llama-3.3-70b',
    base: 'https://datum-tr.aethongroup.workers.dev',
    endpoint: '/translate-instruct',
    health: '/health',
    model: 'llama',
    neuronsPerCall: 4.8,
  },
  worker: {
    key: 'worker',
    kind: 'worker',
    label: 'the removed door, kept as the local stub the driver tests drive',
    endpoint: '',
    model: '@cf/meta/llama-3.1-8b-instruct-fp8-fast',
    neuronsPerCall: 2.3,
  },
};

export const DEFAULT_ROUTE = 'datum-tr';

export function resolveRoute(flag) {
  const key = flag || DEFAULT_ROUTE;
  const r = ROUTES[key];
  if (!r) {
    console.error(`fill: unknown route "${flag}": use datum-tr (the default, the account's translation worker) or instruct (the same worker on llama-3.3-70b); worker exists only as the local stub the tests drive, and its door was removed on 2026-12-28`);
    process.exit(2);
  }
  return r;
}

/* The body each route takes. datum-tr translates a batch of strings in one call, so a cell is one string in
   that batch; the worker takes one prompt. Neither shape is guessed: datum-tr's comes from its callers in
   aethongroup/aethon-desktop (tools/release/i18n_route.mjs and the fill scripts beside it). */
export function bodyFor(route, cell, opts) {
  const product = opts.product || 'orion-lang-fill';
  if (route.kind === 'datum-tr') {
    return {
      source: 'en',
      target: cell.lang,
      strings: [cell.source],
      model: route.model,
      max_tokens: opts.maxTokens || 512,
      product,
      route: 'orion-lang-fill',
    };
  }
  return { prompt: opts.prompt, max_tokens: opts.maxTokens || 400 };
}

/* The route's own refusal, when it has one: datum-tr answers 200 with out:null and a `rejected` reason
   (untranslated_fragment and the like) rather than an HTTP error, and a cell that was refused by the route
   is not the same thing as a model that answered badly. The driver keeps the reason with the cell. */
export function rejectionFrom(route, json) {
  if (route.kind !== 'datum-tr') return '';
  const first = json && Array.isArray(json.results) ? json.results[0] : null;
  return first && typeof first.rejected === 'string' ? first.rejected : '';
}

export function answerFrom(route, json) {
  if (route.kind === 'datum-tr') {
    const first = json && Array.isArray(json.results) ? json.results[0] : null;
    return first && typeof first.out === 'string' ? first.out : null;
  }
  return json && typeof json.answer === 'string' ? json.answer : null;
}

/* What the route says it will spend, from the caller's side. This is an estimate and it says so: the
   account's own count (aiInferenceAdaptiveGroups, read by aethongroup/aethon-desktop's ai-account-spend.mjs)
   is the authority when the two disagree. */
export function spendRow(route, calls, opts) {
  return {
    product: opts.product || 'orion-lang-fill',
    route: route.label,
    model: route.model,
    calls,
    neurons_estimate: Math.round(calls * route.neuronsPerCall * 100) / 100,
    at: new Date().toISOString(),
    note: 'caller-side estimate from the route table; the account count is the authority',
  };
}

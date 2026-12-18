// The one place the fill route is chosen, and the only place that knows each route's wire shape.
//
// Two routes exist and they are not interchangeable in cost. The account already runs a translation worker
// (datum-tr, aethongroup/ai-spend's contract): it answers POST /translate with m2m100 at about 0.33 neurons
// a call, it takes `product` from the body so the call is attributable, and it needs no credential in this
// sandbox - which is why it is the default. The ORBIT worker (workers/lang-fill) answers one prompt at a
// time with llama-3.1-8b at about 2.3 neurons a call and needs its own address and fill path; it is the
// route to switch to when the account's credential can deploy it.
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
    label: 'orion-lang-fill worker, llama-3.1-8b-instruct-fp8-fast',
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
    console.error(`fill: unknown route "${flag}": use datum-tr (the default, the account's translation worker) or worker (the ORBIT lang-fill worker, once its credential exists); nothing was run`);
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

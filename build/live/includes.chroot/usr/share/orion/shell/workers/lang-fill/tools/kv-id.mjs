#!/usr/bin/env node
// READ THE NAMESPACE ID OUT OF `wrangler kv namespace list`, AND TELL THE TWO FAILURES APART.
//
// On 2026-12-24 run 51601700920 the deploy died here with `JSONDecodeError: Expecting value: line 2 column 1`,
// because wrangler writes a banner before its JSON array. The parse failure was then read as "there is no
// namespace", so the workflow ran the create path and reported the wrong reason - the fourth time that day a
// check turned "I could not measure" into "the thing is not there".
//
// So this prints the id when it can, and when it cannot it says which of the two happened:
//   - the text could not be read as a list      -> exit 3, "the namespace list could not be read"
//   - the list was read and holds no such title -> exit 0, no output (the caller may then create one)
//
// Usage: wrangler kv namespace list | node kv-id.mjs <TITLE_SUFFIX>

const raw = await new Promise((resolve) => {
  let s = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => (s += d));
  process.stdin.on('end', () => resolve(s));
});

const want = process.argv[2];
if (!want) {
  console.error('usage: kv namespace list | node kv-id.mjs <TITLE_SUFFIX>');
  process.exit(2);
}

// CUT TO THE ARRAY. A banner, a warning line or a colour code before or after the JSON cannot become an absence.
const start = raw.indexOf('[');
const end = raw.lastIndexOf(']');
if (start < 0 || end < start) {
  console.error('the namespace list could not be read: no JSON array in the output wrangler printed');
  process.exit(3);
}

let list;
try {
  list = JSON.parse(raw.slice(start, end + 1));
} catch (e) {
  console.error(`the namespace list could not be read: ${String((e && e.message) || e).slice(0, 160)}`);
  process.exit(3);
}
if (!Array.isArray(list)) {
  console.error('the namespace list could not be read: the JSON it printed is not an array');
  process.exit(3);
}

const hit = list.find((n) => String((n && n.title) || '').endsWith(want));
if (hit && hit.id) process.stdout.write(String(hit.id));

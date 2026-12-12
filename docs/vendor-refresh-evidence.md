# What a vendor refresh can and cannot read

Measured 2026-12-12 at 15:38:10Z, from one machine, one request each, in the same second.

| host | status | time | body |
| --- | --- | --- | --- |
| https://lucid-aethon.pages.dev/version.json | 200 | 0.18s | `"product": "lucid", "version": "1.10.24"` |
| https://aethon-eon.pages.dev/version.json | 200 | 0.19s | `"product": "eon", "version": "1.12.21"` |
| https://cortex-datum.pages.dev/version.json | 200 | 0.19s | `"product": "eon", "version": "1.12.21"` |
| https://sentrix.aethongroup.workers.dev/version/ident/android | 429 | 0.18s | `error code: 1027` |

The point of the table is the fourth row next to the first three. The same client, at the same moment,
was served three Pages documents in under two tenths of a second and was refused by the Worker with
Cloudflare's 1027. That rules out the client, the network path and the account's general health as the
cause, and leaves a limit that applies to the Worker rather than to the request: 1027 is the plan's
usage ceiling, not a rate limiter that clears with time.

Two consequences for the bundler:

- A vendor refresh that treats every unreadable site the same will fail on this host every time, and the
  three products that could be read will never be refreshed. Keeping the vendored copy when a site
  answers 4xx, and naming in the log which app came from the pin and how old it is, is the shape that
  keeps a refresh useful without pretending the site was read. A 5xx or a timeout still stops it: a
  broken site is a different thing from a spent ceiling.
- `cortex-datum.pages.dev/version.json` answers with a document naming `product: "eon"`. The cortex
  bundle is crawled from that host, so the pin is what the host serves - but a version document that
  names another product is not a version document. Worth a look by whoever owns the cortex site; it is
  recorded here rather than acted on because nothing in this repository can tell which of the two hosts
  is meant to answer for cortex.

# LUCID inside ORION: what the rule-based layer does today

Recorded 2026-12-07 against build orion-web-v109, live at https://orion-2t5.pages.dev.
Purpose: when model quota is free, the swap from rules to a model should be a small job, not a redesign.

## Where it lives

- `lucidAnswer(q)` decides the reply. Synchronous, returns `{text, chips, act}`.
- `lucidAsk(q, fromMic)` is the entry point used by the composer and by the mic. It pushes the user
  message, calls `lucidAnswer`, pushes the reply, renders, and speaks it.
- `runApproved(a)` runs an action that changes state, but only after the approval card says yes.
- `renderLucid()` draws the surface; `SF` holds messages, mode and the live transcript.
- Voice in: `SpeechRecognition` / `webkitSpeechRecognition`, interim and final results.
- Voice out: `speechSynthesis`, lang `ar-SA` or `en-US` following the shell language.

The single seam for a model is `lucidAnswer(q)`: it already returns the exact shape the UI renders,
and `lucidAsk` is the only caller. Replacing it with an async call means making `lucidAsk` await a
promise; nothing else in the surface has to change.

## What it answers today (measured, not inferred)

- Math: "what is 12*7" returns "That is 84." (`mathTry` handles arithmetic expressions).
- Screen reading: summarize or count the text in the window in front (`ctxNow`, window entities),
  word/character/line counts, how many files are in the current folder, the largest file.
- Opening things: "open <app or file>" resolves against the app list and the in-memory file system
  and launches it, or says it could not find it and offers the closest match.
- Notes: "write a note saying ..." creates a real file under ~/Notes and confirms the filename.
- Deleting: resolves the file, shows an approval card, and only then removes it.
- Appearance: switch to dark or light mode, apply a named look (aurora, ember, void, orion).
- System facts: time, date, battery, uptime, storage used, memory, online or offline.
- Updates: runs the same version check the Settings page uses and reports the server's answer.
- Errors: explains the last error in the terminal context.
- Fallback: "I do not understand that" plus suggestion chips.

## What it cannot do

- No model call anywhere. The only network requests the shell makes are `version.json` and `lang/*.json`,
  so there is no free-form conversation, no reasoning, no summarising of anything that is not on
  screen, no translation, no code, and no answer outside the intents above.
- No web access from the assistant.
- No memory across reloads beyond the shell's own stored state.
- Its voice is the browser's `speechSynthesis`, not a LUCID voice.
- Arabic and English are both handled, but by the same rules, not by translation.

## What the swap needs

1. Make `lucidAsk` await a promise from `lucidAnswer` (or a new `lucidModel(q, ctx)` that falls back
   to the rules when the call fails or quota is gone).
2. Keep the local intents as the fast path: they are instant, offline, and cover the actions that
   change the shell (open, note, delete, look, update). A model should answer, not act, unless the
   action goes through `runApproved`.
3. Reply strings already come from `t()` / `tf()`, so a model's text needs no new keys; only a new
   error string for "the model could not be reached" would.
4. The reply object shape `{text, chips, act}` is what `renderLucid` renders. A model reply maps to
   `text` plus optional `chips`.

## Update 2026-12-08 (build orion-web-v317): the online path exists

The seam described above is now used. `lucidAnswer` marks the reply it could not answer (`unknown:true`
on the fallback), and `lucidAsk` sends only that case to `lucidOnline(q)`, which POSTs `{messages}` to
the shell's own `/api/chat` (a Pages Function at `functions/api/chat.js`). Everything the rules can do -
open, note, delete, look, update, math, screen reading - stays instant and offline, and the approval
gate is untouched because a model answer never carries `act`.

The badge in the panel says which one answered: it reads `rule engine, not a language model` for a
rules reply and disappears when a model answered. When the function or the network is missing, the rules
answer and the badge stays. No new string was added, so no language pack gained a gap: the pending line
uses `working`, which every pack already carries.

Upstream: LUCID's own `/api/chat` is not deployed on lucid-aethon.pages.dev (GET on any `/api/*` returns
the app page, POST returns 405), so the function cannot proxy to it. It calls the same free chain LUCID's
web app falls back to, shaped as an OpenAI chat completion, with no key stored in the tree.

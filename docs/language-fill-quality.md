# ORBIT shell language-fill acceptance rule

A model response is a candidate, not a translation cleared to ship. Run against a dated shell snapshot and the drawn-key reference generated from its HTML. Record the shell build, queue, and preflight before any model call. Do not send Arabic through a model. Do not reuse a candidate after its English source changes without rechecking it.

## Reject before writing

- Keep every placeholder exactly as supplied, including case, multiplicity and syntax. Compare the original and candidate as a multiset; reject omitted, added, changed or duplicated placeholders. A candidate for `lng_prov_agent` without the exact `{n}` token is refused. Preserve required tags and product identifiers too.
- An answer identical to English is a refusal unless a named reviewer approves a cell-specific `same-word` record with a reason and evidence. A firmware acronym can qualify; a wholly English sentence cannot. Keep identical results separate from newly translated cells. Never add or broaden a waiver to clear a translation batch.
- Refuse untranslated fragments. A legitimate loanword, product name or standard identifier may be retained only with cell-specific evidence. Do not accept a fragment on the basis of script or JSON shape alone. Reject mistranslations, mixed-script corruption, wrong-language answers and text that changes the meaning.
- Before a cell is written, its locale and key must be in the native-review queue, with the English, candidate, source build, route, rejection or approval reason, and review status. Retain refused rows in the run log; do not apply them. Preserve existing translated values unless a separately reviewed correction is intended.

## Read the batch

For every language represented by candidates in a batch, a named human reader proficient in that language reviews **at least 3 candidates, or all if fewer than 3**. Include the longest available source, a placeholder-bearing cell if there is one, and a seeded-random cell from the rest; if one cell meets multiple conditions, sample additional distinct cells until the minimum is met. Record the human reader's name or account, locale, sampled keys, verdicts, and date. The person who clears a known low-coverage language must have enough proficiency to check meaning and idiom. A model or agent is not the human reader; language families do not substitute for reading each language. If no qualified reader is assigned or the sample reveals a meaning, terminology or placeholder problem, hold that language's batch and expand the review before clearing it. Pending cells must stay labeled pending, never native-reviewed or done.

A pilot is not the first rows from the queue. Record a reproducible stratified sample spanning missing values, exact English copies, the longest sources, placeholder-bearing cells, and the least-supported languages. Include overlap where useful but keep the strata and results visible. A refusal-heavy or poor-quality pilot is a reason to reassess the route rather than push through the whole queue.

For each batch report attempted, produced (provisional), refused by reason, identical (including approved invariants separately), and the human sample read per language. Report what was actually applied and what remains. Re-read affected packs and rerun the drawn-key gate on the same build, with no blank or English stand-ins counted as completed translations.

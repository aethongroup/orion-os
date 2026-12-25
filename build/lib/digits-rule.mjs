/* THE DIGITS RULE, IN ONE PLACE.
 *
 * Digits are consistent within a surface: for ORION in Arabic that means one digit system per screen,
 * and a string whose digits disagree with the majority on its own surface is the finding. The rule is a
 * comparison, not a rule of thumb about prose and readouts.
 *
 * WHAT IS EXEMPT, AND WHY. A version or a build stamp is an identifier, not a readout. Nobody reads
 * "orion-web-v847" as a number, and writing 0.6.23 in Arabic-Indic digits would make the stamp stop
 * matching the artefact it names - it is the same class as a brand name, which also stays Latin in every
 * language. So a string that carries a version shape (three or more dot-separated numbers, or a
 * "<name>-v<number>" build stamp) is exempt from the majority comparison and is COUNTED OUT LOUD: the
 * harness prints how many strings it exempted on every run, so the exemption can never be silent.
 *
 * The exemption is narrow on purpose. A readout - "12.5 GB", "3.2 GHz", "85%", "1,024" - carries no
 * version shape and is still judged, in both directions. build/tests/digits-rule.test.mjs holds both
 * halves: a version stamp is exempt, and a readout beside it is still a finding when its digits are
 * wrong. A rule changed to clear a red is only acceptable when the fixture shows the rule still bites.
 *
 * Written 2026-12-25, after the harness began reading window bodies and seven version strings in the
 * Arabic settings and monitor appeared as findings on a surface whose majority reads Arabic-Indic.
 */
export const AR_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/;
export const LATIN_DIGIT = /\d/;

/* A version triple (0.6.23, 1.2.3.4) or a build stamp (orion-web-v847, v1.2). Two-part numbers are NOT
 * versions here: "12.5" is a measurement far more often than a version, so it stays judged. */
export const VERSION_SHAPE = /\b\d+(?:\.\d+){2,}\b|\b[A-Za-z][A-Za-z0-9._-]*-v\d+\b|\bv\d+(?:\.\d+)+\b/;

export function isVersionIdentifier(text) {
  return VERSION_SHAPE.test(String(text == null ? "" : text));
}

/* The rule itself: given a surface's strings, say which digit system the surface reads and which strings
 * disagree with it. Exempt strings take no part in either side - they neither become a finding nor tilt
 * the majority, because an identifier is not evidence about how the screen writes numbers. */
export function digitDeviants(texts) {
  const withAr = [];
  const withLatin = [];
  const exempt = [];
  for (const t of texts) {
    if (isVersionIdentifier(t)) { exempt.push(t); continue; }
    if (AR_DIGITS.test(t)) withAr.push(t);
    else if (LATIN_DIGIT.test(t)) withLatin.push(t);
  }
  const majority = withAr.length === withLatin.length ? ""
    : (withAr.length > withLatin.length ? "Arabic-Indic" : "Latin");
  const deviants = majority === "Latin" ? withAr : majority === "Arabic-Indic" ? withLatin : [];
  return { majority, deviants, exempt, withAr, withLatin };
}

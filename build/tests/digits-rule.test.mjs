/* The digits rule's fixture. Both directions, because a rule changed to clear a red is only acceptable
 * when this file shows the rule still bites somewhere.
 *
 * Run: node build/tests/digits-rule.test.mjs      (exit 0 all cases hold, exit 1 a case failed)
 */
import { digitDeviants, isVersionIdentifier } from "../lib/digits-rule.mjs";

let failed = 0, ran = 0;
function check(name, got, want) {
  ran++;
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) { console.log("  ok   " + name); return; }
  failed++;
  console.log("  FAIL " + name + "\n       got  " + g + "\n       want " + w);
}

console.log("digits rule: version and build stamps are identifiers, readouts are still judged");

// 1. A version triple on an Arabic-Indic surface is exempt, and does not become a finding.
let r = digitDeviants(["الإصدار 1.2.3", "متصل · ٥G"]);
check("a version triple is exempt", r.exempt.length, 1);
check("a version triple is not a finding", r.deviants.length, 0);
check("the surface still reads its own majority", r.majority, "Arabic-Indic");

// 2. A build stamp is exempt.
r = digitDeviants(["orion-web-v847", "12.5 GB"]);
check("a build stamp is exempt", r.exempt.length, 1);
check("nothing deviates beside it", r.deviants.length, 0);

// 3. THE RULE STILL BITES: a readout in the wrong digit system on a Latin surface is a finding.
r = digitDeviants(["1,024", "3.2 GB", "٨٥٪"]);
check("an Arabic-Indic readout on a Latin surface is a finding", r.deviants, ["٨٥٪"]);
check("the majority is read from the surface", r.majority, "Latin");

// 4. And the other direction: a Latin readout on an Arabic-Indic surface is a finding.
r = digitDeviants(["٨٥٪", "١٢ جيجا", "12 GB"]);
check("a Latin readout on an Arabic-Indic surface is a finding", r.deviants, ["12 GB"]);
check("the majority is read from the surface", r.majority, "Arabic-Indic");

// 5. The exemption is narrow: a two-part measurement is not a version.
check("12.5 is not a version", isVersionIdentifier("12.5"), false);
check("3.2 GHz is not a version", isVersionIdentifier("3.2 GHz"), false);
check("1.2.3 is a version", isVersionIdentifier("1.2.3"), true);
check("orion-web-v847 is a version", isVersionIdentifier("orion-web-v847"), true);

// 6. An exempt string does not tilt the majority: one readout is still the whole evidence.
r = digitDeviants(["1.2.3", "٥"]);
check("an exempt version does not tilt the majority", r.majority, "Arabic-Indic");
check("and leaves nothing deviating", r.deviants, []);

console.log((failed ? "FAIL" : "PASS") + ": " + ran + " case(s), " + failed + " failed");
process.exit(failed ? 1 : 0);

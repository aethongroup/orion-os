# Gates: what an exit code means

Every check in `build/` reports in the same three ways, so a run list can be read without
opening a log. This is written down because three gates grew three spellings of "could not
run" in one day, and a stack trace from a browser that never started reads, in a run list,
exactly like a failure in the thing under test. It sent someone looking at an ISO for a
fault that was in the harness.

- **0** - measured, and it passed.
- **1** - measured, and it failed. The output names what failed, in the words of the claim.
- **3** - could not measure. The output says so, says "not a pass", and gives the reason:
  the browser did not start, the directory named does not exist, the file it reads is not
  there. Nothing is known about the thing under test from this run.

Nothing else uses 3, and 2 is not a second failure code, so 3 is unambiguous.

**There is no override.** No flag turns an unmeasured run into a green one. The point of
exit 3 is that a person has to look. A check that can legitimately be skipped is removed
from the workflow or moved out of the gate list; it is not given a bypass. A check that
cannot look is not a finding, and it is not a pass either.

Where a gate writes findings to a file as well as printing them, a consumer of that file
must treat its absence as "the gate did not get far enough", not as "no findings": the
gate's own exit code already carries the failure.

Gates that follow this today: `check-lang-keys.py`, `check-latin-chrome.mjs`,
`check-recovery-menu.py`, `check-prune-udebs.py`, `check-lang-census.py`,
`check-stack-ghost.py`, `check-app-press.py`. The older checks
in `build/` are being brought in line as they are touched.

## A permission is proved by attempting the thing it permits

A permission is proved by attempting the thing it permits, not by reading a field that
describes it. A field can be about a different scope, a different subject, or a different
moment, and all three look like an answer.

The instance, 2026-12-22: the publish gate had been a variable check - is the release token
secret set - and when it was replaced with `GET /repos/{repo}` and `.permissions.push`, that
answered `false` for a token the runner itself reported as `Contents: write` three lines earlier
(run 50965308127). It refused a publish that would have worked, and the refusal read exactly
like a real one: a confident boolean and a sentence saying the token could not write.

What replaced it attempts the capability with a write that cannot change anything: create a
branch that already exists. `422 Reference already exists` means the token may write; `403`
means it may not. Nothing is created either way, and it is the same authorization the release
call needs a minute later. `publish-from-run.yml` step 3 is the worked example.

The same shape decides how a gate reports: a check that could not attempt the thing says exit 3
with the reason, and never infers the answer from a nearby field.

## A gate that claims a press did something

This is the rule for every gate whose claim is "pressing X does Y", from 2026-12-15. Three vendored
apps had been called done on a press that looked right in a frame, and a press is an event, not an
outcome: the handler can be bound to nothing, or bound and commit nothing, and the screen is the
same either way. So a gate of this kind has to carry three things.

1. **It reads the effect out of the app, not the press.** EON's delete is green because the entity
   left `localStorage` and a tombstone took its place, not because a button was found and clicked.
2. **It waits until the control is the element under its own centre.** A control that exists and has
   a box is not a control a person can press: the aethon landing page carries a fixed div at
   z-index 2147483000 over everything for about two and a half seconds, and the first version of
   this gate pressed the curtain and then blamed the product for the silence.
3. **It plants at least two defects and requires the gate to fail on each**, in a throwaway copy of
   the thing it presses: the control never bound (the press is delivered, no handler exists), and the
   control bound but committing nothing (the handler runs, the effect never lands). It also requires
   the unmutated copy to pass in the same run. A self-test that cannot trip is exit 3 - it is not a
   finding about the product, and it is never a pass.

`check-app-press.py --self-test` is the first to follow this, and both of its defects tripped on the
day it was written. The pattern is not specific to presses: any gate that claims "the app did the
thing" owes a planted defect that makes it say the app did not.

`check-firstboot-stall.sh` is the same shape for a row instead of a press. It lifts the stall rule
out of `install-test.sh` - the state poll and the `case` block, as written - and runs them against
planted state. Its two defects are a frozen percentage and nothing moving at all, and both must
make it report a stall. The unmutated rule must pass on run 207's shape: the done count stays at
23 for 600s while one 1.5 GB download moves the percentage, which is a machine that is working.
A rule that reads only the done count fails that scenario, and that is the defect run 207 reported
as "it stopped making progress".

`check-firstboot-chip.py` covers the other half of the same stage: the setup card can be closed, so
the count of what is left has to live in the bar. It lifts `FIRSTBOOT_CHIP_JS` out of
`orion-shell.py` - the text the shell host actually injects - puts it into the shell page the way
WebKit does, and reads the chip off the page with a state file behind it: it must appear with the
percentage, move when the percentage moves, read Arabic when the shell is RTL, and hide when the
state says complete. Its two planted defects are a chip that never hides and a chip that never
appears, and both must make it fail.

`firstboot-card-close` and `firstboot-card-return` are boot rows, not gate rows. They close the
real card mid-install and read the state before and after it, and they read the window list at the
moment the state needs an answer. Their defect pair is named but not planted - a card whose close
ends the installer, and a card that does not come back - and planting either means a mutated image
in a boot run, which this repository cannot do yet. Until it can, these two rows are measured and
not guarded, and they say so here instead of borrowing the press gate's guarantee. A close that
found no window reports unproven with the reason, never proven.

`check-firstboot-bounds.py` covers the other thing a first boot can do: wait forever. It lifts
`download()` and `fetch_budget()` out of `orion-firstboot` and runs them against local servers
that misbehave on purpose - one that sends a chunk and goes silent, one that trickles a byte at
a time and never ends, one that refuses the connection, and one that serves the bytes - and it
requires each to give up inside its bound with a reason the card can translate
(`needs-internet: ...`). Its two planted defects are a download whose socket timeout stops being
the stall bound, which must then still be running when the check gives up waiting, and a bound
whose reason loses the prefix, which must then trip. A good transfer and a wrong sha256 are
measured in the same run so the check cannot pass by breaking the working path.

The `typing-at-boot` row counts what the typing produced, not what the key that opened the palette produced.
Run 52775210203 printed "the page received 2 keydown(s) since the press (:Control :k)" beside a claim about characters
typed at the desktop; those two keydowns were the palette key, captured before a character was typed, and the row
never read the counter again. So a row that could not tell whether the characters arrived reported that they did not.
It now reads the count from the typing window, prints the state it typed into (the palette's own state, the focus
owner, the count from the typed characters), and separates three worlds by name: no keydown from the characters, they
arrived and changed nothing, or they arrived and the screen changed with the page holding focus. Its self-test feeds
each of those, and the rule it replaces fails three of the cases by name.

`check-firstboot-placement.py` covers where the card sits, which is the one thing about the first
boot a person notices before reading a word of it. Run 52775210203 measured the no-network card at
254,252 780x640 on a 1280x800 screen - 92 px past the bottom edge - with the clamp connected and
logging "card inside the screen (after-growth): 780x640 at 250,100" on the same call. The clamp was
reading the window's own cached position and the window manager had placed the window somewhere
else, so both numbers were true and only the one on the screen mattered. The check lifts
`_client_geometry()` and `place_card()` out of `orion-firstboot` and runs them against fake windows:
a server that disagrees with the window, which must win and be logged as a disagreement; a card both
instruments agree is inside, which must not be moved; a server that cannot be asked, which must fall
back and say so. Its planted defect is the reader this change replaces - one that asks only the
window - which must clamp the card back to where it already was and fail by name. On a tree without
`_client_geometry()` the check reports COULD-NOT-MEASURE rather than passing, because a clamp whose
reading cannot be found is a clamp nobody checked.

### `desktop-300` - the desktop at 300px, measured in the harness

The row this replaces said "300px" and named no surface, so nobody could re-measure it. This one names
what it measured and where: the desktop at a 300x800 viewport, in the browser harness, **not on a disc**.

| row | claim | measured | verdict |
| --- | --- | --- | --- |
| `desktop-300` | at a 300px viewport the desktop holds: no horizontal overflow and nothing hangs off the edge | 2027-01-02, harness: `scrollWidth` 300, `clientWidth` 300, top bar 0..300, dock 2..298 | proven in the harness, not on a disc |

A disc run confirms it; it does not measure it first. If a later row means a particular surface at
300px (a window, the Settings rail, the Browser's panel), that surface has to be named in the row or the
next person is back to hunting for one that was never named.

## What a green does not cover

`check-stack-ghost.py` is green when a window in front does not let the window behind it be read
through its pane: it paints a magenta block inside the lower window's own body, opens the upper
window over that spot, and reads the pixel. Its `--self-test` makes the upper pane's fill
transparent and requires the check to fail, because a check that cannot fail proves nothing.
What it does not cover is placement: a lower window's control sitting beside the upper window's
edge is a cascade question, not a fill question, and this gate says nothing about it.

`check-latin-chrome.mjs` is green when every English string on a non-English screen is on
the frozen list and every number agrees with the digits its own surface uses. Its claim is
that **the harness's surfaces read consistently, not that ORION reads consistently**. Two
limits sit under that sentence:

- It measures the surfaces the headless harness renders, not the live machine. A string
  that only appears when the shell's host answers - the workspace card's 28m 12s and
  51.5 KB, for one - never renders there, so the gate cannot see it at all. That one has a
  row of its own: it prints `NOT MEASURED workspace card` with the reason, because an
  absent row reads as covered and a not-measured row reads as true.
- The scan skips the desktop's contents on purpose, because they are the person's own file
  and folder names. The dock and the clock live inside that area and are chrome, so they
  are read explicitly; anything else added inside the desktop area later will be skipped
  until someone notices, which is how the clock's date row went unseen for a night.

`ORION_DUMP_TEXTS=<file>` writes every string each surface actually showed. When this gate
goes green, that file is how you find out whether it looked at the thing you care about.
A green that cannot be interrogated is how the digits rule was blind to the one string its
ledger was seeded with.

`check-app-press.py` is green when two presses reach the app and change what the app itself
recorded: EON's delete control removes the entity from `localStorage` (arming on the first press,
committing on the second, leaving a tombstone), and aethon's Sign in control opens the account
modal with a password field and no signed-in identity. Two limits sit under that sentence:

- It measures two products of eight. The other six are printed as `NOT MEASURED` with the reason,
  one line each, because an absent row reads as covered and a named row reads as true. Moving one
  up means choosing a control whose effect can be read out of the app, not a control that looks
  right in a frame.
- It measures the vendored tree under `build/apps-vendor/`, which is what the image bundles, not
  the copy running inside a booted ISO. A green here is a claim about these bytes in a browser,
  and the machine is the VM lane's claim to make.

The self-test plants two defects in a throwaway copy of the EON tree - the delete control never
bound, and bound but committing nothing - and requires the check to fail on each. Both tripped on
2026-12-15, which is the only reason the two greens above mean anything.

## On v472 a green covers the chrome, not the windows - and the reason is a line of this gate

`ORION_DUMP_TEXTS` on the v472 bundle shows what each surface actually gives the scan: the
dock, the panels, the tray, the clock, the window titlebar and one search placeholder per
app. Settings gives `Rechercher dans les paramètres` and no section labels; the monitor
gives no numbers. Waiting longer does not change it (every wait at 4.5 s instead of 1.2 s
reads the same strings).

The cause is not the shell and not a missing host: it is the scan's own desktop skip.
`#wins` is created inside `#desktop`, and the scan skips every text node inside `#desktop`
because that area holds the person's own file and folder names. So it skipped every app
window too. The count is the proof: on fr settings the window body holds 52 text nodes and
the scan read none of them. The fix is one line - skip `#desktop` except inside a `.win` -
and it is measured, not guessed: with it the same run reads 319 strings instead of 198, the
settings, monitor and files bodies come through, and eight strings this gate had called dead
come back as live findings. It is not in tonight's cut because it turns the gate red on
real, pre-existing rows whose right answer needs a decision (see the digits paragraph), and
a coverage change on release night mixes two changes. Next cut.

The sentence that goes in the release note for this cut, in Main's words: **the chrome reads
consistently across the surfaces the gate can open, with five digit rows fixed and the app
bodies not measured at all.**

So tonight a green on this gate means the chrome reads consistently. It does not mean the
app copy or the app's numbers do, and the gate now says so itself: every surface line
carries how many of its strings came from inside a window body, and a `coverage:` line
summarises the run. The tray percentage is chrome, which is why the five `{n}%` rows were
the only digit defect this gate could see.

## Why a frozen row dies

A row leaves the frozen list for one of three reasons, and they must be named when it goes,
or the next reader assumes all of them were translations. Sixteen rows were deleted on
11 December 2026 and eight of them were put back within the hour: the count above showed
they were not dead, the gate simply could not see them. What that leaves:

- **translated** - the pack now carries the string: ar `s3_fused` "المساحة المستخدمة" for
  "Space used by files", fr `m_sys`/`cat_sys`/`n_sys` "Système" for "System".
- **no longer printed** - the panel stopped showing the word on a newer bundle: "All apps",
  "Pinned", "Tools", "Work". A translation landing is not what happened here.
- **not dead at all** - the gate's own blind spot: "Performance", "{n} core", "{n} ms",
  "max {n} ms", "Version", "Documents". Deleted on a reading, restored when the window-body
  count showed the strings were there all along. This is the reason to look at how much of a
  surface was read before believing a row is gone.

## Why a frozen row dies

A row leaves the frozen list for one of three reasons, and they must be named when it goes,
or the next reader assumes all of them were translations. The sixteen rows deleted on
11 December 2026 went for all three:

- **translated** - the pack now carries the string: ar `s3_fused` "المساحة المستخدمة" for
  "Space used by files", ar `ws_n` "مساحة العمل {n}", fr `m_sys`/`cat_sys`/`n_sys`
  "Système" for "System".
- **no longer printed** - the panel stopped showing the word on a newer bundle: "All apps",
  "Pinned", "Documents", "Tools", "Work", "Performance", "Version". Three of those have an
  fr value identical to the English, so a translation landing is not what happened.
- **the number is absent** - unit forms only exist next to a number ("{n} ms", "max {n} ms",
  "{n} core", "{n} cores"), and on v472 those surfaces render no numbers in the harness. The
  gate reports the workspace card as NOT MEASURED rather than passing it, and that is the
  right answer for this kind too.

## The console has a line length

The serial console is an emulated UART, and it loses characters on a long line: run
48417774327 sent a single 400-character probe and it arrived mangled - `s.runn(` where a
command should have been - so the probe reported an empty measurement and the stage it
belonged to looked like a product failure. The probe is now three short questions, one
value each, and the same rule holds for anything typed at the console: keep one line
short, ask for one value, and let the reader of the log put them back together.

Payloads that go through `run_step` are base64 and sent in pieces, so they are not bound by
the line length; anything written straight into the console with `ser --send` is.

## A guard measures the thing it guards, not the loop that waits for it

Run 48455452859 broke out of the first-boot poll and reported the Windows support
question stuck. The question had been on screen for fourteen seconds. The guard was
`fb_wait >= 180`, and `fb_wait` counts how long the poll has been running: that run had
already polled for 720 seconds while 28 programs installed, so the first `FB=wine-choice`
reading satisfied a three-minute guard immediately. The product was right - the frame taken
18 seconds later, `install-35-ready.png`, catches the card counting down with 18 seconds
left - and the probe called it broken.

The cost was six rows, not one: `firstboot-network`, `firstboot-wine-default`, and the four
rows of stage 4f, which only runs once the first boot says it is complete.

The guard now measures the age of the question: the first `FB=wine-choice` reading starts
its clock, and every poll line prints `question on screen Ns` so a slow install can never
hide the difference again. When a guard has a number in it, check what that number is
counting before trusting the verdict it produces.

## `set -u` is the lint

`echo "KILL_$wid_RUNNING=..."` is `$wid_RUNNING`, not `$wid` followed by `_RUNNING`. Bash
reads the unset variable as empty and the line still runs. In this script `set -u` is on,
so it stopped with `line 1445: wid_RUNNING: unbound variable` instead - loud, at the
moment it happened, naming the line. The same defect in a script without `set -u` is the
same family as a `#` comment that ends a backslash continuation: it does something quietly
wrong and nothing complains.

Every shell script here carries `set -u`, and a stage that dies on an unbound variable is
reporting a defect in the script, not in the product. Do not remove the variable to make it
stop.

## The inner cap has to sit under the outer one

A run killed by the runner leaves nothing readable: no table, no frame, no last phase -
just a step that stopped. A run ended by the script's own cap leaves all of it, because the
cap only fires at a phase boundary and prints its evidence first (a frame, the host's
busiest processes, the guest's process list if it still answers, the disk, and the last
announced phase).

So the numbers are layered on purpose, and they only work in this order:

- the script's own cap - `MAX_TOTAL`, 13200s (220 minutes) in the install test - which ends
  the run where its evidence can still be read;
- the workflow's hard `timeout`, 13800s (230 minutes), for a phase that hangs past its own
  budget and never reaches a boundary;
- the step's `timeout-minutes`, 240, as the last resort.

Raising the outer limit "to give it more room" moves the kill from the layer that can still
explain itself to the layer that cannot, and costs the only readable failure the run would
have produced. If a stage needs more time, raise `MAX_TOTAL` and the outer two with it, in
that order, and keep the gaps.

And: 220 minutes is a documented number, not an observed one. No run has needed more than
124 minutes in that step, because none has got that far. The first run that passes 160 is
the one that will say whether 220 is right. Three places agreeing on a number is not
evidence that the number is correct.

## Where a layout row is proved, and on which disk

The split is two claims about a disk, and one machine cannot show both. The sizing rule
makes the base the larger of 20 GB and 20% of the disk capped at 64 GB, and drops the data
partition entirely when that would leave under 8 GB - so a 24 GB disk is a one-partition
machine and a 64 GB disk is a two-partition one. Both are real machines, so both are run:

| run | disk | what its rows mean |
|---|---|---|
| `ORION_STAGES=all` (the gate) | 24 GB | `split-layout` proves the layout the rule asks for and says in its own sentence that a base written over `/` would reach the changes on this machine. Nothing about isolation is claimed here. |
| `ORION_STAGES=split` | 64 GB | `split-two-partitions` proves the disk got a data partition and that the changes are on its device; `split-persists` writes a file to `/home`, reboots, and reads it back with the device it is on. |

A green `split` job is not a licence to publish: publishing happens inside the build job,
before this job finishes. It is a proof that runs beside the gate, and a failure in it
turns the run red without being able to stop an upload that already happened.

## When a probe can answer from something that lies, it must answer from the thing that cannot

`modinfo -F vermagic binder_linux` said "none" on an image whose own VERSION line named the module
and whose `/dev/binder` existed (run 50493119929). The claim "the image carries a binder module for
its own kernel" was then decided by a tool that could not read the file, and the red it produced
sent the next person to the wrong file. The row now reads the image's own record and reports
modinfo beside it instead of letting it decide.

The same shape, three more times in one night: `getprop` exiting 0 with no output while
`/dev/__properties__` held 268 files (50703308411); `wmctrl` giving the compositor's window
`pid=0`, so a process-tree test could never match it (50703308411, 50690274307, 50685175676); and
a shell string through a serial console losing its quotes, which reported an empty `boot_completed`
and a process count of `Failed to exec "ps -` (50685175676).

So: when two sources could answer a row, use the one that cannot be silently wrong. Read the file
the image wrote, not the tool that parses it. Read the mount's own root field, not its fstype.
Pass a list to a program, not a quoted shell string. And when the honest answer is "this program
cannot read that", the row says that, rather than a zero that looks like a measurement.

## A name that resolves by luck

`orion-android` names the root half once, from `ORION_ANDROID_HELPER`, and three call sites spelled
`"orion-androidd"` instead and let PATH resolve it. On the image both resolve to the same file, so
nothing ever noticed; in a check, PATH is the check's own and the name is one it cannot control -
`PermissionError: [Errno 13] Permission denied: 'orion-androidd'` came out of `cmd_launch` in a suite
that exists to catch exactly that (2026-12-22). The same shape as the serial console's doubled
letters: one thing, two spellings, and the copy a test can reach is not the copy that ships.

So a program, a helper, a device and a property are each named in one place, and every use resolves
through that name - never a bare word that happens to be on PATH, never a second reader kept "for
consistency". When a test cannot reach the thing under test, the finding is the seam, not the test.

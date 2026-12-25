# Build notes (web layer)

Facts about the artifact that a later change can quietly break. One entry per trap, with the reason
written out, so nobody has to rediscover it by shipping the mistake.

## A string built once at boot is built before its language pack exists

The desktop's greeting is built once, at the desktop's first paint, and never redrawn. A non-English
pack is fetched at runtime, so at that instant the page still holds English: a French system greeted
"Welcome, Abdelrhman Kotb" and kept it for the pill's whole life. Arabic was right only because Arabic
also ships inline in `index.html`, which is why the defect looked like "French is broken" instead of
"the greeting is early".

The greeting now waits on the boot pack promise (`langBootOnce()`, one promise, so nothing fetches a
second copy). The class of defect is wider than the greeting: **any** string built once during boot and
never re-rendered has this hole. If a future notice, banner or first-run card is built at first paint
and its text comes from `t()`, it needs the same wait, or it will show English on 97 languages.

## A clock's convention is the shell's setting, not the locale's default

`toLocaleTimeString` without `hour12` takes the convention from the locale: en-GB and fr are 24-hour,
ar-EG is 12-hour. The same minute therefore read 14:05 on a French desktop and 02:05 on an Arabic one,
and nothing in the shell said which was right. The shell has its own 24-hour setting (`clk24`, on by
default) and three of the four clocks ignored it.

Every clock now goes through `clockParts()` / `clockText()` / `clockHTML()` beside `dtLoc()`. When the
setting is off, the morning/evening marker is emitted as its own element (`<span class="ampm">`) rather
than left inside the formatted string: at the digits' size in a monospace face that draws Arabic small,
the marker was a smudge at 56px. Its size is 1.15em with a .72 line box, so it is legible without
growing the clock's line.

## A key declared inline but missing from `lang/en.json` is invisible to every gate

`ap_wallpaper` (the Appearance panel's Wallpaper row) existed in the shell's inline English table and
not in `lang/en.json`. Gate 16 compares packs against `en.json`, so no pack was ever required to carry
it, and the fleet never saw it to translate: English everywhere, in all 97 languages, with a green
build. `L.en` - the dictionary the page actually merges packs over - is the declared set; read it from
the page when in doubt (`Object.keys(L.en)`), and keep `en.json` equal to it.

A key the shell builds dynamically (`t('ap_'+x)`, `t('grp_'+x)`, `t('cat_'+x)`) never appears as a
`t('literal')` call, so the "the code asks for a key that en.json does not carry" half of gate 19 cannot
see it either. When adding a family, add its members to `en.json` in the same change.

## The share card is cached by URL, not by content

`og:image` and `twitter:image` point at `/og.png`. Crawlers (WhatsApp, Slack, X, iMessage) keep their
own copy against that URL, so replacing the file in place can leave the old card showing for weeks
while the deploy itself is correct and the page carries the new tags.

When the mark or the card changes: write a new file (`og-2.png`), point both tags at it, and leave the
old file in place. Gate 21 reads the PNG header directly and fails the build if the referenced file is
missing from the tree, is not a PNG, is not 1200x630, or if `og:image:width`/`height` disagree with the
pixels.

The card is rendered, never hand-drawn: `orion-mark.png` centred on the site's own ground (`#07090f`
with the shell's radial treatment), the name in the site's own font stack, at exactly 1200x630. A card
that only reads at full size is decoration - check it at 320 wide before shipping a new one.

## The build stamp is written, not typed

`tools/stamp-build-orbit.mjs` reads the build from `version.json` - the single source - and writes
`<meta name="build" content="...">` into `index.html` as the last step before the gates; `ship.sh`
runs it. Gate 20 fails the build if the stamp and `version.json` disagree, which can only happen if
someone edits the page by hand afterwards.

The service worker's cache is named with the same build and its `CORE` list includes `index.html`, so
a stale cache cannot pass itself off as a new build: read the precached copy back out and its stamp
matches the page.

## Phone desktop grid: what "fits" means (decided 2026-12-08, build orion-web-v241)

The desktop grid `.homegrid` holds 21 app tiles. On a phone it must never show a row that is cut:
a half-painted row reads as a missing app.

- The grid's visible height is snapped to a whole number of rows at runtime (`fit()` in the phone
  block at the end of the page): the first tile whose label would not fully fit sets the grid's
  max-height to that tile's top. No row is ever half-painted, so no icon sliver shows below the
  grid and no label is clipped by the grid's own edge.
- The "there is more below" affordance is a 14px chevron with no background, in the gap between the
  grid and the orion-pc/Notes cards. It never overlaps a tile and it never dims one. It is shown only
  when the grid can actually scroll.
- Where all 21 tiles fit, they all show and the chevron hides (390x844, 360x800).
- Where they cannot fit, the grid scrolls and the chevron stays visible (412x700). That is the
  accepted answer for short viewports: 21 tiles at a readable size do not fit in 420px of grid
  height, and shrinking every phone's tiles to force it would hurt the common case.

Gate conditions this is meant to satisfy: no control hidden at rest under either card; no control
that stays hidden after scrolling it into view; no chip overlapping a control; no empty reading.
At 412 the correct outcome is a visible chevron plus a scrollable grid, not a shorter row.


## Launcher label contrast: measured, not chased (2026-12-08, build orion-web-v252)

White launcher labels over a bright wallpaper do not reach 4.5:1 with any shadow, and two other
answers were tried and rejected on the user's word: a plate behind each label (reads as a form with
twenty-one fields) and a scrim over the wallpaper (dulls his wallpapers). What ships is a stronger
text shadow, no plate and no scrim, and the numbers below are recorded as they are.

Measured by `tools/check-walls.mjs --contrast=all` at 360 and 390 in both languages and both themes,
sampling each label's own box with glyph pixels excluded. Baseline: `tools/wall-contrast-baseline.json`
(924 measurements, 136 under 4.5:1). Worst label per wall:

| wall | dark | light |
|---|---|---|
| 201 | 1.14 Camera @390 | 4.34 Network @360 |
| 202 | 3.40 Screenshot @360 | 12.75 Files @360 |
| 203 | 2.08 Screenshot @360 | 8.97 Media player @390 |
| 204 | 2.23 Image viewer @360 | 11.86 Files @390 |
| 205 | 2.65 Product @390 | 10.26 Files @390 |
| 206 | 15.65 Files @360 | 12.85 Files @360 |
| 207 | 2.03 Screenshot @360 | 11.34 Files @360 |
| 208 | 2.10 mushar alwasait @390 | 11.05 Files @360 |
| 209 | 4.34 Settings @390 | 10.90 Files @360 |
| 210 | 13.01 Files @360 | 11.00 Files @390 |

Walls 206 and 210 keep their bright areas away from the label band and clear 13:1 in the dark theme;
the low numbers are walls whose bright corner lands under the labels. That is the wallpaper's
composition, not the label's styling, and it is why the ten wallpapers the user picks from are drawn
with the bright part of the image away from the label bands.

A future change is judged against this baseline, not against 4.5: a label may sit at its recorded
ratio, may not get worse, and may not newly appear below 4.5.

## Wallpaper rules carry html.light on every selector (2026-12-08, build orion-web-v248)

Twenty wallpaper rules were written as `html.light #wall.wNNN,#wall.wxNNN,...`. Only the first
selector was scoped to the light theme, so `#wall.wxNNN` matched unconditionally and the LIGHT
wallpaper painted behind white labels in the dark theme. The state was never wrong: `S.settings.theme`
read `dark` and `<html>` had no `light` class while the computed background was the light file.

`tools/check-walls.mjs` now loads all ten walls in both themes at 360, 390 and 1440 and asserts the
resolved file matches the theme, naming the wall and the file when it does not. Any new wall needs a
dark file, a light file and, where a phone variant exists, the phone pair.

## Launcher labels: two lines, a 10px floor, and a re-recorded baseline (2026-12-08, build orion-web-v270)

German and Welsh app names are two to three times the English key, so a fixed-width tile either clipped
them or wrote them over the neighbour. The row is now a floor (`grid-auto-rows:minmax(100px,auto)`), the
tile grows with its label, and the label box takes two lines at the longest word.

The rule for a word that still does not fit, set by the parent and matched to CORTEX: a label wraps at
spaces only, never inside a word; it shrinks in half-pixel steps down to a 10px floor, measured with the
real font; only at that floor does it end in an ellipsis on one line. Measured with the German pack:
412x732 gives 0 mid-word breaks, 1 label at the floor, 1 two-line label; 360x800 gives 0 mid-word breaks,
4 at the floor, 1 two-line label; English at 360 gives 0 and 0. The fitter re-runs on grid, viewport and
language changes.

Because the label box moved, the recorded contrast numbers moved with it, and the gate correctly refused
the deploy on a deliberate geometry change ("System Monitor" 4.31:1 against a recorded 4.57:1). The
baseline was therefore re-recorded at v270 for all ten walls, in two halves via the new `--walls` filter,
which exists because the ten-wall sweep does not fit inside one command window. `--record` now merges its
entries into the existing baseline instead of replacing it, so a half run cannot delete the other half.
The baseline holds 930 measurements across all ten walls at v270, 138 of them under 4.5:1, recorded as
measured and not chased. Any future change to the label box or the tile geometry needs the same re-record.

## Settings: two scrolling columns and one close (2026-12-08, build orion-web-v262)

The sidebar scrolled but nothing constrained it, so its last rows ran under the window edge with no
scrollbar and no hint. Sidebar and card column are now flex children that own their scrolling, each with a
mask fade at the bottom edge that appears only while there is more below it and drops away at the true
end. The header's second close button was removed on the parent's instruction: the window closes from its
traffic lights, and a second x in the content header read as closing the section.

## Chinese Traditional pack: converted from the Simplified translation (2026-12-08, build orion-web-v274)

zh-TW was 223 of 962 values, which is a language people pick and then find a fifth translated. It is now
930. The 707 new values are converted from the Simplified pack with OpenCC's s2twp profile (Simplified to
Traditional, Taiwan phrases), installed as opencc-python-reimplemented so the pass can run again instead
of being a one-time hand edit.

The honest limit, and it belongs where a reader will find it: this is converted text, not hand-written
Traditional Chinese. Character forms and the common Taiwan terms are right (設定, 儲存, 瀏覽器, 解析度,
剪貼簿, 檔案, 網路 rather than 網絡), but the phrasing underneath is the Simplified translator's, so some
sentences read as converted rather than native. Two checks were run on the output before it went near a
pack: 0 placeholder mismatches (every {n}, {p}, {v1} token survives) and 0 brand losses (ORBIT and the
other Latin names stay Latin). When the Simplified pack improves, re-run the same pass.

43 keys remain empty in both Chinese packs: the plural-form keys (pl_*, more, more_settings) and a handful
of strings such as pdf_blocked and s3_awake. They are the next translation job, and they are the same
shape as the rest of the night's work: keys the app asks for that no pack carries.

Follow-on, so nobody tries it: the 43 keys still empty in both Chinese packs are the plural-form family
(pl_cores_one/_other, pl_f_items_*, pl_n_chars_*, pl_ws_windows_*, more, more_settings) plus pdf_blocked
and s3_awake. Plural forms are per-language and cannot be produced by conversion, so they do not belong in
an OpenCC pass: they go through the translation worker with Traditional Chinese's own plural categories.

## The launcher grid must be built by the desktop render (2026-12-08, build orion-web-v279)

A first-run profile had wallpaper and no launcher at all: no tiles, no error in the console. The cause was
ordering. buildHomeGrid() ran at DOMContentLoaded and again at 400ms, but desktop() renders the shell by
setting #desktop's innerHTML to empty and then appending the wall, the widget stack, #wins, the top bar and
the bar, so on a first-run profile the grid was built first and then discarded by that render, and nothing
rebuilt it afterwards because resize and language change never fired. A returning profile happened to build
after the wipe, which is why every returning-user check passed and the defect survived until a fresh
profile was measured.

The fix is that buildHomeGrid() is called inside desktop(), right after buildChrome(), so the grid belongs
to the render that owns #desktop instead of racing it; a small ensure loop rebuilds the grid whenever it is
missing as a second layer. buildHomeGrid now logs on each failure path (no #desktop, empty APPDEF, what
threw), because a total loss of the launcher used to produce no console output at all.

The gate now measures a first-run user: tools/check-walls.mjs asserts at least ten launcher tiles at the
first phone size, in the fresh profile it launches with, before any hook runs. And the lesson that found
this is worth more than the fix: a browser harness that reuses one profile is testing a returning user
only, and the profile that matters most is the one nobody has used yet. Probes now run both cases.

Follow-on: every versioned reference comes from the build id (2026-12-08, build orion-web-v283)

Every ?v= token in index.html is written by tools/stamp-build-orbit.mjs from the build string, and it prints how
many it stamped (21 at the time of writing). This exists because manifest.webmanifest sat at ?v=218 for
about sixty builds: a token that nothing owns drifts, and it drifts silently because nothing reads it. If
you add a versioned reference, write it as ?v=<anything> and let the stamp own the number; do not type one.

The Latin-leak gate is a ratchet (2026-12-08, build orion-web-v283)

tools/check-tree.mjs flags Latin runs inside non-Latin-script packs, whole-token, exempting the shared
latin-exemptions.json list plus ORBIT's own always-Latin names. The backlog was recorded in
tools/latin-leak-baseline.json: those entries may stay, a new one fails the build, and the list prunes
itself as leaks are fixed so it can only tighten. The rule that keeps it honest is the audit's: a token is
exempt only with a reason in the exemptions file, and the _not_exempt words (browser, handle, listing,
directory, online, email, settings) are deliberately not exempt.

Launcher grouped by function, not by system (2026-12-08, build orion-web-v284)

The launcher grid now draws a heading per category and the tiles sit under it: Work, Tools, Media,
System. A tile's category is one word in APP_CAT next to the app registry, so a new app is placed by
adding an entry there rather than editing the grid, and a category with no app is not drawn at all -
an empty heading would claim a group the system does not have. The headings are a shadow-only label,
no plate, like every other launcher label.

Two defects the change exposed, both fixed here rather than shipped around:
- the grid's own scroll-snap treated only tiles as snap points, so the browser snapped the first tile
  to the top on load and scrolled the first heading out of the box (measured: heading at y=25 in a box
  whose top was y=44). The heading is a snap point now.
- the grid's top was a fixed offset from the bar and put the first heading behind the bar's glass on a
  phone (measured: heading top 44, bar bottom 56). The top is measured from the bar's real bottom edge
  at every width now, 10px on a phone and 24px on a desktop.

## Product windows cannot be framed (found 2026-12-08, build orion-web-v317)

`_headers` sets `frame-src 'self'`, so no product window can load its own site in an iframe: the frame
stays blank and `renderProduct`'s 8 s fallback swaps in the card. Two products refuse framing on their
own side as well - `sentrix.aethongroup.workers.dev` and `cortex-datum.pages.dev` send
`X-Frame-Options: SAMEORIGIN`. A product entry that shows its app inside the window needs both sides
changed. Until then `frame:false` with `why_en`/`why_ar` is the honest entry, which is what CORTEX uses.

## /api/chat is a Pages Function, and it does not proxy LUCID (2026-12-08, build orion-web-v317)

LUCID inside the shell had no model: `lucidAnswer` is a rule engine. `functions/api/chat.js` gives the
page a same-origin endpoint, and `connect-src 'self'` in `_headers` already allows that fetch.

Do not point it at `https://lucid-aethon.pages.dev/api/chat`: that project deploys no functions at all
(GET on any `/api/*` returns the app page, POST returns 405), so a proxy there would answer 405 and the
badge would sit on "rule engine" forever. The function calls the free chain LUCID's own web app falls
back to and returns an OpenAI-shaped body.

## A toast lands on a window's title bar (found 2026-12-09, not fixed yet)

The toast lane is the strip across the top of the desktop, and it does not ask whether a window is under
it. A window opened near the top centre (Settings opens at `B.top + 10 + (n % 6) * 28`) has its title bar
in that strip, so a toast fired while it is open covers the window's own title, including the traffic
lights' neighbours. Seen at 1440x900 with the Settings window at y=150 and the boot greeting at y=152.

It is the same trap as the chevron over the installer and the update toast over the welcome screen: a
piece of screen furniture that draws without asking what is already there. The fix belongs in the lane,
not in each window: before placing a toast, ask whether any visible window's title bar intersects the
lane, and drop the toast to the strip below the lowest such window (or queue it, as `toastWhenFree`
already does for the palette).

## The Settings window is a share of the work area, and the fold fades (2026-12-09)

`registerApp({id:'set',hvh:0.90})` makes the window take 90% of the work area at desktop sizes, with
`h` as the floor; the phone keeps its own geometry in `openApp`. At 1440x900 the work area is 598px, so
the window is 538px instead of the old fixed 520, and the performance panel shows four rows where it
used to show three.

The edge of that list cuts a row, and that is left alone on purpose. A row boundary cannot be hit: the
row height depends on the language, on how long the reason string is, on whether the device answered at
all, and on the window size. The Arabic panel lands cleanly where the English one does not, in the same
build. A height tuned to one of those cases is wrong for the others and goes wrong again the first time
a row is added, so the goal itself was wrong, not the arithmetic.

What the edge does instead is fade: `.st3r.fade-b` masks the last 28px of the scroll body, `fade-t` masks
the first 28px once the list is scrolled away from the top, and `st3Fade()` sets those classes from
scrollTop and scrollHeight. The category list gets the same two classes because it has the same cut item.
Percentages, so nothing needs re-tuning after a resize, a language change or a new row. A half-row then
reads as "there is more below" in every case.

Before this, a row-boundary snap was written three times and removed three times, each for a different
measurement error, and none of it shipped: viewport rects taken during the opening scale animation are
short by the scale factor; the list's scroll position clamps when the window changes height, so a
measurement taken before the change does not describe the layout after it; and `offsetTop` walked to the
list does not stop there, because the list is not the rows' offsetParent. Do not start a fourth.

## A fill is checked against the script of the pack, not the name of the language (2026-12-09)

Kurmanji and Sorani both answer to `ku` and share nothing else: Kurmanji is written in Latin letters,
Sorani in Arabic script. A translation sourced for one lands in the other and looks like a translation,
because the key exists, the value is not empty, and no placeholder is missing. The only thing that
catches it is the script. So the rule for every fill is: the value must be written in the script the
pack is written in, not the script that the language code happens to suggest to whoever is reading the
code.

The shell measures it: `tools/check-tree.mjs` flags a Latin token inside a non-Latin pack, reports the
count per pack, and holds each pack to a ceiling in `tools/latin-leak-ceiling.json`. ku's 373 are the
bulk of the fleet's 613, which is exactly the shape the defect takes when a language code is shared:
the numbers cluster in one pack instead of spreading across the fleet.

## A ceiling per pack, and the reason it exists beside it (2026-12-09)

Three counts in this tree can only be trusted if they are told to fall: the language gaps, the
English-identical values (2,055 across 96 packs), and the Latin leaks. A fleet total for any of them
lets one pack carry the problem while the number reads as progress, so each is held per pack, and each
ceiling file opens with the reason it exists so the next person can tell when that reason stops being
true.

The rule in every one of them runs both ways. A pack may not go above its ceiling, and a pack may not
sit below it either: a batch that lands has to bring the ceiling down in the same commit. A ratchet in
one direction is a gate that accepts a gap forever.

## A conflict no source can settle is a file in the repo, not a line in a chat (2026-12-09)

Ninety keys came back from the conflict pass with two plausible translations and nothing to choose
between them: af `s3_p_geo` is Lokalisasie in PRISM and Ligging in CORTEX, and knowing it renders on
the permissions list beside Camera does not tell you which word Afrikaans uses for a permission's
location. Choosing by frequency would be a guess with a number attached.

They live in `tools/lang-conflicts-named.json`, one line each with both options and the product each
came from, because a known issue left in a chat message is the same as unknown in a month. The gate
fails if the list grows past its ceiling, if the ceiling is lowered without the list, or if a line
names a key the pack now carries. Any one a native reader settles lands as a fill and its line leaves
the file.

## A folder's name on screen is translated; its path is not (2026-12-09)

The home folders were English literals in two places at once: the tree really is `/home/<user>/Documents`,
and the list drew that name straight from the path, so an Arabic session showed "Documents" beside
Arabic chrome and it read like a missing translation. It was not. There was no indirection to translate.

Now there is: `dirLabel(nm)` asks the packs for `dir_documents` and falls back to the name, and the row
keeps the real name in `data-n` so clicking it, opening it and every absolute path behind it still
resolve to `/home/<user>/Documents`. The nine labels are keys in `en.json` and hand-written Arabic in
`ar.json`, not a table of literals beside them, because a special-case table becomes the next
English-only surface and nobody notices until a user does.

The two halves are tied by a user-dirs map, written once at first boot as `/home/<user>/.config/user-dirs.dirs`
in the shape xdg uses, and read back if it is already there. That is what makes the label and the path
agree instead of drifting: the label comes from the pack, the path comes from the map, and neither is
derived from the other. The proof is the one that catches the real bug: Arabic shows المستندات, then the
session is switched to English and back through the lock screen's own language control, and the paths
resolve to the same directories throughout. A label that followed the path, or a path that followed the
label, fails that third step and passes the first two.

Dotfiles are also hidden from the list now. A home folder that opens with a Latin `.config` above the
Arabic labels is the same defect wearing a different hat, and no file manager on a finished system shows
its dotfiles by default.

## A ledger that can only shrink fails on a legitimate refresh (2026-12-09)

The gap ceiling is keyed by the size of the reference it was measured against:
`ceiling_by_ref: {"1038": 8601}`. A refresh that changes the key universe is a new key with its own
number, which is the one honest way to raise this ceiling. The same key may only ever come down, and
check-tree fails in both directions.

The reason is the failure mode, not the tidiness: a bigger reference means a bigger gap through no fault
of anyone's work, and a gate that turns red on a correct change is the gate someone switches off. The
escape is explicit and mechanical, so the ratchet keeps its teeth for everything except the one case
where raising it is honest. A reference that grows without a ceiling recorded for it fails the build
with the new size named, which is also how the next person learns the reference moved.

## A category a language has and English does not needs its own keys (2026-12-09)

English has no zero category: Intl.PluralRules('en').select(0) is "other", so "0 items" is right and no
zero string is ever asked for. Arabic does have one, and asks for it. Until now the shell asked and
Arabic answered with its plural word, so an empty Desktop read ٠ عنصر - a number followed by a noun in
a form that number does not take.

The four zero keys (pl_cores_zero, pl_f_items_zero, pl_n_chars_zero, pl_ws_windows_zero) are now in
en.json and in the inline table, and the four Arabic values are gone rather than guessed. The shell
still asks, the pack has nothing, the fallback renders the plural, and the gap ledger counts four
entries against Arabic - so the defect is a number that falls when the words arrive, not a word that
looks settled. The words are the user's to give: Arabic zero is a grammatical decision, and inventing
it would put a plausible string in front of him that he has to notice and correct.

The general rule: a plural category that the source language does not have is invisible to every gate
written in the source language. English cannot show you that the zero form is missing, because English
never renders it. That is why it is counted per pack and printed on every run.

## Two kinds of rig failure, and both look like a defect (2026-12-09)

Measuring a language by setting S.lang in the page and re-rendering shows English for every pack,
because a pack is merged at boot and a runtime switch does not reload it. Measuring it by booting with
?lang=fr shows the pack. The first pass said every pack was broken; it was the rig. Any measurement of
a language has to boot the language, and any measurement of a script has to use a value that could not
already be there - a probe whose token is already in the list tests nothing, and a probe that writes a
100%-Latin value into a pack tests the skip rule, not the ceiling.

## A plural form may be the whole line (2026-12-09)

The standalone count always prefixed the numeral to the pack's noun, with one hardcoded exception for Arabic
and Hebrew at one and two. That shape cannot express a zero form: "no cores", "dim creiddiau" and
"nav logu" are complete negative sentences, and a numeral in front of them reads as machine output.

The counter now follows the rule the sentence counter one function down already uses: a form containing
{n} is the whole line with the number substituted into it, a form without {n} keeps the numeral in
front. It is the same convention, not a second one, and the substituted number goes through numF so an
Arabic sentence keeps Arabic digits.

Nothing in any pack carries {n} today, and that is the point rather than an accident: check-tree holds
the set of whole-line forms against tools/plural-whole-lines.json and fails when a form carries {n}
without being recorded there, or when a recorded one loses it. A {n} changes how every list in the shell
renders that count, so it is a decision with a file behind it, the same way the wanted list cannot grow
past what was opened.

The Arabic and Hebrew one-and-two exception is left exactly where it was. It is the same idea hardcoded,
and collapsing it into the new rule is a behaviour change in a counter every list uses: its own change,
its own proof, not a passenger on this one.

## A whole-line plural form is a key, not a character in a value (2026-12-09)

The first version of this used {n} inside the value: a form carrying it is the whole line. It could not
express the three forms that matter, because none of them contains a number - "Dim creiddiau", "Nav logu"
and "لا توجد عنوية" are complete negative phrases, and inventing a digit placement they do not have puts
us back where we started.

So a whole-line form is a key of its own: pl_<key>_<category>_whole. The counter reads it first and
returns it as written, unless it carries {n}, which is where the number goes when the phrase wants one.
The suffix is the marker: a translator reading lang/cy.json can see what the key is for, nothing has to
be stripped at render time, and no runtime file lookup is involved - the counter has the pack value and
nothing else. check-tree holds every such key to tools/plural-whole-lines.json in both directions.

Proven on the real surface: with ar pl_f_items_zero_whole = "لا توجد عناصر" the count renders as that
sentence with no numeral, while one still reads عنصر واحد and four still reads ٤ عناصر; with cy
pl_f_items_zero_whole = "Dim creiddiau" the zero reads as the sentence while one and four keep their
numerals. Both stand-ins were removed, and the shipped tree carries no such key yet.

## A date in the wrong language is a runtime gap, not a formatting bug (2026-12-09)

A Welsh session showed "Wednesday, December 9" while its lock screen showed Welsh. The shell is doing
the right thing: dtLoc() returns the session language and the date is formatted through Intl with it.
The runtime has no date data for Welsh, so Intl does not fail - it formats in the default locale. This
build's ICU has no data for four pack languages (ht, la, ny, sm), and a trimmed Android WebView has
fewer; a headless browser used for screenshots had neither Welsh nor Maltese.

So check-tree prints the list every run: "date locale unsupported - 4 pack languages ... ht, la, ny, sm".
That number is the work item for formatting dates from pack strings instead of Intl, and it is the only
honest way to give those four a date in their own language. Until then the line says exactly which
languages will read an English date and why, which is more than a screenshot can tell anyone.

The same rule as the rest: a fallback that works silently is indistinguishable from a translation that
never happened, so the fallback gets a count.

## A plural category from the runtime is a category you did not ask for (2026-12-09)

`new Intl.PluralRules(lang).select(n)` does not throw when the runtime has no plural data for a language.
It answers with the default locale's rules, which in this build is English. So a Haitian, Latin, Nyungar
or Samoan count was being decided by English grammar, on screen, in that language, with nothing saying so.
The detector line named those four (and tg, which has data but whose rule the runtime answered for) as
constructors that come back in a different locale than the pack asked for.

The fix is not a bigger ICU. The shell owns the table now: `tools/plural-rules.json` holds CLDR's cardinal
rules per category for the 98 languages the shell ships, generated from the full CLDR source kept beside it
at `tools/cldr-plurals.json`, and `index.html` carries a copy so a category never depends on a fetch at boot.
`pluralCat(lang, n)` evaluates the rule text against n (with i, v, f, e, t, c, so a decimal rule still reads
correctly) and returns the category. A language CLDR has no rule for (ht, la, rw, sm, plus the zh aliases)
has only `other`: that is a fact about the language, not a gap, and inventing a category for it would be
worse than the English fallback this replaces.

check-tree holds the table in four directions, because a table checked only against itself is worth nothing:
every pack language has an entry; every entry equals what the CLDR source regenerates to (so it cannot be
hand-edited); the page's copy equals the file (so the page cannot drift); and the shipped `pluralCat`, run
against CLDR's own example numbers, selects the category CLDR assigns each one - 2,442 numbers across 98
languages, every run. The zero-category question (which languages have a zero form) reads from the same
table now, and its answer is identical to what Intl reported (ar, cy, lv), so the number on that line did
not move.

The Vietnamese case is worth recording: CLDR's current rule gives vi a `one` category for 0 and 1, and this
runtime's ICU does not. The table follows CLDR, not the runtime, which is the whole point of owning it.

## Do not template a slot whose value never varies (2026-12-09)

`lucid_files_one` carries `{v3}`, and the shell only ever renders that key when `c.items.length === 1`, so the
slot can only ever hold one value. A decorative slot is an invitation: 95 packs filled it with the literal "1
Element", which was correct for every render it ever got, and the template check then reported 95 broken packs.
The check was wrong, not the packs - it compares a value to its template and cannot see the code that chooses
the key, so it cannot tell a frozen literal that is right from one that is not.

The rule that prevents it: if a slot can only take one value, write the value. A template earns its slot by
varying. Where a slot does legitimately vary but a pack fills it with a literal, the pair belongs in
`tools/templated-slots-wanted.json`; where the literal is right for every render, it belongs in that file's
`correct_by_construction` list with the call site as its evidence, so the gate stays quiet on correct data.

The other half of this key is deliberate too and is recorded at its call site: `lucid_files_one` puts the count
in `{v3}` and the names in `{v2}`, and `lucid_files_many` has them the other way round, because the singular
sentence reads "with 1 item: a, b" and the plural reads "with 5: a, b".

## The launcher's first open blocks for about 170 ms, and it is show-time work, not the build

Measured on v563, Chrome on a workstation (not the phone), first open after a fresh load, three tries:
1440x900 blocks the main thread 165, 172 and 174 ms, always in two long tasks, worst single task 85 to
100 ms. The same open at 360x740 and 320x568 blocks 0 to 69 ms. The second open of the same session costs
zero, and opening a window costs one task of about 50 ms at 1440 against none at the phone widths.

Three things were tried, and the numbers matter more than the conclusions:

- Pre-building the launcher while the machine is idle - built, one frame to paint, removed - took the mean
  from 170 ms to 133 ms across three fresh loads (153, 68, 178) and left the worst single task unmoved at
  101 ms. Not shipped: inside the noise, and it does not earn its place.
- `will-change: transform, opacity` on the window changed nothing measurable (486 ms to 482 ms of task
  time around an open). `contain: paint` made it worse, 565 ms.
- Removing the backdrop blur made it worse, not better: 486 ms to 554 ms around a window open, 265 ms to
  347 ms around a launcher open. So the blur is not the demonstrated cause, whatever it looks like.

What is established: the long task is attributed by the browser to the window, not to any DOM container;
the script share of the open is 20 to 30 ms of the 170; and the gap scales with the area painted, which is
why the phone widths are clean.

One warning for whoever chases this. The decomposition harness used here - deltas of
`Performance.getMetrics` around an action - disagreed with itself between runs by more than the effect it
was measuring: the same window open reported 35.8 ms of script on one run and 5.3 ms on the next. A
harness that disagrees with itself by more than the effect is broken before it is data. Take a real trace
(categories: devtools.timeline, disabled-by-default-devtools.timeline.frame) rather than metric deltas, and
measure the first open after a fresh load, because the second open of a session is always warm and will
make any change look like it worked.

## An accent-coloured control's contrast is six numbers, and the card behind it moves with the accent

Settings has controls whose ink is the accent (`All sixteen` in Apps is the one measured here), and the card
they sit on is tinted by the same accent, so neither the ink nor the surface is a constant. Measured on v563
in the dark theme, one accent at a time, ink from computed style and the surface sampled inside the box with
the text hidden:

violet 6.39, emerald 9.93, amber 8.92, rose 4.64, azure 8.54, lime 12.01

The floor is 4.64 at rose, which clears 4.5 with 0.14 to spare, so nothing needs changing today. The point is
that a single-accent audit is not an audit: the earlier dark pass ran only at the default accent and would
have missed a failure at any of the other five. Every accent-following control gets swept across all six.

The light theme does not have this shape any more: since v563 that control sets an explicit ink instead of
the accent, and it holds 5.36 to 5.75 across the same six.

Measurement trap, because it produced a false failure here twice: sampling a ring *around* the element picks
up the neighbouring chips and returned 3.68 for violet where the true figure is 6.39. Hide the text
(`-webkit-text-fill-color: transparent` on the element), sample the most common colour inside the element's
own box, take the ink from computed style, and never read ink out of a pixel.

## A sandbox rebuild takes the local vault with it, and the deploy then has no credential

Measured 2026-12-22 at 00:15. The workspace sandbox was rebuilt between runs, the tree at /downloads/work/qs
survived with every commit intact, and /home/sandbox/.vault did not come back. tools/ship.sh reads the Pages
deploy token from /home/sandbox/.vault/cloudflare-pages-token-aethon-pages-deploy-b80b35/password (line 604),
so a ship started after a rebuild fails at the token step with no other symptom. The second route - push to
main, which runs .github/workflows/orion-web-deploy.yml with the repository's own CF_API_TOKEN - is not
available either: gh is not logged in on a fresh sandbox, there is no credential helper, no ~/.git-credentials
and no token in the environment. Read access to the repository works throughout, which makes the failure look
like a permissions problem on the host rather than a missing secret on the machine.

What to do instead: produce `git format-patch <base> --stdout -N` from the branch and hand it to a lane that
holds the repository credential. That path applies the series, merges to main, and the workflow deploys with
the repo's own token.

Do not read a failed ship as "the host refused it". Check for the vault directory first.

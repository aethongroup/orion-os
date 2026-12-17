# How the desktop lists and opens the programs this image ships

The image ships 13 programs already installed and 5 command-line tools. The build writes
one small JSON file per program, and that directory is the whole contract between the
image and the desktop:

    /usr/share/orion/apps.d/<id>.json     the 13 a person opens; the launcher reads these
    /usr/share/orion/tools.d/<id>.json    git, node, python3, java, 7z; the launcher does not

    {"id": "krita", "name_en": "Krita", "name_ar": "كريتا", "exec": "krita", "kind": "app"}

`kind` is the shell's own vocabulary: `app`, `media` and `system` become categories in the
grid, `cmd` puts a row in Tools. `opens` is optional and means the document a program opens
when it launches; nothing in this image opens a document on start, so no entry carries it.
Tools live in `tools.d` because a tile that runs a bare command does nothing a person can
watch happen: git belongs in the terminal, where it works.

Both files are written by `build/make-app-registry.py` from `build/preinstall.json`, at
build time, and the gate refuses the build if an entry names a program the image does not
install or if the chroot hook stopped installing the vendor `.deb` files.

## What the shell does (the vendored shell, byte for byte)

The vendored tree records its release tag, verified source commit, and file hashes in
`usr/share/orion/shell/SHELL-PROVENANCE.json`. The ISO's `SHELL-BUILD.txt` is read
back from the sealed filesystem, including the hash of the actual `index.html`.
Build ID labels a deployed payload; a Git commit is a separate field. When the
content tag cannot be resolved and matched to the page, the ISO can be tested
but the publication workflows refuse it.

Run 50091003373 exposed the difference: its old sidecar described v654 while
the sealed image carried v650. The build had copied the chroot before refreshing
the shell. Commit 85d3dc7 was a separate re-vendor under the same v654 stamp: it
changed the drawn-key input and provenance timestamp, not the deployed index or
Arabic pack. Do not use the stamp alone to identify all vendored files.

The ISO job selects the checked-out shell pin before the build, generates the queried-key
list from that page and its packs, and records their exact input hashes. The pack gate
rejects new missing drawn keys, and the build checks those hashes again before copying.
The scanner is the `tools/keys-audit.mjs` implementation from the web shell (blob
`5a3598682d43e0f366674e429acd9144f8261552`), kept here so the ISO never fetches a key census
from a newer web branch than the page subject to the gate.

- It reads `/usr/share/orion/apps.d` **in its own page filesystem**, not from the disk, and
  merges what it finds beside its built-in apps.
- It skips an entry whose exec is not a file there, whose JSON is broken, whose id collides
  with a built-in app, or which has no name, and keeps the reason in `window.__orionAppsD`.
- It labels a row from its string table by app id, and draws a tile from the entry's icon
  when one is named.
- On Run it posts the id and nothing else:

      POST /api/apps   {"cmd":"launch","app":"krita"}

  and refuses an id containing a slash or starting with a dot before it sends it.

## What the host does (this repo)

`usr/lib/orion/orion_host.py` is the server the shell already talks to, and
`usr/share/orion/shell/orion-shell.py` injects the machine's facts into the page before the
shell starts:

- `GET /api/apps` returns the registry, apps then tools.
- `POST /api/apps` resolves the id against that registry and starts the program. An id the
  image does not ship is a 404; an id with a path in it is a 400. A program whose entry
  names a document gets that document, and only when it is a file that exists. The page
  cannot name a program of its own, or an argument of its own.
- The injected script writes the registry files and the exec paths into the page's
  filesystem, because that is where the shell looks for them; without it the shell finds an
  empty directory and shows nothing, which is what it did on a real machine until now.
- The same script registers each program's English and Arabic name through the shell's own
  `registerStrings`, so the launcher says Krita and كريتا instead of the raw id.

## What is still missing

Per-program icons in the launcher **list**. The list draws `appIcon(id)`, which knows the
built-in apps only, so an installed program gets a generic glyph. The shell already has
`progGlyph(p)`, which draws the entry's own icon when the entry names an SVG, so the gap is
one call in the list renderer, in `aethongroup/orion-web`. Everything else on this page is
in place.

## How to see it without building an ISO

`tools` are not needed for this. Load the vendored shell in a browser, run the same injected
script the host runs (`orion-shell.py`'s `start_script()`), and read
`window.__orionAppsD`: it lists the ids the shell accepted and the reason for each one it
skipped. That is the check that caught the page-filesystem problem before any ISO was built.

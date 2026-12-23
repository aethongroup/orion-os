#!/usr/bin/env python3
"""Put a language line at the top of the disc's own boot menu.

The stick's page speaks 98 languages and the menu a person meets first speaks one. This writes the
menu in the languages the firmware can actually draw, and a row at the top that switches between
them: syslinux loads another config with CONFIG, so each language gets its own copy of the menu the
build just produced, with its own labels.

What it can draw is decided by the bootloader's font, not by us. isolinux's built-in font is code
page 437: Western European letters are in it (e, u, n, c with their marks), Arabic, Hebrew and CJK
are not, and syslinux does no shaping and no bidi - so Arabic in this menu is not a translation
problem, it is a renderer that cannot draw the letters in the order they are read. Arabic stays on
the stick's page and in the installed system, which are browsers and can draw it; the BIOS menu
stays English and says where the choice lives.

Every string is written as the bytes that font has. A character code page 437 lacks is written
without its mark rather than as two mojibake glyphs, and each substitution is printed, so the build
log says which words are plain and why.

usage: python3 build/menu-langs.py BINARY_DIR [--log FILE] [--check]
exit 0 written (or, with --check, the files agree), 1 a label this table does not translate,
exit 3 the menu was not there to read (build/GATES.md).
"""
import argparse
import os
import re
import sys
import unicodedata

LANGS = [
    ("en", "English"),
    ("de", "Deutsch"),
    ("es", "Espa\u00f1ol"),
    ("fr", "Fran\u00e7ais"),
    ("it", "Italiano"),
    ("nl", "Nederlands"),
    ("pt", "Portugu\u00eas"),
]

LABELS = {
    "Run ORBIT - opens the system, nothing is written": {
        "de": "ORBIT starten - \u00f6ffnet das System, schreibt nichts",
        "es": "Ejecutar ORBIT - abre el sistema, no escribe nada",
        "fr": "Lancer ORBIT - ouvre le syst\u00e8me, rien n'est \u00e9crit",
        "it": "Avvia ORBIT - apre il sistema, non scrive nulla",
        "nl": "ORBIT starten - opent het systeem, schrijft niets",
        "pt": "Iniciar ORBIT - abre o sistema, nada \u00e9 escrito",
    },
    "Install ORBIT (erases disk 1 - type orion)": {
        "de": "ORBIT installieren (l\u00f6scht Datentr\u00e4ger 1 - orion)",
        "es": "Instalar ORBIT (borra el disco 1 - escriba orion)",
        "fr": "Installer ORBIT (efface le disque 1 - tapez orion)",
        "it": "Installa ORBIT (cancella disco 1 - digita orion)",
        "nl": "ORBIT installeren (wist schijf 1 - typ orion)",
        "pt": "Instalar ORBIT (apaga o disco 1 - digite orion)",
    },
    "Install ORBIT (asks the questions)": {
        "de": "ORBIT installieren (stellt die Fragen)",
        "es": "Instalar ORBIT (hace las preguntas)",
        "fr": "Installer ORBIT (pose les questions)",
        "it": "Installa ORBIT (fa le domande)",
        "nl": "ORBIT installeren (stelt de vragen)",
        "pt": "Instalar ORBIT (faz as perguntas)",
    },
    "ORBIT safe mode (no desktop, no apps)": {
        "de": "ORBIT abgesicherter Modus (kein Desktop)",
        "es": "ORBIT modo seguro (sin escritorio ni apps)",
        "fr": "ORBIT mode sans \u00e9chec (sans bureau ni applis)",
        "it": "ORBIT modalit\u00e0 provvisoria (senza desktop)",
        "nl": "ORBIT veilige modus (geen bureaublad)",
        "pt": "ORBIT modo de seguran\u00e7a (sem \u00e1rea de trabalho)",
    },
    "ORBIT recovery (state check)": {
        "de": "ORBIT Wiederherstellung (Zustandspr\u00fcfung)",
        "es": "ORBIT recuperaci\u00f3n (revisi\u00f3n del estado)",
        "fr": "ORBIT r\u00e9cup\u00e9ration (v\u00e9rification de l'\u00e9tat)",
        "it": "ORBIT ripristino (controllo dello stato)",
        "nl": "ORBIT herstel (statuscontrole)",
        "pt": "ORBIT recupera\u00e7\u00e3o (verifica\u00e7\u00e3o do estado)",
    },
    "ORBIT check the disk (a partition that is not in use)": {
        "de": "ORBIT Datentr\u00e4ger pr\u00fcfen (unbenutzte Partition)",
        "es": "ORBIT revisar el disco (una partici\u00f3n sin usar)",
        "fr": "ORBIT v\u00e9rifier le disque (partition non utilis\u00e9e)",
        "it": "ORBIT controlla il disco (partizione non in uso)",
        "nl": "ORBIT schijf controleren (ongebruikte partitie)",
        "pt": "ORBIT verificar o disco (uma parti\u00e7\u00e3o n\u00e3o usada)",
    },
    "ORBIT shell (no desktop, a plain terminal)": {
        "de": "ORBIT Shell (kein Desktop, ein einfaches Terminal)",
        "es": "ORBIT consola (sin escritorio, terminal simple)",
        "fr": "ORBIT console (pas de bureau, un terminal simple)",
        "it": "ORBIT terminale (senza desktop, terminale)",
        "nl": "ORBIT shell (geen bureaublad, een gewone terminal)",
        "pt": "ORBIT terminal (sem \u00e1rea de trabalho)",
    },
    "Also on this stick": {
        "de": "Auch auf diesem Stick",
        "es": "Tambi\u00e9n en este stick",
        "fr": "Aussi sur cette cl\u00e9",
        "it": "Anche su questa chiavetta",
        "nl": "Ook op deze stick",
        "pt": "Tamb\u00e9m nesta pen",
    },
    "Memory test (memtest86+)": {
        "de": "Speichertest (memtest86+)",
        "es": "Prueba de memoria (memtest86+)",
        "fr": "Test de m\u00e9moire (memtest86+)",
        "it": "Test della memoria (memtest86+)",
        "nl": "Geheugentest (memtest86+)",
        "pt": "Teste de mem\u00f3ria (memtest86+)",
    },
    "Memory test (memtest86+, serial console 115200)": {
        "de": "Speichertest (memtest86+, seriell 115200)",
        "es": "Prueba de memoria (memtest86+ serie)",
        "fr": "Test de m\u00e9moire (memtest86+ s\u00e9rie 115200)",
        "it": "Test della memoria (memtest86+ seriale)",
        "nl": "Geheugentest (memtest86+ serie 115200)",
        "pt": "Teste de mem\u00f3ria (memtest86+ serial)",
    },
    "ORBIT (fail-safe graphics)": {
        "de": "ORBIT (Grafik ohne Treiber)",
        "es": "ORBIT (gr\u00e1ficos de reserva)",
        "fr": "ORBIT (graphiques de secours)",
        "it": "ORBIT (grafica di riserva)",
        "nl": "ORBIT (veilige grafische modus)",
        "pt": "ORBIT (gr\u00e1ficos de seguran\u00e7a)",
    },
}

STOCK = {
    "Start installer": {
        "de": "Installation starten", "es": "Iniciar instalador", "fr": "D\u00e9marrer l'installateur",
        "it": "Avvia l'installazione", "nl": "Installatie starten", "pt": "Iniciar instalador",
    },
    "Advanced install options": {
        "de": "Erweiterte Installation", "es": "Opciones avanzadas", "fr": "Options avanc\u00e9es",
        "it": "Opzioni avanzate", "nl": "Geavanceerde opties", "pt": "Op\u00e7\u00f5es avan\u00e7adas",
    },
    "Graphical install": {
        "de": "Grafische Installation", "es": "Instalaci\u00f3n gr\u00e1fica", "fr": "Installation graphique",
        "it": "Installazione grafica", "nl": "Grafische installatie", "pt": "Instala\u00e7\u00e3o gr\u00e1fica",
    },
    "Help": {
        "de": "Hilfe", "es": "Ayuda", "fr": "Aide", "it": "Aiuto", "nl": "Hulp", "pt": "Ajuda",
    },
}

LANG_ROW = "^Language / Sprache / Idioma / Langue / Lingua / Taal"
BACK = {
    "de": "Zur\u00fcck zum Men\u00fc auf Englisch",
    "es": "Volver al men\u00fa en ingl\u00e9s",
    "fr": "Retour au menu en anglais",
    "it": "Torna al menu in inglese",
    "nl": "Terug naar het menu in het Engels",
    "pt": "Voltar ao menu em ingl\u00eas",
}
WHERE = "All 98 languages are on the stick's page (ORBIT.html) and in the installed system"


# The font the disc ships (build/make-menu-font.py, loaded by the hook's FONT line) indexes
# glyphs by character code: ASCII at its own values, then Latin-1, then Arabic. So a label is
# written in latin-1 and draws correctly - but only when that font is on the disc. Without it the
# bootloader falls back to its built-in code-page-437 font, where a latin-1 byte draws as some
# other letter entirely, so an accented label is written plain instead.
ENCODING = "latin-1"


def plain(text, code, said, accented=True):
    """The bytes the bootloader's font has, with a plain fallback where it has none."""
    out = []
    for ch in text:
        try:
            if not accented:
                ch.encode("ascii")
            ch.encode(ENCODING)
            out.append(ch)
        except UnicodeEncodeError:
            stripped = "".join(c for c in unicodedata.normalize("NFD", ch)
                                if not unicodedata.combining(c)) or "?"
            said.append("%s: %r is not in the menu font, written as %r" % (code, ch, stripped))
            out.append(stripped)
    return "".join(out)


def labels_of(text):
    return [m.group(1) for m in re.finditer(r"^[ \t]*menu label[ \t]+(.*?)[ \t]*$", text, re.M)]


def label_pattern(english):
    """Match a label with its accelerator caret wherever the caret sits.

    Debian's own installer group puts the caret inside a word - "Start ^installer" - and the
    first version of this substitution allowed it only at the front. The menu-fr2 window (run
    50953350886) photographed the result: every row of the French menu translated except that
    one, which stayed "Start installer" in the middle of a French menu. The caret is a letter
    of the label, so the pattern has to allow it before any character.
    """
    return r"\^?" + r"\^?".join(re.escape(c) for c in english)


def with_caret(matched, translated):
    """Put the accelerator where the English label had it, when the translation reaches."""
    at = matched.find("^")
    if at < 0 or at >= len(translated):
        return translated
    return translated[:at] + "^" + translated[at:]


def retarget(text, mapping):
    """Point the includes at this language's copies of the files that carry the entries."""
    def one(m):
        name = os.path.basename(m.group(2))
        return m.group(1) + mapping.get(name, m.group(2))
    return re.sub(r"^([ \t]*include[ \t]+)(\S+)[ \t]*$", one, text, flags=re.M)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("binary")
    ap.add_argument("--log", default="")
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()

    iso = os.path.join(a.binary, "isolinux")
    paths = {n: os.path.join(iso, n) for n in ("isolinux.cfg", "menu.cfg", "live.cfg")}
    if not os.path.isfile(paths["isolinux.cfg"]) or not os.path.isfile(paths["live.cfg"]):
        print("could not measure: %s or %s is not there" % (paths["isolinux.cfg"], paths["live.cfg"]))
        return 3

    cfg = open(paths["isolinux.cfg"], encoding="utf-8", errors="replace").read()
    menu = open(paths["menu.cfg"], encoding="utf-8", errors="replace").read() if os.path.isfile(paths["menu.cfg"]) else ""
    live = open(paths["live.cfg"], encoding="utf-8", errors="replace").read()

    said = []
    # The disc's own menu font carries Latin-1; the bootloader's built-in one does not.
    font = os.path.join(iso, "orion-menu.psf")
    accented = os.path.isfile(font)
    if not accented:
        said.append("no orion-menu.psf on the disc: the built-in font has no accented letters, "
                    "so the labels are written plain")
    unknown = [l for l in labels_of(live)
               if (l[1:] if l.startswith("^") else l) not in LABELS
               and not l.lstrip("^").startswith(LANG_ROW.lstrip("^"))]
    if unknown:
        print("REFUSED: the menu carries labels this table does not translate:")
        for l in unknown:
            print("  %s" % l)
        print("  Add them to build/menu-langs.py, or the language files would ship a menu that is")
        print("  half English with nothing saying which half.")
        return 1

    files = {}

    # One row at the top of the main menu, so a person who cannot read English sees where to go.
    body = re.sub(r"^label orion-language\n(?:[ \t].*\n)*\n?", "", live, flags=re.M)
    row = ("label orion-language\n\tmenu label %s\n\tconfig /isolinux/langmenu.cfg\n\n"
           % plain(LANG_ROW, "en", said, accented))
    cut = body.index("label ") if "label " in body else len(body)
    files["live.cfg"] = body[:cut] + row + body[cut:]

    for code, name in LANGS:
        if code == "en":
            continue
        t = live
        for english, table in LABELS.items():
            translated = plain(table[code], code, said, accented)
            t = re.sub(r"(^[ \t]*menu label[ \t]+)(%s)([ \t]*$)" % label_pattern(english),
                       lambda m: m.group(1) + with_caret(m.group(2), translated) + m.group(3),
                       t, flags=re.M)
        t = re.sub(r"^label orion-language\n(?:[ \t].*\n)*\n?", "", t, flags=re.M)
        t += ("\nlabel orion-language\n\tmenu label %s\n\tconfig /isolinux/langmenu.cfg\n\n"
              % plain(LANG_ROW, code, said, accented))
        t += ("label orion-lang-back\n\tmenu label %s\n\tconfig /isolinux/isolinux.cfg\n"
              % plain(BACK[code], code, said, accented))
        stock_path = os.path.join(iso, "install-stock.cfg")
        if os.path.isfile(stock_path):
            stock_text = open(stock_path, encoding="utf-8", errors="replace").read()
            stock_original = labels_of(stock_text)
            for english, table in STOCK.items():
                translated = plain(table[code], code, said, accented)
                stock_text = re.sub(r"(^[ \t]*menu label[ \t]+)(%s)([ \t]*$)" % label_pattern(english),
                                    lambda m: m.group(1) + with_caret(m.group(2), translated) + m.group(3),
                                    stock_text, flags=re.M)
            # Carets off before comparing, on both sides. The rows this table has no words for
            # stay in English and are named here; the rows it does have words for must not be
            # among them, and that is the second check - the one the inner-caret bug walked
            # through on run 50953350886, where "Start installer" sat in the middle of a French
            # menu and the first version of this check called the row it had just translated
            # untranslated.
            left = [l for l in stock_original if l.replace("^", "") not in STOCK]
            still = [k for k in STOCK
                     if any(l.replace("^", "") == k for l in labels_of(stock_text))]
            if still:
                said.append("%s: %d label(s) this table translates were left in English: %s"
                            % (code, len(still), "; ".join(still)))
            if left:
                said.append("%s: %d label(s) in Debian's own installer group stay in English: %s"
                            % (code, len(left), "; ".join(left[:6])))
            files["lang-%s-install-stock.cfg" % code] = stock_text
            t = retarget(t, {"install-stock.cfg": "lang-%s-install-stock.cfg" % code})
        files["lang-%s-live.cfg" % code] = t
        if menu:
            files["lang-%s-menu.cfg" % code] = retarget(menu, {"live.cfg": "lang-%s-live.cfg" % code})
            files["lang-%s.cfg" % code] = retarget(cfg, {"menu.cfg": "lang-%s-menu.cfg" % code})
        else:
            files["lang-%s.cfg" % code] = retarget(cfg, {"live.cfg": "lang-%s-live.cfg" % code})

    # The language menu itself: the same header, no entries, one row per language.
    head = re.sub(r"^[ \t]*include[ \t]+\S+[ \t]*$", "", cfg, flags=re.M)
    lines = [head.rstrip("\n"), "", "# the disc's own menu, in the languages the firmware can draw"]
    for code, name in LANGS:
        target = "/isolinux/isolinux.cfg" if code == "en" else "/isolinux/lang-%s.cfg" % code
        lines.append("label orion-lang-%s" % code)
        lines.append("\tmenu label %s" % name)
        lines.append("\tconfig %s" % target)
        lines.append("")
    lines.append("label orion-lang-why")
    lines.append("\tmenu label %s" % WHERE)
    lines.append("\tmenu disable")
    files["langmenu.cfg"] = "\n".join(lines) + "\n"

    written = []
    for name, text in sorted(files.items()):
        data = text.encode(ENCODING, errors="replace")
        path = os.path.join(iso, name)
        if a.check:
            if not os.path.isfile(path) or open(path, "rb").read() != data:
                written.append(name)
        else:
            with open(path, "wb") as fh:
                fh.write(data)

    if a.check:
        if written:
            print("STALE: %d menu files do not match build/menu-langs.py: %s"
                  % (len(written), ", ".join(written)))
            return 1
        print("the menu's %d language files agree with build/menu-langs.py" % len(files))
        return 0

    if a.log:
        with open(a.log, "a") as fh:
            fh.write("menu languages: %d files written (%s)\n" % (len(files), ", ".join(sorted(files))))
            for line in said:
                fh.write("menu languages: %s\n" % line)
    print("menu languages: %d languages, %d labels each, %d substitutions for the font"
          % (len(LANGS), len(LABELS), len(said)))
    return 0


if __name__ == "__main__":
    sys.exit(main())

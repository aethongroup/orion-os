/* Reading the text out of a PDF, in the browser, with nothing added to the page.
 *
 * A person's lecture notes arrive as PDFs, so the notebook has to read them. It reads the text the file
 * actually draws: the page content streams, inflated with the browser's own DecompressionStream, the
 * strings inside the text-showing operators, and each string decoded through the font's own ToUnicode
 * map. That last part is not optional: a PDF from a word processor or a wiki draws text as glyph ids
 * through a subsetted font, so the bytes in the stream are not the letters on the page. Without the map,
 * a real lecture reads as control characters - which is what the first version of this file did, and what
 * its test caught on two real documents.
 *
 * What it still does not do, stated plainly because a citation that points at garbage is worse than a
 * refusal: it does not rebuild text from a font's embedded glyph outlines, so a PDF with no ToUnicode map
 * and no standard encoding - some scans, some exported Arabic - cannot be read. The result carries a
 * verdict and the caller must refuse anything that is not `ok`. A file with no text at all (a scan, a
 * picture of a page) is `no-text`; a text that does not look like language is `unreadable`. The panel
 * says which, in the person's language, instead of indexing nonsense.
 */

const latin1 = (bytes) => {
  let s = '';
  const CH = 8192;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  return s;
};

const utf16be = (hex) => {
  let out = '';
  for (let k = 0; k + 3 < hex.length + 1; k += 4) {
    const unit = parseInt(hex.slice(k, k + 4), 16);
    if (!Number.isFinite(unit)) break;
    out += String.fromCharCode(unit);
  }
  return out;
};

/* Inflate one stream. A PDF's declared /Length can include bytes that are not part of the zlib stream, and
 * then the decompressor reports trailing junk *after* it has already produced the whole stream. Throwing
 * that away would lose a page over a bookkeeping detail, so the chunks are collected as they arrive and
 * the error at the end is only fatal when nothing came out at all. */
async function inflate(bytes) {
  const ds = new DecompressionStream('deflate');
  const writer = ds.writable.getWriter();
  writer.write(bytes).catch(() => {});
  writer.close().catch(() => {});
  const reader = ds.readable.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
    }
  } catch (e) {
    // trailing junk after a complete stream: keep what was produced
  }
  if (!total) throw new Error('stream did not inflate');
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

/* Every `N G obj` in the file with its dictionary text and, when it has one, the bytes of its stream. The
 * declared /Length is used when it is a plain number, because scanning for the keyword can stop early
 * inside binary data; otherwise the keyword is the boundary. */
function objects(raw, bytes) {
  const out = [];
  const re = /(\d+)\s+(\d+)\s+obj\b/g;
  let m;
  while ((m = re.exec(raw))) {
    const num = m[1];
    const bodyStart = m.index + m[0].length;
    const endobj = raw.indexOf('endobj', bodyStart);
    const sIdx = raw.indexOf('stream', bodyStart);
    const hasStream = sIdx >= 0 && (endobj < 0 || sIdx < endobj);
    let dictEnd = hasStream ? sIdx : (endobj < 0 ? raw.length : endobj);
    const dict = raw.slice(bodyStart, dictEnd);
    let stream = null, next = endobj < 0 ? raw.length : endobj + 6;
    let streamStart = 0;
    if (hasStream) {
      let p = sIdx + 6;
      if (raw[p] === '\r') p++;
      if (raw[p] === '\n') p++;
      const lm = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dict);
      let end;
      if (lm && p + parseInt(lm[1], 10) <= bytes.length) end = p + parseInt(lm[1], 10);
      else {
        const e = raw.indexOf('endstream', p);
        end = e < 0 ? bytes.length : e;
      }
      stream = bytes.subarray(p, end);
      streamStart = p;
      next = Math.max(next, end);
    }
    out.push({ num, dict, stream, at: { start: streamStart } });
    re.lastIndex = next;
  }
  /* A stream's /Length is often an indirect reference to another object (`/Length 9 0 R`). Reading only a
   * plain number meant those streams ended at the first `endstream` found in the bytes, which can sit
   * inside the compressed data. The referenced number is resolved here and the stream re-cut from it. */
  const byNum = new Map(out.map((o) => [o.num, o]));
  for (const o of out) {
    if (!o.stream) continue;
    const m2 = /\/Length\s+(\d+)\s+\d+\s+R/.exec(o.dict);
    if (!m2) continue;
    const lenObj = byNum.get(m2[1]);
    if (!lenObj || lenObj.stream) continue;
    const n = parseInt((lenObj.dict.match(/\d+/) || [])[0], 10);
    if (!Number.isFinite(n) || n <= 0) continue;
    const p = o.at.start;
    if (p + n <= bytes.length) o.stream = bytes.subarray(p, p + n);
  }
  return out;
}

/* A PDF from a modern producer keeps most of its objects inside compressed object streams: the page
 * dictionaries, their /Resources, and the font dictionaries that carry the text maps. A scan for `N G obj`
 * sees none of them, so a LaTeX paper came back with no pages and no text at all - not because it has no
 * text, but because everything this reader needed was inside a stream it had not opened.
 *
 * An object stream (`/Type /ObjStm`) holds a header of `objnum offset` pairs and then the objects, one
 * after another. They are dictionaries, never streams, which is all this reader needs from them. */
async function loadObjects(raw, bytes) {
  const top = objects(raw, bytes);
  const extra = [];
  for (const o of top) {
    if (!o.stream || !/\/Type\s*\/ObjStm/.test(o.dict)) continue;
    let data = o.stream;
    if (isFlate(o.dict)) {
      try { data = await inflate(data); } catch (e) { continue; }
    }
    const text = latin1(data);
    const n = parseInt((/\/N\s+(\d+)/.exec(o.dict) || [])[1], 10);
    const first = parseInt((/\/First\s+(\d+)/.exec(o.dict) || [])[1], 10);
    if (!Number.isFinite(n) || !Number.isFinite(first)) continue;
    const header = text.slice(0, first).trim().split(/\s+/).map(Number);
    const pairs = [];
    for (let i = 0; i + 1 < header.length && pairs.length < n; i += 2) pairs.push({ num: header[i], off: header[i + 1] });
    for (let i = 0; i < pairs.length; i++) {
      const start = first + pairs[i].off;
      const end = i + 1 < pairs.length ? first + pairs[i + 1].off : text.length;
      extra.push({ num: String(pairs[i].num), dict: text.slice(start, end), stream: null, compressed: true });
    }
  }
  /* A top-level object wins over a compressed copy of the same number, because it is the one the file's
   * cross-reference table points at. */
  const seen = new Set(top.map((o) => o.num));
  return [...top, ...extra.filter((o) => !seen.has(o.num))];
}

const isImage = (dict) => /\/Subtype\s*\/Image/.test(dict);
const isFlate = (dict) => /\/FlateDecode/.test(dict);
const filterCount = (dict) => {
  const m = /\/Filter\s*(\[[^\]]*\]|\/\w+)/.exec(dict);
  return m ? (m[1].match(/\/\w+/g) || []).length : 0;
};

function refOf(dict, key) {
  const m = new RegExp('/' + key + '\\s+(\\d+)\\s+\\d+\\s+R').exec(dict);
  return m ? m[1] : null;
}

/* A CMap: the font's own table from the codes in the stream to the characters on the page. Two forms
 * matter, `bfchar` for single codes and `bfrange` for a run, and the codespace range says how many bytes
 * one code is (2 for nearly every subsetted font). */
function parseCMap(text) {
  const map = new Map();
  let hexLen = 0;
  const csRe = /begincodespacerange([\s\S]*?)endcodespacerange/g;
  let m;
  while ((m = csRe.exec(text))) {
    for (const h of m[1].match(/<([0-9A-Fa-f]+)>/g) || []) hexLen = Math.max(hexLen, h.length - 2);
  }
  const charRe = /beginbfchar([\s\S]*?)endbfchar/g;
  while ((m = charRe.exec(text))) {
    const pairs = m[1].match(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g) || [];
    for (const p of pairs) {
      const g = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/.exec(p);
      map.set(parseInt(g[1], 16), utf16be(g[2]));
      hexLen = Math.max(hexLen, g[1].length);
    }
  }
  const rangeRe = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((m = rangeRe.exec(text))) {
    const body = m[1];
    const itemRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]+)>|\[([^\]]*)\])/g;
    let r;
    while ((r = itemRe.exec(body))) {
      const lo = parseInt(r[1], 16), hi = parseInt(r[2], 16);
      hexLen = Math.max(hexLen, r[1].length);
      if (hi - lo > 65535) continue;
      if (r[3]) {
        const base = r[3];
        const head = utf16be(base.slice(0, base.length - 4));
        let last = parseInt(base.slice(-4), 16);
        for (let c = lo; c <= hi; c++) map.set(c, head + String.fromCharCode(last++));
      } else {
        const items = (r[4].match(/<([0-9A-Fa-f]+)>/g) || []).map((h) => h.slice(1, -1));
        for (let c = lo, k = 0; c <= hi && k < items.length; c++, k++) map.set(c, utf16be(items[k]));
      }
    }
  }
  /* The codespace and every bf entry are hex, two hex digits to a byte, so the code width is half the
   * longest source. Reading the hex length as the width was the first version's bug: it asked for four
   * bytes per code on an Identity-H font whose codes are two, and every string came back as replacement
   * characters. */
  return { map, codeLen: Math.max(1, Math.round((hexLen || 2) / 2)) };
}

const WIN_ANSI_EXTRA = { 0x91: '\u2018', 0x92: '\u2019', 0x93: '\u201c', 0x94: '\u201d', 0x95: '\u2022', 0x96: '\u2013', 0x97: '\u2014', 0x85: '\u2026' };

/* One string of a content stream in the characters a reader would see. With a CMap, the bytes are codes
 * of a fixed width; without one, they are single bytes of a Latin encoding, which is right for the many
 * PDFs that draw plain text through a base font. */
function decodeString(bytesStr, font) {
  if (font && font.needsMap && !font.map.size) {
    /* A composite font that names its own encoding and ships no ToUnicode map draws glyph ids. Those bytes
     * are not letters, whatever they look like, so they are counted as undecodable rather than shown. This
     * is the case that has to reach the person as "I could not read this file": indexing the ids as if they
     * were words would produce citations nobody can check. */
    const n = font.codeLen || 2;
    const codes = Math.ceil(bytesStr.length / n);
    return { text: '', unknown: codes, codes };
  }
  if (font && font.map.size) {
    const n = font.codeLen;
    let out = '', unknown = 0, codes = 0;
    for (let i = 0; i + n <= bytesStr.length; i += n) {
      codes++;
      let code = 0;
      for (let k = 0; k < n; k++) code = (code << 8) | (bytesStr.charCodeAt(i + k) & 0xff);
      const s = font.map.get(code);
      if (s != null) out += s;
      else { unknown++; out += '\ufffd'; }
    }
    return { text: out, unknown, codes };
  }
  let out = '';
  for (let i = 0; i < bytesStr.length; i++) {
    const c = bytesStr.charCodeAt(i) & 0xff;
    out += WIN_ANSI_EXTRA[c] || String.fromCharCode(c);
  }
  return { text: out, unknown: 0, codes: bytesStr.length };
}

/* One literal string, `( ... )`, with PDF's escapes. Nested parentheses are legal and do occur. */
function readLiteral(s, i) {
  let depth = 0, out = '';
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (c === '\\') {
      const n = s[j + 1];
      if (n === 'n') { out += '\n'; j++; }
      else if (n === 'r') { out += '\r'; j++; }
      else if (n === 't') { out += '\t'; j++; }
      else if (n === 'b') { out += '\b'; j++; }
      else if (n === 'f') { out += '\f'; j++; }
      else if (n === '\n') { j++; }
      else if (n === '\r') { j += s[j + 2] === '\n' ? 2 : 1; }
      else if (n >= '0' && n <= '7') {
        let oct = '';
        let k = j + 1;
        while (k < s.length && oct.length < 3 && s[k] >= '0' && s[k] <= '7') { oct += s[k]; k++; }
        out += String.fromCharCode(parseInt(oct, 8) & 0xff);
        j = k - 1;
      } else if (n != null) { out += n; j++; }
      continue;
    }
    if (c === '(') { depth++; if (depth > 1) out += c; continue; }
    if (c === ')') { depth--; if (depth === 0) return { text: out, next: j + 1 }; out += c; continue; }
    out += c;
  }
  return { text: out, next: s.length };
}

function readHex(s, i) {
  const e = s.indexOf('>', i);
  const body = (e < 0 ? s.slice(i) : s.slice(i, e)).replace(/[^0-9A-Fa-f]/g, '');
  let out = '';
  for (let k = 0; k + 1 < body.length; k += 2) out += String.fromCharCode(parseInt(body.slice(k, k + 2), 16));
  return { text: out, next: e < 0 ? s.length : e + 1 };
}

function fontWidths(dict) {
  const first = /\/FirstChar\s+(\d+)/.exec(dict);
  const w = /\/Widths\s*\[([^\]]*)\]/.exec(dict);
  const dw = /\/DW\s+(\d+)/.exec(dict);
  const out = { dw: dw ? parseInt(dw[1], 10) : 1000 };
  if (first && w) {
    out.firstChar = parseInt(first[1], 10);
    out.widths = (w[1].match(/-?[\d.]+/g) || []).map(Number);
  }
  return out;
}

/* How wide one string is, in thousandths of an em, from the font's own /Widths.
 *
 * This is what puts a word space back. A TJ array draws a word by placing its pieces one after another and
 * leaving the gap out of the text: without the advance, every piece sat at the same x, no gap was ever
 * measured, and a whole paper came out with the words glued together ("Providedproperattribution"). A CID
 * font that gives no widths falls back to a full em, which is wrong by a little and never by a line. */
function widthOf(raw, font) {
  if (!font) return raw.length * 500;
  const n = font.codeLen || 1;
  let total = 0;
  for (let i = 0; i + n <= raw.length; i += n) {
    let code = 0;
    for (let k = 0; k < n; k++) code = (code << 8) | (raw.charCodeAt(i + k) & 0xff);
    if (font.widths && code >= font.firstChar && code - font.firstChar < font.widths.length) {
      total += font.widths[code - font.firstChar];
    } else {
      total += font.dw || 1000;
    }
  }
  return total;
}

/* The words a content stream draws.
 *
 * A line break is not an operator in a PDF: it is a change in the text position. Many producers put
 * every glyph at its own position with `Td` or `Tm`, so treating a positioning operator as a line break
 * turned one paragraph into one character per line - which is what the first version of this did on a
 * real article. So the text matrix's y is tracked, and a new line is drawn only when the y actually
 * moves. A move along the same y is a word gap. A TJ array's numbers are kerning in thousandths of an
 * em, and a large negative one is a word space the file never encoded as one.
 */
function textFromContent(content, fonts) {
  const parts = [];
  let font = null;
  let lastName = null;
  let operands = [];
  let curX = 0, curY = 0, leading = 0, fontSize = 12;
  let lastY = null, lastX = null;
  let unknown = 0, codes = 0;

  const items = [];
  const show = (raw) => {
    const advance = widthOf(raw, font) / 1000 * fontSize;
    const d = decodeString(raw, font);
    unknown += d.unknown;
    codes += d.codes || 0;
    if (d.text) items.push({ x: curX, y: curY, size: fontSize, text: d.text, advance });
    curX += advance;
  };

  const s = content;
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '(' || (c === '<' && s[i + 1] !== '<')) {
      const r = c === '(' ? readLiteral(s, i) : readHex(s, i);
      /* A string inside a TJ array belongs to the array, in the order it appears among the kerning
       * numbers. Pushing it onto the operand stack instead left every array drawn as nothing: a LaTeX
       * paper's whole body is TJ arrays, and only its page stamp (a plain Tj) came through. */
      const top = operands[operands.length - 1];
      const item = { str: r.text };
      if (top && top.arr) top.arr.push(item);
      else operands.push(item);
      i = r.next;
      continue;
    }
    if (c === '[') { operands.push({ arr: [] }); i++; continue; }
    if (c === ']') {
      const top = operands[operands.length - 1];
      if (top && !top.arr) operands.push({ arr: [] });
      i++;
      continue;
    }
    if (c === '/') {
      const m = /^\/([^\s\/\[\]<>()]+)/.exec(s.slice(i, i + 80));
      lastName = m ? m[1] : null;
      operands.push({ name: lastName });
      i += m ? m[0].length : 1;
      continue;
    }
    if (/[0-9.+-]/.test(c)) {
      const m = /^[+-]?[\d.]+/.exec(s.slice(i, i + 24));
      if (m) {
        const v = parseFloat(m[0]);
        const top = operands[operands.length - 1];
        if (top && top.arr) top.arr.push({ num: v });
        else operands.push({ num: v });
        i += m[0].length;
        continue;
      }
    }
    if (/[A-Za-z'"*]/.test(c)) {
      const m = /^[A-Za-z*'"]+/.exec(s.slice(i, i + 8));
      const op = m[0];
      const nums = operands.filter((o) => o.num != null).map((o) => o.num);
      const strings = operands.filter((o) => o.str != null).map((o) => o.str);
      const arr = operands.find((o) => o.arr);
      if (op === 'Tf') {
        font = (fonts && lastName && fonts.get(lastName)) || null;
        if (nums.length) fontSize = Math.abs(nums[nums.length - 1]) || 12;
      }
      else if (op === 'Tm' && nums.length >= 6) { curX = nums[nums.length - 2]; curY = nums[nums.length - 1]; }
      else if ((op === 'Td' || op === 'TD') && nums.length >= 2) {
        curX += nums[nums.length - 2]; curY += nums[nums.length - 1];
        if (op === 'TD') leading = -nums[nums.length - 1];
      } else if (op === 'T*') { curY -= leading; }
      else if (op === 'TL' && nums.length) { leading = nums[nums.length - 1]; }
      else if (op === 'BT') { curX = 0; curY = 0; lastY = null; lastX = null; }
      else if (op === 'Tj' || op === 'TJ' || op === "'" || op === '"') {
        if (op === "'" || op === '"') { curY -= leading; }
        if (op === 'TJ' && arr) {
          for (const item of arr.arr) {
            if (item.str != null) show(item.str);
            else if (item.num != null) {
              if (item.num <= -200) {
                const tail = parts.length ? parts[parts.length - 1] : '';
                if (tail && !/\s$/.test(tail)) parts.push(' ');
              }
              curX += -item.num / 1000 * 12;
            }
          }
        } else if (strings.length) {
          show(strings[strings.length - 1]);
        }
      }
      operands = [];
      i += op.length;
      continue;
    }
    i++;
  }
  return { text: joinItems(items), unknown, codes };
}

/* Putting the drawn strings back into lines.
 *
 * Whether a space was drawn or implied cannot be decided from one gap: a producer that positions every
 * glyph separately makes a letter advance and a word gap the same kind of jump, and a fixed threshold put
 * a space inside words ("S chem atic") on the first real article this read. So the advances on a line are
 * measured first, and a gap is a word gap when it is well above the line's own typical advance. A space
 * the file did draw is kept as it is. */
function joinItems(items) {
  if (!items.length) return '';
  const lines = [];
  const isMark = (t) => /^\p{M}+$/u.test(t);
  for (const it of items) {
    const last = lines[lines.length - 1];
    /* A mark is drawn at its own position but belongs to the letter before it, so it is glued on instead of
     * starting a line. Otherwise a harakah became a line of its own in the middle of a word. */
    if (last && isMark(it.text)) { last.items[last.items.length - 1].text += it.text; continue; }
    /* Two glyphs are on the same line when their baselines are close relative to the font size. A fixed
     * half-point tolerance broke an Arabic page into one line per glyph, because a mark sits a little above
     * or below the baseline and every fragment was then reversed on its own. */
    const tol = Math.max(0.5, 0.3 * (it.size || 12));
    if (last && Math.abs(last.y - it.y) <= tol) last.items.push(it);
    else lines.push({ y: it.y, items: [it] });
  }
  const out = [];
  for (const line of lines) {
    /* A word space is normally drawn as a space glyph, and the line's own text says so. A position-based
     * guess on top of that put spaces inside words, so it is only used for a line that carries no space
     * character at all - which is how a producer that positions every word instead of every letter looks. */
    const hasSpace = line.items.some((it) => /\s/.test(it.text));
    let text = '';
    for (let i = 0; i < line.items.length; i++) {
      const it = line.items[i];
      if (!hasSpace && i > 0) {
        /* The gap is what is left between where the previous string ENDED and where this one starts. A
         * word space is about a quarter of an em; kerning is nothing. Measuring from the previous string's
         * start instead counted the string's own width as a gap and glued whole papers together. */
        const prev = line.items[i - 1];
        const gap = it.x - (prev.x + (prev.advance || 0));
        if (gap > 0.22 * (it.size || 12) && !/\s$/.test(text) && !/^\s/.test(it.text)) text += ' ';
      }
      text += it.text;
    }
    out.push(text.replace(/[ \t]{2,}/g, ' ').trim());
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/* Was this page drawn right to left in visual order, or in the order a person reads?
 *
 * Both look identical on the page, so the answer has to come from the text itself. A print-to-PDF of an
 * Arabic page (a wiki export, a browser's save-to-PDF) keeps the glyphs in visual order, which means every
 * word is written backwards. The reliable signal is the definite article: in Arabic as it is written, a
 * large share of words begin with ال, and in a reversed page that same share ends with it. A page is taken
 * as visual order when words ending in ال clearly outnumber words beginning with it.
 *
 * Positional presentation forms are checked first, because when a font keeps them the answer is exact: a
 * word in logical order starts with an initial or isolated form and ends with a final one, and a reversed
 * word does the opposite.
 */
/* Which Arabic presentation forms are final and which are initial, from the Unicode character names,
 * so the classification is not a guess. */
const FINAL_FORMS = new Set('\\uFB51\\uFB53\\uFB57\\uFB5B\\uFB5F\\uFB63\\uFB67\\uFB6B\\uFB6F\\uFB73\\uFB77\\uFB7B\\uFB7F\\uFB83\\uFB85\\uFB87\\uFB89\\uFB8B\\uFB8D\\uFB8F\\uFB93\\uFB97\\uFB9B\\uFB9F\\uFBA1\\uFBA5\\uFBA7\\uFBAB\\uFBAF\\uFBB1\\uFBD4\\uFBD8\\uFBDA\\uFBDC\\uFBDF\\uFBE1\\uFBE3\\uFBE5\\uFBEB\\uFBED\\uFBEF\\uFBF1\\uFBF3\\uFBF5\\uFBF7\\uFBFA\\uFBFD\\uFC64\\uFC65\\uFC66\\uFC67\\uFC68\\uFC69\\uFC6A\\uFC6B\\uFC6C\\uFC6D\\uFC6E\\uFC6F\\uFC70\\uFC71\\uFC72\\uFC73\\uFC74\\uFC75\\uFC76\\uFC77\\uFC78\\uFC79\\uFC7A\\uFC7B\\uFC7C\\uFC7D\\uFC7E\\uFC7F\\uFC80\\uFC81\\uFC82\\uFC83\\uFC84\\uFC85\\uFC86\\uFC87\\uFC88\\uFC89\\uFC8A\\uFC8B\\uFC8C\\uFC8D\\uFC8E\\uFC8F\\uFC90\\uFC91\\uFC92\\uFC93\\uFC94\\uFC95\\uFC96\\uFD11\\uFD12\\uFD13\\uFD14\\uFD15\\uFD16\\uFD17\\uFD18\\uFD19\\uFD1A\\uFD1B\\uFD1C\\uFD1D\\uFD1E\\uFD1F\\uFD20\\uFD21\\uFD22\\uFD23\\uFD24\\uFD25\\uFD26\\uFD27\\uFD28\\uFD29\\uFD2A\\uFD2B\\uFD2C\\uFD3C\\uFD51\\uFD58\\uFD5A\\uFD5B\\uFD5E\\uFD5F\\uFD62\\uFD64\\uFD66\\uFD67\\uFD69\\uFD6A\\uFD6C\\uFD6E\\uFD6F\\uFD71\\uFD74\\uFD75\\uFD76\\uFD78\\uFD79\\uFD7A\\uFD7B\\uFD7C\\uFD7E\\uFD7F\\uFD80\\uFD81\\uFD82\\uFD84\\uFD85\\uFD87\\uFD8B\\uFD96\\uFD97\\uFD99\\uFD9A\\uFD9B\\uFD9C\\uFD9E\\uFD9F\\uFDA0\\uFDA1\\uFDA2\\uFDA3\\uFDA4\\uFDA5\\uFDA6\\uFDA7\\uFDA8\\uFDA9\\uFDAA\\uFDAB\\uFDAC\\uFDAD\\uFDAE\\uFDAF\\uFDB0\\uFDB1\\uFDB2\\uFDB3\\uFDB6\\uFDB7\\uFDB9\\uFDBB\\uFDBC\\uFDBD\\uFDBE\\uFDBF\\uFDC0\\uFDC1\\uFDC2\\uFDC6\\uFDC7\\uFE82\\uFE84\\uFE86\\uFE88\\uFE8A\\uFE8E\\uFE90\\uFE94\\uFE96\\uFE9A\\uFE9E\\uFEA2\\uFEA6\\uFEAA\\uFEAC\\uFEAE\\uFEB0\\uFEB2\\uFEB6\\uFEBA\\uFEBE\\uFEC2\\uFEC6\\uFECA\\uFECE\\uFED2\\uFED6\\uFEDA\\uFEDE\\uFEE2\\uFEE6\\uFEEA\\uFEEE\\uFEF0\\uFEF2\\uFEF6\\uFEF8\\uFEFA\\uFEFC');
const INITIAL_FORMS = new Set('\\uFB54\\uFB58\\uFB5C\\uFB60\\uFB64\\uFB68\\uFB6C\\uFB70\\uFB74\\uFB78\\uFB7C\\uFB80\\uFB90\\uFB94\\uFB98\\uFB9C\\uFBA2\\uFBA8\\uFBAC\\uFBD5\\uFBE6\\uFBE8\\uFBF8\\uFBFB\\uFBFE\\uFC97\\uFC98\\uFC99\\uFC9A\\uFC9B\\uFC9C\\uFC9D\\uFC9E\\uFC9F\\uFCA0\\uFCA1\\uFCA2\\uFCA3\\uFCA4\\uFCA5\\uFCA6\\uFCA7\\uFCA8\\uFCA9\\uFCAA\\uFCAB\\uFCAC\\uFCAD\\uFCAE\\uFCAF\\uFCB0\\uFCB1\\uFCB2\\uFCB3\\uFCB4\\uFCB5\\uFCB6\\uFCB7\\uFCB8\\uFCB9\\uFCBA\\uFCBB\\uFCBC\\uFCBD\\uFCBE\\uFCBF\\uFCC0\\uFCC1\\uFCC2\\uFCC3\\uFCC4\\uFCC5\\uFCC6\\uFCC7\\uFCC8\\uFCC9\\uFCCA\\uFCCB\\uFCCC\\uFCCD\\uFCCE\\uFCCF\\uFCD0\\uFCD1\\uFCD2\\uFCD3\\uFCD4\\uFCD5\\uFCD6\\uFCD7\\uFCD8\\uFCD9\\uFCDA\\uFCDB\\uFCDC\\uFCDD\\uFCDE\\uFD2D\\uFD2E\\uFD2F\\uFD30\\uFD31\\uFD32\\uFD33\\uFD50\\uFD52\\uFD53\\uFD54\\uFD55\\uFD56\\uFD57\\uFD59\\uFD5C\\uFD5D\\uFD60\\uFD61\\uFD63\\uFD65\\uFD68\\uFD6B\\uFD6D\\uFD70\\uFD72\\uFD73\\uFD77\\uFD7D\\uFD83\\uFD86\\uFD88\\uFD89\\uFD8A\\uFD8C\\uFD8D\\uFD8E\\uFD8F\\uFD92\\uFD93\\uFD94\\uFD95\\uFD98\\uFD9D\\uFDB4\\uFDB5\\uFDB8\\uFDBA\\uFDC3\\uFDC4\\uFDC5\\uFE8B\\uFE91\\uFE97\\uFE9B\\uFE9F\\uFEA3\\uFEA7\\uFEB3\\uFEB7\\uFEBB\\uFEBF\\uFEC3\\uFEC7\\uFECB\\uFECF\\uFED3\\uFED7\\uFEDB\\uFEDF\\uFEE3\\uFEE7\\uFEEB\\uFEF3');
const MARKS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const ARABIC = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;

function visualOrder(text) {
  const toks = String(text || '').split(/\s+/).map((t) => t.replace(MARKS, '')).filter((t) => ARABIC.test(t));
  if (!toks.length) return false;
  let forms = 0, starts = 0, ends = 0;
  for (const tok of toks) {
    const chars = [...tok];
    if (FINAL_FORMS.has(chars[0])) forms++;
    else if (INITIAL_FORMS.has(chars[0])) forms--;
    if (INITIAL_FORMS.has(chars[chars.length - 1])) forms++;
    else if (FINAL_FORMS.has(chars[chars.length - 1])) forms--;
    if (chars.length >= 3 && chars[0] === '\u0627' && chars[1] === '\u0644') starts++;
    if (chars.length >= 3 && chars[chars.length - 2] === '\u0627' && chars[chars.length - 1] === '\u0644') ends++;
  }
  if (forms !== 0) return forms > 0;
  return ends > starts * 1.5 && ends >= 3;
}

/* Reversing a line keeps each mark with the letter it belongs to, and keeps a Latin word or a number
 * together: turning a visual-order Arabic line around character by character reversed the English gloss
 * inside it ("sisehtnysotohP"), which a person would see as a typo the notebook made. So a run of Latin
 * letters, digits and the punctuation between them is one unit that moves but does not turn. */
function reverseClusters(line) {
  const clusters = [];
  let latin = '';
  const flush = () => { if (latin) { clusters.push({ text: latin }); latin = ''; } };
  for (const ch of line) {
    if (/\p{M}/u.test(ch) && clusters.length) {
      const last = clusters[clusters.length - 1];
      last.text += ch;
      continue;
    }
    if (/[A-Za-z0-9]/.test(ch) || (latin && /[.,:;!?'"()\[\]\/%-]/.test(ch))) { latin += ch; continue; }
    flush();
    clusters.push({ text: ch });
  }
  flush();
  return clusters.reverse().map((c) => c.text).join('');
}

/* Turn a page's lines the right way round when they were drawn in visual order, then fold the
 * presentation forms to the letters they stand for, so a citation quotes the words on the page and a
 * search can match them. A ligature such as lam-alef is unfolded by the same NFKC pass. */
export function readingOrder(text, forceVisual) {
  const clean = String(text || '').replace(/[\u0000-\u0008\u000B\u000E-\u001F]/g, '');
  /* The direction is a property of the document, not of a page: a short page can carry too few words for
   * the article test to see, and deciding per page turned some pages of one file around and left others.
   * So a caller that has the whole document passes its verdict in, and only a caller with one piece of
   * text asks for it here. */
  const visual = typeof forceVisual === 'boolean' ? forceVisual : visualOrder(clean);
  const lines = clean.split('\n').map((line) => (visual && ARABIC.test(line) ? reverseClusters(line) : line));
  return lines.join('\n').normalize('NFKC');
}

export { visualOrder };

/* Is this the language of a page, or the wreckage of an encoding this reader could not apply? Letters,
 * marks, spaces, digits and punctuation should dominate. Anything under half letters is not something to
 * cite, and a text full of replacement characters means the map was missing. */
function verdict(text) {
  const t = String(text || '');
  /* A page with a handful of letters is a page with no text worth citing - a page number, a stamp, a
   * stray label. The bar is low on purpose: a short note is still a document, and calling one no-text
   * would refuse a file that has words in it. */
  if (t.replace(/\s/g, '').length < 12) return 'no-text';
  let letters = 0, bad = 0;
  for (const ch of t) {
    const cp = ch.codePointAt(0);
    if (cp === 0xfffd) { bad++; continue; }
    if (cp >= 0xe000 && cp <= 0xf8ff) { bad++; continue; }
    if (/\p{L}|\p{M}/u.test(ch)) letters++;
    else if (!/\s|\p{N}|\p{P}|\p{S}/u.test(ch)) bad++;
  }
  const solid = t.replace(/\s/g, '').length;
  if (letters / solid < 0.5) return 'unreadable';
  if (bad / solid > 0.02) return 'unreadable';
  return 'ok';
}

/* bytes -> { verdict, text, pages, streams, reason }
 * `verdict` is the only thing a caller needs to respect: 'ok', 'no-text' (a scan or a picture) or
 * 'unreadable' (text drawn through an encoding this reader could not decode). */
export async function pdfToText(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const raw = latin1(u8);
  if (!raw.startsWith('%PDF')) return { verdict: 'not-pdf', text: '', pages: 0, streams: 0, reason: 'not-pdf' };
  const objs = await loadObjects(raw, u8);
  const byNum = new Map(objs.map((o) => [o.num, o]));

  /* Inflate every CMap up front, so the page plan below can be synchronous. */
  const cmaps = new Map();
  for (const o of objs) {
    const tu = refOf(o.dict, 'ToUnicode');
    if (!tu) continue;
    const t = byNum.get(tu);
    if (!t || !t.stream) continue;
    let b = t.stream;
    if (isFlate(t.dict)) {
      try { b = await inflate(b); } catch (e) { continue; }
    }
    cmaps.set(tu, parseCMap(latin1(b)));
  }

  const resolve = (dict) => {
    const r = refOf(dict, 'Resources');
    return r && byNum.get(r) ? byNum.get(r).dict : dict;
  };
  const pages = objs.filter((o) => /\/Type\s*\/Page(?![s\w])/.test(o.dict));
  const plan = [];
  for (const page of pages) {
    const res = resolve(page.dict);
    const fonts = new Map();
    const fm = /\/Font\s*(<<[\s\S]*?>>|\d+\s+\d+\s+R)/.exec(res);
    if (fm) {
      const fontDict = fm[1].startsWith('<<') ? fm[1] : ((byNum.get(/^(\d+)/.exec(fm[1])[1]) || {}).dict || '');
      const fr = /([A-Za-z0-9_.+-]+)\s+(\d+)\s+\d+\s+R/g;
      let f;
      while ((f = fr.exec(fontDict))) {
        const fo = byNum.get(f[2]);
        if (!fo) continue;
        const widths = fontWidths(fo.dict);
        const tu = refOf(fo.dict, 'ToUnicode');
        if (tu && cmaps.has(tu)) { fonts.set(f[1], { ...cmaps.get(tu), ...widths }); continue; }
        /* No map: if the font names its own encoding the bytes are glyph ids and cannot be read; if it is a
         * simple font the bytes are characters in a Latin encoding and can be. */
        if (/\/Subtype\s*\/Type0/.test(fo.dict)) {
          fonts.set(f[1], { map: new Map(), codeLen: /Identity-[HV]/.test(fo.dict) ? 2 : 1, needsMap: true, ...widths });
        } else if (widths.widths) {
          fonts.set(f[1], { map: new Map(), codeLen: 1, ...widths });
        }
      }
    }
    const cm = /\/Contents\s*(\[[^\]]*\]|\d+\s+\d+\s+R)/.exec(page.dict);
    const refs = cm ? (cm[1].match(/\d+(?=\s+\d+\s+R)/g) || []) : [];
    const streams = refs.map((r) => byNum.get(r)).filter((o) => o && !isImage(o.dict));
    plan.push({ fonts, streams });
  }
  if (!plan.length) {
    const streams = objs.filter((o) => !isImage(o.dict) && filterCount(o.dict) <= 1 && o.stream);
    plan.push({ fonts: new Map(), streams });
  }

  const pageTexts = [];
  let used = 0, unknown = 0, codes = 0;
  for (const p of plan) {
    const pieces = [];
    for (const o of p.streams) {
      let data = o.stream;
      if (isFlate(o.dict)) {
        try { data = await inflate(data); } catch (e) { continue; }
      } else if (filterCount(o.dict) > 1) {
        continue; // a filter chain this reader does not undo would produce noise, not text
      }
      const r = textFromContent(latin1(data), p.fonts);
      unknown += r.unknown;
      codes += r.codes || 0;
      used++;
      if (r.text) pieces.push(r.text);
    }
    if (pieces.length) pageTexts.push(pieces.join('\n'));
  }

  /* Where each page sits in the text that comes back, so a citation can name the page a person would turn
   * to. The ranges are measured on the text as it is returned, after the reading-order pass, because that
   * pass is where the characters are folded. */
  const visual = visualOrder(pageTexts.join('\n'));
  const ordered = pageTexts.map((t) => readingOrder(t, visual));
  const pageRanges = [];
  let at = 0;
  for (let i = 0; i < ordered.length; i++) {
    if (i) at += 2; // the join below
    pageRanges.push({ page: i + 1, start: at, end: at + ordered[i].length });
    at += ordered[i].length;
  }
  const text = ordered.join('\n\n');
  const v = codes && unknown / codes > 0.2 ? 'unreadable' : verdict(text);
  return {
    verdict: v,
    text: v === 'ok' ? text : '',
    rawText: text,
    pages: pageTexts.length,
    pageRanges,
    streams: used,
    unknownCodes: unknown,
    codes,
    reason: v === 'ok' ? null : v,
  };
}

export { textFromContent, verdict, parseCMap };

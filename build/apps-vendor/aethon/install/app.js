/* THE MARK IS A FILE, AND IT WAS COMING FROM A FIELD NOTHING FILLS. i.src = p.icon left src undefined for
   every product - install/versions.json and /api/install/rows carry no icon field - so three cards drew an
   empty box with a border, which is exactly what an img with no source looks like. The marks are these files,
   chosen by the lane that ships them: IDENT and SENTRIX are one app and take the same transparent ribbon
   master (sha256 1d683926...b0a0), PRISM takes prism-icon-v5, LUCID lucid-icon-v2, REDLINE the 256 master it
   has (e6da3d0e...a647; its accepted 512 lives in a repo this site cannot read), and EON the cyan drawing its
   own app draws. The datum mark is the fallback only where a product has no mark at all. */
/* (This comment is the commit that carries install/app.js's own Look-Change line: the guard counts the
   newest commit that CHANGED a path, so the reason has to travel with the change rather than after it.) */
var AETHON_MARKS = {
  "ident": "/icons/ident-mark-trim.png",
  "sentrix": "/icons/ident-mark-trim.png",
  "prism": "/icons/prism-mark-trim.png",
  "lucid": "/icons/lucid-mark-trim.png",
  "redline": "/icons/redline-mark-trim.png",
  "eon": "/install/icons/eon-trim.png"
};
function aethonMark(p) {
  p = p || {};
  return AETHON_MARKS[p.slug] || AETHON_MARKS[(p.name || "").toLowerCase()] || p.icon || "/icons/datum-mark-192.png";
}
/* DATUM install hub - shared UI and install logic.
   English and Arabic are written by hand; every other language is machine translated at
   build time into /install/i18n/<code>.json, the same way the main site does it.
   The version on every page is read from the download service at request time, from the same
   answer that resolves the file behind each button, so a listing cannot disagree with the
   artifact. When the service cannot answer, the page says the version is unavailable rather
   than showing an older number as current. */
(function () {
  "use strict";

  var EN = {
    title: "Install DATUM apps",
    lead: "Every DATUM app, installed from the browser. No store.",
    install: "Install",
    openApp: "Open the app",
    download: "Download",
    details: "Details",
    acctNote: "This app needs a DATUM account. Sign in when it opens.",
    iosNote: "These run in the browser on this device.",
    version: "Version",
    platform: "Your device",
    android: "Android",
    windows: "Windows",
    iphone: "iPhone",
    web: "Web",
    pwaOk: "Installs from the browser",
    pwaNo: "No browser install yet",
    soon: "Coming soon",
    stepsTitle: "How to install",
    stepChromium: "Open the app, then use the install icon in the address bar, or \"Install app\" in the browser menu.",
    stepInApp: "Open the app, then tap its Install button, or use the install icon in the address bar.",
    stepIOS: "Open the app in Safari, tap Share, then Add to Home Screen.",
    stepDesktop: "Open the app, then install it from the address bar.",
    downloadHint: "This app cannot install from a browser yet. Download it for your platform.",
    otherPlatforms: "Other platforms",
    back: "All apps",
    notStamped: "not stamped",
    checking: "Checking\u2026",
    unavailable: "Version unavailable",
    langNote: "Machine translation, may contain errors.",
    openSite: "Open the site",
    apkNote: "Android installs from the file below. Play Protect may warn once; that is expected for apps installed outside a store.",
    desktopNote: "Desktop builds are unsigned, so the system may warn once.",
    size: "Size",
    bytes: "bytes",
    mb: "MB",
    sha: "SHA-256",
    file: "File",
    pageRecord: "This page's record",
    verified: "Verified",
    stalePill: "Feed label behind",
    refusedPill: "Not offered",
    noFilePill: "No file for this platform",
    copy: "Copy",
    copied: "Copied",
    verifiedNote: "The download route serves the version this page lists, at the size below.",
    staleNote: "The file is newer than this page's record. The download is fine; the record is behind.",
    refusedNote: "This page will not offer this file: it cannot show the file is not older than the version it lists.",
    noFileNote: "No file is published for this platform.",
    perPlatformNote: "Each platform shows its latest release.",
    apkInstallNote: "If Android says it can't install from this browser, tap Settings, turn on Allow from this source, then come back and tap Install."
  };

  var AR = {"title":"تثبيت تطبيقات DATUM","lead":"كل تطبيقات DATUM، تثبت من المتصفح. بلا متجر.","acctNote":"هذا التطبيق يحتاج حساب DATUM. سجّل الدخول عند فتحه.","install":"تثبيت","openApp":"افتح التطبيق","download":"تنزيل","details":"التفاصيل","iosNote":"تعمل هذه في المتصفح على هذا الجهاز.","version":"الإصدار","platform":"جهازك","android":"Android","windows":"Windows","iphone":"آيفون","web":"الويب","pwaOk":"التثبيت من المتصفح","pwaNo":"لا يوجد تثبيت من المتصفح بعد","soon":"قريبًا","stepsTitle":"كيفية التثبيت","stepChromium":"افتح التطبيق ثم استخدم أيقونة التثبيت في شريط العنوان، أو «تثبيت التطبيق» في قائمة المتصفح.","stepInApp":"افتح التطبيق ثم اضغط زر التثبيت فيه، أو استخدم أيقونة التثبيت في شريط العنوان.","stepIOS":"افتح التطبيق في Safari، اضغط مشاركة، ثم إضافة إلى الشاشة الرئيسية.","stepDesktop":"افتح التطبيق، ثم استخدم أيقونة التثبيت في شريط العنوان","downloadHint":"لا يمكن تثبيت هذا التطبيق من المتصفح بعد. نزّله لمنصتك.","otherPlatforms":"منصات أخرى","back":"كل التطبيقات","notStamped":"غير مختوم","checking":"جاري التحقق…","unavailable":"الإصدار غير متوفر","langNote":"ترجمة آلية، قد تحتوي على أخطاء.","openSite":"فتح الموقع","apkNote":"يُثبَّت Android من الملف أدناه. قد يحذّر Play Protect مرة واحدة؛ وهذا متوقع للتطبيقات المثبَّتة خارج متجر.","desktopNote":"إصدارات سطح المكتب غير موقّعة، لذا قد يحذّر النظام مرة واحدة.","size":"الحجم","bytes":"بايت","mb":"ميجابايت","sha":"SHA-256","file":"الملف","pageRecord":"سجل هذه الصفحة","verified":"تم التحقق","stalePill":"سجل الصفحة متأخر","refusedPill":"غير معروض","noFilePill":"لا يوجد ملف لهذا النظام","copy":"نسخ","copied":"تم النسخ","verifiedNote":"مسار التنزيل يقدّم الإصدار المذكور في هذه الصفحة، وبالحجم أدناه.","staleNote":"الملف أحدث من سجل هذه الصفحة. التنزيل سليم، لكن السجل متأخر.","refusedNote":"هذه الصفحة لا تعرض هذا الملف: لا يمكنها إثبات أنه ليس أقدم من الإصدار المذكور.","noFileNote":"لا يوجد ملف منشور لهذا النظام.","perPlatformNote":"كل منصة تعرض أحدث إصدار لها.","apkInstallNote":"لو أندرويد قال إن التثبيت مش مسموح من المتصفح ده، افتح الإعدادات، وشغّل «السماح من هذا المصدر»، وبعدها ارجع دوس تثبيت."};

  var RTL = ["ar", "he", "fa", "ur", "ps", "ku", "sd", "yi"];
  var LANGS = ("en ar es fr de pt it nl sv da no fi pl cs sk hu ro bg el hr sr sl uk ru be lt lv et tr az ka hy he fa ur ps ku hi bn pa gu mr ta te kn ml si ne zh-CN zh-TW ja ko th vi id ms tl my km lo mn kk uz ky tg sw am ha yo ig zu xh af so sn mg ny rw ht ceb haw sm la eo is ga cy mt sq mk bs ca eu gl lb fy yi sd").split(" ");
  var PLAT = ["android", "windows", "linux", "linux-deb", "mac", "mac-intel"];
  var HUB = window.HUB || { programs: [] };
  var MAP = null;
  var LANG = "en";
  /* false when the language came from the link: a shared link shows its language without
     overwriting the choice saved on this device. */
  var PERSIST = true;
  /* true once the page has booted; a language pick after that reloads instead of repainting */
  var BOOTED = false;

  function $(s, r) { return (r || document).querySelector(s); }
  function el(t, c, txt) { var e = document.createElement(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e; }
  function tr(s) { return (MAP && MAP[s]) || s; }
  /* The site's own nav, in the order the hub carries it, so the sheet on a download page is the
     sheet on the hub. The eleventh link is Downloads: the hub keeps it in the footer, and a
     download page that left it out would be the one place the download link was missing. */
  var MENU = [
    ["mnProducts", "/#products"], ["mnShow", "/#showcase"], ["mnFind", "/#finder"],
    ["mnRoad", "/#roadmap"], ["mnTr", "/#trailers"], ["mnPd", "/#details"],
    ["mnAb", "/#about"], ["mnDl", "/install/"], ["mnWl", "/#waitlist"],
    ["mnFaq", "/#faq"], ["mnCt", "/#contact"]
  ];
  Object.assign(EN, { mnT: "Menu", mnC: "Close menu", mnProducts: "Products", mnShow: "Showcase",
    mnFind: "Find your fit", mnRoad: "Roadmap", mnTr: "Trailers", mnPd: "Details", mnAb: "About",
    mnDl: "Downloads", mnWl: "Waitlist", mnFaq: "FAQ", mnCt: "Contact" });
  Object.assign(AR, { mnT: "القائمة", mnC: "إغلاق القائمة", mnProducts: "المنتجات", mnShow: "معرض",
    mnFind: "اعرف ما يناسبك", mnRoad: "خارطة الطريق", mnTr: "مقاطع تعريفية", mnPd: "التفاصيل", mnAb: "من نحن",
    mnDl: "التنزيلات", mnWl: "قائمة الانتظار", mnFaq: "الأسئلة الشائعة", mnCt: "تواصل" });

  function t(k) { var s = LANG === "ar" ? (AR[k] || EN[k]) : (MAP && MAP[EN[k]]) || EN[k]; return s == null ? EN[k] : s; }

  /* THE SIZE IS SHOWN IN MB, because that is the number a person uses to decide whether to spend their
     data on the download - the exact byte count rides in the tooltip for anyone who wants it. One
     decimal, the same format on every card and every platform.
     IT LIVES HERE, IN THE OUTER SCOPE, AND NOT INSIDE THE PRODUCT PAGE: it was declared inside the
     product page's renderer and then called from the hub's card, which is a different scope - so on the
     hub the call threw, the promise's catch fired, and every card said "Version unavailable" while the
     API was serving the row it had just looked up. A function used by two renderers is declared once,
     where both can see it. */
  var sizeText = function (n) {
    var v = Number(n);
    /* No word here on purpose: a new string costs 96 translations, and a dash under the label "Size"
       says the number is not known without borrowing the words of a number that was measured. */
    if (!isFinite(v) || v <= 0) return "\u2014";
    /* DECIMAL, BECAUSE THE LABEL SAYS MEGABYTE. The words this formatter prints are "KB" and "MB" - megabyte,
       a million bytes - and it divided by 1024 and 1048576, so every asset read about 5% low: IDENT's
       117,986,087-byte installer printed 112.5 where a person's own file manager says 118.0. The label is the
       contract and the label is right; the divisor was not. A number on a download page exists to be compared
       against the file the browser saved, and that comparison is in decimal.
       A person can check this number against their own download: 117,986,087 bytes reads 118.0 MB here and 118.0 MB
       in a file manager, which is the only comparison this figure exists to survive. */
    if (v < 1000000) return (v / 1000).toFixed(0) + " KB";
    /* A non-breaking space, because a size whose unit wraps to the next line reads as two facts. Measured
       2026-12-22 on the served page: "الحجم 118.0" ended a line and "ميجابايت" began the next. */
    return (v / 1000000).toFixed(1) + "\u00a0" + t("mb");
  };
  var exact = function (n) {
    var v = Number(n);
    return isFinite(v) && v > 0 ? v.toLocaleString("en-US") + " " + t("bytes") : "";
  };
  var bytes = function (n) { return sizeText(n); };

  function dlKeys(p) {
    var d = p && p.downloads; if (!d) return [];
    return Array.isArray(d) ? d.slice() : Object.keys(d);
  }

  /* A device is offered its own builds and nothing else: an iPhone has no use for an exe, an
     Android phone cannot run one, and a list of files that cannot run is not information. */
  function compatKeys(p, dev) {
    var allow = dev === "android" ? ["android"]
      : dev === "windows" ? ["windows"]
      : dev === "mac" ? ["mac", "mac-intel"]
      : dev === "linux" ? ["linux", "linux-deb"]
      : [];
    return dlKeys(p).filter(function (k) { return allow.indexOf(k) >= 0; });
  }

  /* The badge is a claim about this device, so it appears only where the claim holds: a
     Chromium browser installs a web app from its own install UI. iOS has no install prompt,
     only Share then Add to Home Screen, so there the badge would be false: it is left out and
     the steps say what to do instead. */
  function badgeFor(p, dev) {
    if (p.soon) return el("span", "badge", t("soon"));
    /* Unknown is not the same as no. A build that could not read the product's page knows nothing
       about it, and "No browser install yet" is a claim the build cannot back: that is how IDENT's
       card came to tell visitors the flagship would not work while its host was answering 429. */
    if (p.pwa === null || typeof p.pwa === "undefined") return null;
    if (!p.pwa) return el("span", "badge no", t("pwaNo"));
    if (dev === "ios" || dev === "other") return null;
    return el("span", "badge ok", t("pwaOk"));
  }

  /* A Mac UA says "Intel" on Apple Silicon too, so the user agent cannot pick between the two
     mac builds. Chromium exposes the real architecture; anything else gets the ARM build, and
     the other architecture stays one link away in the card's secondary row. */
  var ARCH = null;
  function detectArch() {
    var u = navigator.userAgentData;
    if (!u || !u.getHighEntropyValues) return Promise.resolve(null);
    return u.getHighEntropyValues(["architecture"]).then(function (h) {
      return h && h.architecture === "arm" ? "arm" : "x86";
    }).catch(function () { return null; });
  }
  function macKey(p) {
    var keys = dlKeys(p), want = ARCH === "x86" ? "mac-intel" : "mac";
    if (keys.indexOf(want) >= 0) return want;
    if (keys.indexOf("mac") >= 0) return "mac";
    return keys.indexOf("mac-intel") >= 0 ? "mac-intel" : null;
  }
  /* the build this device can run, chosen by architecture where the platform has two */
  function keyFor(p, dev) { return dev === "mac" ? macKey(p) : (compatKeys(p, dev)[0] || null); }

  function device() {
    var ua = navigator.userAgent || "";
    if (/Android/i.test(ua)) return "android";
    if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
    if (/Windows/i.test(ua)) return "windows";
    if (/Mac OS X/i.test(ua)) return "mac";
    if (/Linux/i.test(ua)) return "linux";
    return "other";
  }
  function platLabel(p) {
    if (p === "android") return t("android");
    if (p === "windows") return t("windows");
    if (p === "ios") return t("iphone");
    if (p === "linux" || p === "linux-deb") return "Linux";
    if (p === "mac") return "macOS ARM64";
    if (p === "mac-intel") return "macOS Intel";
    return t("web");
  }
  /* The file behind a number, so a row names what the number belongs to: "Android · APK  2.2.24"
     instead of a bare number under a heading that already said Version. */
  function fileKind(k) {
    if (k === "android") return "APK";
    if (k === "windows") return "EXE";
    if (k === "linux") return "AppImage";
    if (k === "linux-deb") return "deb";
    if (k === "mac" || k === "mac-intel") return "dmg";
    return "";
  }
  function fileLabel(k) { var f = fileKind(k); return platLabel(k) + (f ? " \u00b7 " + f : ""); }
  /* The glyph on a download card, so the platform is recognised before it is read. Same five
     shapes the product pages have always implied: a phone, a desktop, a terminal, a screen, the web. */
  function dlIcon(k) {
    var o = ' class="di" viewBox="0 0 24 24" aria-hidden="true"';
    if (k === "android") return '<svg' + o + ' fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M10.5 18.5h3"/></svg>';
    if (k === "windows") return '<svg' + o + ' fill="currentColor"><rect x="3" y="3.5" width="8" height="7.5" rx="1"/><rect x="13" y="3.5" width="8" height="7.5" rx="1"/><rect x="3" y="13" width="8" height="7.5" rx="1"/><rect x="13" y="13" width="8" height="7.5" rx="1"/></svg>';
    if (k === "linux" || k === "linux-deb") return '<svg' + o + ' fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4" width="19" height="14" rx="2"/><path d="M7 9.5l2.5 2.5L7 14.5"/><path d="M12.5 14.5h4"/></svg>';
    if (k === "mac" || k === "mac-intel") return '<svg' + o + ' fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="2.5" y="4" width="19" height="12" rx="2"/><path d="M8.5 19.5h7"/></svg>';
    return '<svg' + o + ' fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3.2 3.6 3.2 14.4 0 18"/></svg>';
  }

  function tagVersion(tag) { var m = /(\d+(?:\.\d+)+)$/.exec(tag || ""); return m ? m[1] : ""; }

  /* A number on this page has to be the number of the file behind the button next to it, so it
     is read from the download service. One request per page view: the feed answers for every
     product and platform in one body, so a page showing forty numbers still makes one call, and a
     visit can never turn into forty upstream GitHub calls. The answer is kept for an hour. Two
     rules follow. A number is never typed into this file or baked in at build time. And a read
     that fails parks the whole lookup for an hour (downUntil) and answers from the last read;
     the pin the button's own URL names is the last resort, so the number and the file agree even
     then. */
  var VURL = "https://datum-dl.pages.dev/versions.json";
  var VKEY = "datum-hub-versions-v2", VTTL = 60 * 60 * 1000;
  var VREAD = null;
  /* A 200 is transport, not content. The edge can answer a request with the site's own HTML shell
     and a 200 - a Function missing, a rewrite falling through, a proxy, a captive portal - and a
     client that trusts the status stores that page as its data. On Al-Mahdi that lost a stock entry
     silently and then told a worker with a full ledger that this was the first open on the device.
     So a body that is not JSON takes the path this file already has for "no answer", and nothing
     reaches the cache without an identity check. */
  function readJson(r) {
    return r.text().then(function (txt) {
      try { return JSON.parse(txt || "{}"); } catch (e) { return null; }
    });
  }
  /* Cheap identity, not a schema: if it has no identity, it is not state. */
  function acceptFeed(d) {
    return !!(d && d.products && typeof d.products === "object" && !Array.isArray(d.products));
  }
  function acceptPack(d) {
    if (!d || typeof d !== "object" || Array.isArray(d)) return false;
    var k = Object.keys(d);
    return k.length > 0 && typeof d[k[0]] === "string";
  }
  function vcache() {
    var o = null;
    try { o = JSON.parse(localStorage.getItem(VKEY) || "{}") || {}; } catch (e) { return {}; }
    if (!o || typeof o !== "object" || Array.isArray(o)) return {};
    /* A cache holding a web page instead of the feed is worse than an empty one: it lies about
       why the page has no numbers. */
    if (o.data && (typeof o.data !== "object" || Array.isArray(o.data))) { delete o.data; delete o.at; }
    return o;
  }
  function vcacheSave(c) {
    if (!c || typeof c !== "object") return;
    if (c.data && (typeof c.data !== "object" || Array.isArray(c.data))) { delete c.data; delete c.at; }
    try { localStorage.setItem(VKEY, JSON.stringify(c)); } catch (e) {}
  }
  /* One promise for the whole page. Every caller waits on the same read, so the number of
     requests is one whatever the number of numbers. */
  function readAll() {
    if (VREAD) return VREAD;
    var c = vcache(), now = Date.now();
    if (HUB.resolverDown || (c.downUntil && now < c.downUntil) || (c.data && c.at && now - c.at < VTTL)) {
      VREAD = Promise.resolve(c.data || null);
      return VREAD;
    }
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    var to = ctl ? setTimeout(function () { ctl.abort(); }, 8000) : null;
    VREAD = fetch(VURL, { cache: "no-store", signal: ctl ? ctl.signal : undefined })
      .then(function (r) {
        if (to) clearTimeout(to);
        if (!r.ok) throw new Error("http " + r.status);
        return readJson(r);
      })
      .then(function (d) {
        if (!acceptFeed(d)) throw new Error("not the feed");
        var cc = vcache(); cc.data = d.products; cc.at = Date.now(); cc.downUntil = 0; vcacheSave(cc);
        return d.products;
      })
      .catch(function () {
        if (to) clearTimeout(to);
        var cc = vcache(); cc.downUntil = Date.now() + VTTL; vcacheSave(cc);
        return cc.data || null;
      });
    return VREAD;
  }
  /* The download service keys IDENT as "ident"; the hub's own slug for it is "sentrix" and that
     slug is in the URL, so it stays. This map is the only place the two names meet. */
  var RSLUG = { sentrix: "ident" };
  function readVersion(slug, plat) {
    return readAll().then(function (all) {
      var row = all && all[RSLUG[slug] || slug];
      if (!row) return null;
      /* The feed has carried two shapes: {platforms:{plat:{tag}}} today, {plat:{tag}} before. Read
         both, so a shape change cannot quietly turn into a fallback. A miss returns nothing, and
         the card says "Version unavailable" - never the build pin, which is a plausible number for
         a file that is not the one behind the button. The pin stays where it belongs: the URL. */
      var hit = (row.platforms && row.platforms[plat]) || row[plat];
      /* A web build's tag is a content id and a server id - lucid-web-v22296c0-s8d9f8da - so tagVersion
         finds no dotted number in it and the page printed an em dash where the version belongs, while the
         feed row carried 1.10.20 in its own `version` field the whole time. The row's version is the
         fallback, and only a row that states neither keeps the dash. */
      if (hit && (hit.tag || hit.version)) {
        return { version: tagVersion(hit.tag) || String(hit.version || ""), published: hit.published || "" };
      }
      return null;
    });
  }

  function langName(c) {
    try { var n = new Intl.DisplayNames([c], { type: "language" }).of(c); return n.charAt(0).toUpperCase() + n.slice(1); }
    catch (e) { return c; }
  }

  function paint() {
    document.documentElement.lang = LANG;
    document.documentElement.dir = RTL.indexOf(LANG) >= 0 ? "rtl" : "ltr";
    var cur = HUB.slug ? HUB.programs.filter(function (p) { return p.slug === HUB.slug; })[0] : null;
    /* A white-label page is the product's page, not the store's: its tab title carries the
       product's own name and the word for a download, never the company name. */
    document.title = !cur ? t("title")
      : HUB.brand ? HUB.brand.name + " · " + t("download")
      : cur.name + " · " + t("title");
    var main = $("#main");
    main.innerHTML = "";
    if (HUB.slug) renderProgram(main, HUB.slug); else renderIndex(main);
    var sel = $("#lsel"); if (sel) { sel.selectedIndex = 0; }
    $("#lnote").hidden = !(LANG !== "en" && LANG !== "ar");
  }

  /* ONE HEADER PER PAGE, AND INSIDE A PRODUCT IT CARRIES THE PRODUCT'S NAME.
     His instruction, 13 December: «المفروض الموقع يكون فيه هيدر واحد بس لكل تطبيق» - one header per app.
     The product page used to draw the site bar and then its own product header underneath it, so an app
     page had two. The name moves into the site bar and the product block keeps its icon, its badge and
     its tagline; nothing else about the page changes shape. */
  function bar(title) {
    var b = el("div", "bar");
    /* HUB.brand is set on a white-label page only: the product's own name and icon, its own link,
       and no account control - a visitor here is installing someone else's app, and the store's
       account chip would put the store's name on the product's page. */
    var B = HUB.brand || null;
    var brand = el("a", "brand");
    brand.href = B ? (B.href || "/") : "/";
    var img = el("img"); img.src = B ? B.icon : "/icons/datum-mark-192.png"; img.alt = B ? B.name : "DATUM";
    brand.appendChild(img);
    brand.appendChild(el("span", null, B ? B.name : "DATUM"));
    if (title && !B) {
      var sep = el("span", "sub");
      sep.textContent = "· " + title;
      brand.appendChild(sep);
    }
    b.appendChild(brand);
    b.appendChild(el("div", "sp"));
    /* The same control row the site's own header carries, in the same order: the account
       control, the language picker as one round globe, the appearance control. The hub used to
       opt out of the account control and show a wide language dropdown with the language spelled
       out, which read as a different site. */
    var tools = el("div", "tools");
    /* The account control is mounted by datum-account.js before this bar exists, so the shell
       carries its host and the bar takes that host over rather than building a second one:
       a host created here would arrive after the mount and the control would stay detached. */
    var acct = B ? null : document.querySelector(".accthost");
    if (!B && !acct) { acct = el("div", "accthost"); acct.setAttribute("data-datum-account", ""); }
    if (acct) tools.appendChild(acct);

    var ls = el("label", "ib lang");
    var sel = el("select"); sel.id = "lsel"; sel.setAttribute("aria-label", "Language");
    var ph = el("option", null, "🌐"); ph.value = ""; sel.appendChild(ph);
    var codes = ["en", "ar"].concat(LANGS.filter(function (c) { return c !== "en" && c !== "ar"; })
      .map(function (c) { return [c, langName(c)]; })
      .sort(function (a, b2) { return a[1].localeCompare(b2[1]); })
      .map(function (x) { return x[0]; }));
    codes.forEach(function (c) { var o = el("option", null, langName(c)); o.value = c; sel.appendChild(o); });
    sel.selectedIndex = 0;
    sel.onchange = function () { var c = sel.value; sel.selectedIndex = 0; setLang(c); };
    ls.appendChild(sel);
    sel.selectedIndex = 0;
    tools.appendChild(ls);

    /* The glyph is the mode a tap takes you to, the way a moon on a light page means dark. A
       half-filled circle read as a count or a badge, and a control that has to be explained is a
       control that is drawn wrong. */
    var th = el("button", "ib"); th.type = "button"; th.id = "themebtn";
    th.textContent = "\u25D0";
    th.setAttribute("aria-label", "Appearance");
    th.onclick = function () { setTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light"); };
    tools.appendChild(th);
    var mb = el("button", "ib"); mb.type = "button"; mb.id = "hubmenu";
    mb.textContent = "\u2630"; mb.setAttribute("aria-label", t("mnT")); mb.setAttribute("aria-expanded", "false");
    tools.appendChild(mb);
    b.appendChild(tools);
    menuSheet(mb);
    return b;
  }

  /* Shape 5 from install/designs/menus: the bar keeps its pills and the links live in a sheet that
     comes up from the bottom, under a grab handle and a Menu row. The sheet is appended to the
     body, not to the bar: the bar sits inside .wrap inside a page that scrolls, and a fixed child
     of a filtered or transformed ancestor is positioned against that ancestor instead of the
     screen. One open state, set in one place, so the sheet and its backdrop and aria-expanded
     cannot disagree. */
  function menuSheet(btn) {
    if (document.getElementById("hubsheet")) return;
    var back = el("button", "shback"); back.type = "button"; back.id = "shback";
    back.setAttribute("aria-label", t("mnC")); back.tabIndex = -1;
    var sheet = el("nav", "sheet"); sheet.id = "hubsheet"; sheet.setAttribute("aria-label", "Primary");
    sheet.appendChild(el("div", "shgrab"));
    var head = el("div", "shhead");
    var x = el("button", "ib"); x.type = "button"; x.textContent = "\u2715";
    x.setAttribute("aria-label", t("mnC")); head.appendChild(x); sheet.appendChild(head);
    MENU.forEach(function (it) { var a = el("a", null, t(it[0])); a.href = it[1]; sheet.appendChild(a); });
    document.body.appendChild(back); document.body.appendChild(sheet);
    function set(o) {
      sheet.classList.toggle("open", o); back.classList.toggle("open", o);
      btn.setAttribute("aria-expanded", o ? "true" : "false");
      document.body.style.overflow = o ? "hidden" : "";
    }
    btn.onclick = function () { set(!sheet.classList.contains("open")); };
    x.onclick = function () { set(false); };
    back.onclick = function () { set(false); };
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && sheet.classList.contains("open")) set(false);
    });
  }

  function setTheme(v) {
    document.documentElement.dataset.theme = v;
    try { localStorage.setItem("aethon-t", v); } catch (e) {}
    var m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = v === "light" ? "#f3f5fb" : "#06070d";
  }

  /* The picker is a deliberate action, so it reloads: the page comes back in the chosen language
     by construction instead of by a repaint that can miss a string. The key is the site's one key,
     aethon-l; aethon-install-l is read once as a migration. Boot itself calls this to apply the
     saved choice, so only a pick after boot reloads. */
  function setLang(c) {
    if (!c) return;
    LANG = c;
    if (PERSIST) { try {
      /* one site language (en/ar) and one translation language, the same two keys the site
         uses, so a pick in the hub is the pick everywhere */
      if (c === "en" || c === "ar") { localStorage.setItem("aethon-l", c); localStorage.removeItem("aethon-tl"); }
      else { localStorage.setItem("aethon-l", "en"); localStorage.setItem("aethon-tl", c); }
    } catch (e) {} }
    if (BOOTED) {
      /* the address keeps the language, so a copied link opens in it */
      try { var u = new URL(location.href); u.searchParams.set("lang", c); history.replaceState(null, "", u.toString()); } catch (e) {}
      location.reload(); return;
    }
    if (c === "en" || c === "ar") { MAP = null; paint(); return; }
    var q = HUB.stamp ? "?v=" + encodeURIComponent(HUB.stamp) : "";
    fetch("/install/i18n/" + c + ".json" + q, { cache: "force-cache" })
      .then(function (r) { if (!r.ok) throw new Error("http " + r.status); return readJson(r); })
      .then(function (d) { if (!acceptPack(d)) throw new Error("not a pack"); MAP = d; paint(); })
      .catch(function () { MAP = null; LANG = "en"; paint(); langNote(); });
  }

  function card(p) {
    var c = el("article", "card glass");
    /* each product keeps its own colour, the same one the site gives it */
    c.style.setProperty("--a", p.accent || "#5b7cfa");
    var top = el("div", "top");
    var i = el("img", "ico"); i.src = aethonMark(p); i.alt = ""; i.loading = "eager"; i.decoding = "sync";
    var h = el("div");
    var nm = el("a", null, p.name); nm.href = "/install/" + p.slug + "/";
    nm.style.color = "inherit"; nm.style.textDecoration = "none";
    var h2 = el("h2"); h2.appendChild(nm); h.appendChild(h2);
    var badge = badgeFor(p, device());
    if (badge) h.appendChild(badge);
    top.appendChild(i); top.appendChild(h);
    c.appendChild(top);
    c.appendChild(el("p", "tag", (LANG !== "en" && LANG !== "ar" ? tr(p.tagline.en) : (p.tagline[LANG] || p.tagline.en))));
    /* one product needs an account before it is usable: say so on the card, not after the tap */
    /* The account note is appended at the END of the card, not here. It sat above the primary action, so
       IDENT's download button landed ~65px below the other three in the same row (2026-12-22). Below the
       actions it still says the same thing and the row's primary action is one line. */
    /* One tap gets this device the thing it can actually use: the file built for its own
       platform when one exists, the app itself when it does not. No page in between, and no
       file for a platform the device cannot run. */
    var dev0 = device();
    var key0 = p.soon ? null : keyFor(p, dev0);
    var acts = el("div", "actions");
    if (p.soon) {
      var s0 = el("span", "btn ghost", t("soon")); s0.setAttribute("aria-disabled", "true"); acts.appendChild(s0);
    } else if (key0) {
      var d0 = el("a", "btn", t("download") + " \u00b7 " + platLabel(key0));
      d0.href = dlUrl(p.slug, key0);
      d0.setAttribute("data-dl", p.slug + "|" + key0);
      acts.appendChild(d0);
      /* The card carries the same three numbers the product page does, for the one file its button
         hands over. The hub was the only place a person could not check what they got, which is
         exactly backwards: it is the page they arrive on. Same route as the product page, so there is
         one answer about a file rather than two. */
      var meta0 = el("div", "dlmeta");
      var chk0 = el("p", "mnote", t("checking"));
      meta0.appendChild(chk0);
      rowFor(p.slug, key0)
        .then(function (row) {
          /* The button says what it does - "Download \u00b7 Windows" - and the line below it states
             the file, the size and the hash. It used to append the version here, which is how a row
             whose answer had not arrived printed the fallback sentence inside the label and then the
             same words again underneath. */
          if (!row || row.state !== "verified") { chk0.textContent = t("unavailable"); return; }
          chk0.textContent = t("file") + " " + row.file + " \u00b7 " + t("size") + " " + sizeText(row.size);
          var sh = el("span", "msha");
          sh.appendChild(el("span", "mk", t("sha")));
          /* Three dots and spaces rather than an ellipsis character: measured 2026-12-22, the served page rendered
             the U+2026 between two Latin runs inside RTL text as an underscore, so the one field on the card whose
             job is to be copied and compared read "fa03543983c1_214a". A marker made of ASCII cannot be mistaken for
             a character of the hash it is standing in for. */
          var code = el("code", null, String(row.sha256).slice(0, 12) + " ... " + String(row.sha256).slice(-4)); code.title = row.sha256;
          code.setAttribute("dir", "ltr");
          sh.appendChild(code);
          chk0.appendChild(sh);
        })
        .catch(function () { chk0.textContent = t("unavailable"); });
    } else if (p.pwa && p.url) {
      /* an iPhone cannot install from a button, so it is offered the app, not a file it cannot run */
      var o0 = el("a", "btn", dev0 === "ios" ? t("openApp") : t("install"));
      o0.href = p.url;
      acts.appendChild(o0);
    } else {
      var n0 = el("a", "btn ghost", t("details")); n0.href = "/install/" + p.slug + "/"; acts.appendChild(n0);
    }
    c.appendChild(acts);
    /* the numbers sit under the button, inside the same .dlmeta the product page uses, so the label,
       the mono hash and its wrapping are the same rules in both places */
    if (typeof meta0 !== "undefined" && meta0) c.appendChild(meta0);
    if (!p.soon && dev0 === "ios") c.appendChild(el("p", "hint", t("iosNote")));

    /* everything else this product ships, one small link each, so a phone visitor can still
       take the Windows build without hunting for it */
    var sub = el("div", "sub");
    /* an iPhone runs none of these files, so it is not offered them; it gets the app and
       the details page, the same rule the product page follows.
       The row is the whole set the button belongs to, and the button's own platform is first in
       it. It used to leave that platform out because the button above already offered it, which
       read as a product that ships no Windows build: the button said "Download \u00b7 Windows"
       while the list under it began at Android. A list that is not the set it claims to be is
       worse than a repeated link. */
    if (!p.soon && dev0 !== "ios" && dev0 !== "other") {
      /* The platform the big button already hands over is not offered again underneath: the card
         said "Download · Android" and then listed Android first in the row below it, which reads as a
         second, different Android build. The button names it, the line under the button names its file
         and size, and the row carries the rest. When the button is neutral (nothing confident to
         detect) every platform is in the row, because nothing has been offered yet. */
      var subKeys = dlKeys(p).slice().filter(function (k) { return k !== key0; });
      subKeys.forEach(function (k) {
        var a2 = el("a", "link", fileLabel(k));
        a2.href = dlUrl(p.slug, k);
        a2.setAttribute("data-dl", p.slug + "|" + k);
        sub.appendChild(a2);
      });
    }
    c.appendChild(sub);
    /* the details link is not one of the downloads: on its own line, so it cannot be read as
       another platform in the list above it */
    /* The account note lives ABOVE the footer, never below it. Appended after the footer row it pushed the
       footer up on that card alone, so the "التفاصيل" line sat ~58px higher than its neighbours in the same
       row (2026-12-22). The footer is pinned to the card's bottom edge in the stylesheet, so anything a
       product says about itself grows the content above it and never moves the footer. */
    if (p.needsAccount) c.appendChild(el("p", "acct", t("acctNote")));
    var detRow = el("div", "det");
    var det = el("a", "link", t("details"));
    det.href = "/install/" + p.slug + "/";
    detRow.appendChild(det);
    c.appendChild(detRow);

    return c;
  }

  function renderIndex(main) {
    var w = el("div", "wrap");
    w.appendChild(bar());
    var h = el("header");
    h.appendChild(el("h1", null, t("title")));
    h.appendChild(el("p", "lead", t("lead")));
    w.appendChild(h);
    var g = el("div", "grid");
    HUB.programs.forEach(function (p) { g.appendChild(card(p)); });
    w.classList.add("wide");
    w.appendChild(g);
    w.appendChild(note());
    /* WHAT THE BUILD ID MEANS, WHERE THE ID ALREADY IS. The page carries the id in its meta tag and
       /version.json carries it too, and the footer deliberately does not show it (2026-12-12: a deploy
       id is not a thing every visitor should be shown). Since 2026-12-23 that id is the page's own
       content id rather than the moment the pins were resolved, so a reader who goes looking for a
       build time would now read it as one and be wrong. One sentence, in the two languages this page
       leads with, next to the only place a reader can see it. */
    if (HUB.stamp) {
      var b = el("p", "hint");
      b.textContent = LANG === "ar"
        ? "معرّف البناء " + HUB.stamp + " يسمّي محتوى هذه الصفحة، لا وقت بنائها."
        : "Build id " + HUB.stamp + " names this page's content, not when it was built.";
      w.appendChild(b);
    }
    var f = el("footer");
    var a = el("a", null, "DATUM"); a.href = "/";
    f.appendChild(a);
    /* The legal row a store listing needs a link to. datum-account.js fills this span in the page's
       language and keeps it in step with the language switch, so no string lands in the packs. */
    var lg = el("span"); lg.setAttribute("data-datum-legal", "datum-site");
    f.appendChild(document.createTextNode(" · "));
    f.appendChild(lg);
    w.appendChild(f);
    main.appendChild(w);
  }

  function note() {
    var n = el("p", "hint"); n.id = "lnote"; n.hidden = LANG === "en" || LANG === "ar"; n.textContent = t("langNote");
    return n;
  }

  /* A WebView answers alert() with nothing, so the notice that a translation pack did not load was
     drawn into a dialog that never opened and the page fell back to English in silence. The same
     words go into the note the page already shows for this (#lnote), which is a real element on
     the page. If the page has not been built yet, the note is built and placed at the top.
     Measured 2026-12-16 with ?lang=fr and no pack for it: the dialog blocked the renderer and the
     page never finished painting inside 25 seconds; the note is one line of text and the page
     renders. A fix with a visible consequence is still a visible change, which is why the commit
     that carries it names this path. */
  function langNote() {
    var n = document.getElementById("lnote");
    if (!n) {
      n = note();
      if (main) main.insertBefore(n, main.firstChild || null); else document.body.appendChild(n);
    }
    n.hidden = false;
    n.textContent = EN.langNote;
  }

  /* The button goes at the generated route on the download project, which is a static directory
     of rules: it follows the next release on its own, and it answers even when the worker's quota
     is spent. The asset map the hub can carry is the stopgap for a resolver outage; with it empty
     every button uses this route. */
  /* The release feed answers even when the download worker does not: on 2026-12-13 every
     /dl/<app>/<platform> link returned 429 while the release assets themselves served 206 to a
     plain client with no token. So a download link is the feed's own url for that row whenever the
     feed carries one, and the worker route is only what a row the feed does not carry falls back to.
     The same row carries file, size and sha256, which used to come only from /api/install/rows - a
     Function that goes down with the account, which is why every card read "unavailable" on a day
     when every file was downloadable. */
  var FEEDROW = null;
  function feedRow(slug, plat) {
    var row = FEEDROW && FEEDROW[RSLUG[slug] || slug];
    var hit = row && ((row.platforms && row.platforms[plat]) || row[plat]);
    return (hit && hit.url) ? hit : null;
  }
  function rowFor(slug, plat) {
    var hit = feedRow(slug, plat);
    if (hit && hit.file && hit.size) {
      return Promise.resolve({ platform: plat, file: hit.file, size: hit.size, sha256: hit.sha256, state: "verified" });
    }
    return fetch("/api/install/rows?product=" + encodeURIComponent(slug), { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (d) { return ((d && d.rows) || []).filter(function (x) { return x.platform === plat; })[0] || null; })
      .catch(function () { return null; });
  }
  /* Every anchor that hands over a file is tagged with the product and platform it serves, and
     repinned the moment the feed arrives - so a link never depends on the worker being up, and a
     language change cannot leave an old href behind. */
  function repin(root) {
    Array.prototype.forEach.call((root || document).querySelectorAll("[data-dl]"), function (a) {
      var parts = String(a.getAttribute("data-dl")).split("|");
      var hit = feedRow(parts[0], parts[1]);
      if (hit && hit.url) a.href = hit.url;
    });
  }
  function primeFeed() {
    readAll().then(function (all) { if (all) { FEEDROW = all; repin(); } }).catch(function () {});
  }

  function dlUrl(slug, plat) {
    var p = HUB.programs.filter(function (x) { return x.slug === slug; })[0];
    var direct = p && p.assets && p.assets[plat];
    /* /latest, not /dl/: /dl/ is answered by the worker's own code and stops the moment its daily
       allowance is spent, while /latest on this same DATUM host is a static rule that reaches the
       asset (measured 2026-12-13 23:37: /latest/ferry/android ended at 200, 500,905 bytes). The host
       stays the DATUM name, because a link he is sent must not say aethon. */
    return direct || ("https://datum-dl.pages.dev/latest/" + (RSLUG[slug] || slug) + "/" + plat);
  }

  function renderProgram(main, slug) {
    var p = HUB.programs.filter(function (x) { return x.slug === slug; })[0];
    if (!p) { location.replace("/install/"); return; }
    var w = el("div", "wrap");
    w.appendChild(bar(p.name));

    var back = el("a", "ib"); back.href = "/install/"; back.textContent = "← " + t("back");
    back.style.marginBottom = "16px";
    w.appendChild(back);

    var hero = el("div", "hero");
    hero.style.setProperty("--a", p.accent || "#5b7cfa");
    var i = el("img"); i.src = aethonMark(p); i.alt = "";
    var hd = el("div");
    /* the name lives in the bar now - one header per app page */
    hd.appendChild(el("p", "tag", (LANG !== "en" && LANG !== "ar" ? tr(p.tagline.en) : (p.tagline[LANG] || p.tagline.en))));
    if (p.needsAccount) hd.appendChild(el("p", "acct", t("acctNote")));
    hero.appendChild(i); hero.appendChild(hd);
    w.appendChild(hero);

    /* what this page can do on this device */
    var dev = device();
    /* the primary download button in the hero, when the device gets one, so the numbers the
       verification route returns land on the button itself and not only under a card */
    var heroDl = null;
    var panel = el("section", "panel glass");
    panel.appendChild(el("h3", null, t("stepsTitle")));
    var row = el("div", "row");
    /* The systems this product ships live inside the Download control, not in a list of cards below
       it: the button that says Download is the thing that opens the files, so there is one place to
       look and one thing to press. <details> keeps that honest without script - it opens from the
       keyboard, it opens from #systems, and on a phone the summary is a full-width 48px target. */
    var ctl = null, ctlBody = null;
    var makeControl = function (label) {
      ctl = el("details", "dlctl");
      ctl.id = "systems";
      var s0 = el("summary", "btn");
      s0.appendChild(document.createTextNode(label));
      /* The label is what the button does: "Download \u00b7 Windows". It used to carry a version span
         as well, which is how a row whose answer had not arrived printed the fallback sentence
         inside the primary button. The number belongs to the file, and the card below states it. */
      s0.appendChild(el("span", "caret", "\u25be"));
      ctl.appendChild(s0);
      ctlBody = el("div", "ctlbody");
      ctl.appendChild(ctlBody);
      return ctl;
    };

    if (p.soon) {
      var b0 = el("button", "btn ghost"); b0.disabled = true; b0.textContent = t("soon");
      row.appendChild(b0);
    } else if (p.pwa) {
      var b1 = el("a", "btn"); b1.href = p.url; b1.textContent = t("openApp");
      var b2 = null;
      /* The control appears on every device that can actually install one of this product's files.
         It used to appear on an iPhone too, offering the Android APK "one press below" - a file an
         iPhone cannot open, on the one page whose job is to hand over something that works. An
         iPhone now gets the app and nothing else. Measured 2026-12-11. */
      var ownKey0 = keyFor(p, dev) || (dlKeys(p).filter(function (k) { return k !== "web"; })[0] || "");
      if (dlKeys(p).length && dev !== "ios") { b2 = makeControl(t("download") + (ownKey0 ? " \u00b7 " + platLabel(ownKey0) : "")); b2.classList.add("ghost"); }
      /* Wherever there is a real installer, the installer is the primary action and the browser
         install is the fallback beside it: a file that installs once and updates itself is what the
         product is, and a tab with an icon in it is what a person falls back to when the file cannot
         run on their machine. The browser route keeps its place - it is the only route on an iPhone,
         and there it is the only button. */
      if (b2 && p.downloads && p.downloads[dev]) {
        b2.classList.remove("ghost");
        b1.className = "btn ghost";
        row.appendChild(b2); row.appendChild(b1);
        heroDl = b2;
      } else {
        row.appendChild(b1);
        if (b2) row.appendChild(b2);
      }
    } else {
      var keys2 = dlKeys(p);
      /* The device's own build first; when it has none, the first file the product ships, so the
         list is still reachable on a phone that cannot run any of them. */
      var key = keys2.indexOf(dev) >= 0 ? dev : (keys2.indexOf("android") >= 0 ? "android" : keys2[0]);
      if (key) row.appendChild(makeControl(t("download") + " · " + platLabel(key)));
      /* a native-only product (phone build, no website) must not get a dead "open the site" button:
         the link is rendered only when the program actually has a site */
      if (p.url) {
        var b4 = el("a", "btn ghost"); b4.href = p.url; b4.textContent = t("openSite");
        row.appendChild(b4);
      }
    }
    panel.appendChild(row);

    /* The file behind the control, named under it, on every device that gets one: the hub card has
       said "File X - Size N bytes" for a while and the product page did not, so the page a person
       lands on before installing an APK named no file and no size. Same route as the hub card, so
       there is one answer about a file rather than two. A platform with nothing to verify says so
       instead of printing a sentence that looks like a measurement. */
    var ownKeyF = p.soon ? null : (p.pwa ? ((p.downloads && p.downloads[dev]) ? dev : null) : (keyFor(p, dev) || null));
    if (ownKeyF) {
      var fileLine = el("p", "mnote");
      fileLine.textContent = t("checking");
      panel.appendChild(fileLine);
      fetch("/api/install/rows?product=" + encodeURIComponent(p.slug), { cache: "no-store" })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          var r0 = ((d && d.rows) || []).filter(function (x) { return x.platform === ownKeyF; })[0];
          fileLine.textContent = (r0 && r0.state === "verified")
            ? t("file") + " " + r0.file + " \u00b7 " + t("size") + " " + sizeText(r0.size)
            : t("unavailable");
        })
        .catch(function () { fileLine.textContent = t("unavailable"); });
    }

    var steps = el("ul", "steps");
    if (p.pwa) {
      /* A product can install from the browser and hand over a file on the same page. The card
         used to speak only about the browser, so an Android visitor was told to look for an
         install icon and never told that the APK below needs Allow from this source. The file's
         own notes join the browser line whenever the product actually ships files. */
      var hasFiles = dlKeys(p).length > 0;
      if (p.selfInstall && dev !== "ios") steps.appendChild(el("li", null, t("stepInApp")));
      else if (dev === "ios") steps.appendChild(el("li", null, t("stepIOS")));
      else if (dev === "android" || dev === "windows" || dev === "mac" || dev === "linux") steps.appendChild(el("li", null, t("stepChromium")));
      else steps.appendChild(el("li", null, t("stepDesktop")));
      if (hasFiles && dev === "android") {
        steps.appendChild(el("li", null, t("apkInstallNote")));
        steps.appendChild(el("li", null, t("apkNote")));
      }
      if (hasFiles && (dev === "windows" || dev === "mac")) steps.appendChild(el("li", null, t("desktopNote")));
    } else if (p.pwa === null || typeof p.pwa === "undefined") {
      /* Unknown: say what the file needs and nothing about the browser, because the build has not
         been told whether this app installs from one. No line is better than a wrong one. */
      if (dev === "android") {
        steps.appendChild(el("li", null, t("apkInstallNote")));
        steps.appendChild(el("li", null, t("apkNote")));
      }
      if (dev === "windows" || dev === "mac") steps.appendChild(el("li", null, t("desktopNote")));
      if (!steps.children.length) steps = null;
    } else {
      steps.appendChild(el("li", null, t("downloadHint")));
      if (dev === "android") {
        steps.appendChild(el("li", null, t("apkInstallNote")));
        steps.appendChild(el("li", null, t("apkNote")));
      }
      if (dev === "windows" || dev === "mac") steps.appendChild(el("li", null, t("desktopNote")));
    }
    if (steps) panel.appendChild(steps);
    w.appendChild(panel);

    /* facts: the download shape that was picked - one card per platform, two columns, in the
       product's own icon colour. Every card names the platform, the file it hands over and the
       number of the file behind it, read from the service that serves that file. */
    var facts = el("section", "panel glass");
    facts.appendChild(el("h3", null, t("version")));
    /* A device that runs the web app is shown the product's web version, labelled as the web
       version. It used to be shown the deploy's build stamp - a deploy timestamp and a commit hash
       presented as a product version, on a page a customer reads, and the one device that could
       never download the file that stamp belonged to. The label reuses the pack's "Web" string, so
       it is translated in every language the hub carries without a new key. A product with no
       version to name gets no row at all: no value beats a wrong one. */
    var vPlat = dev === "ios" || p.soon ? null : (p.pwa ? ((p.downloads && p.downloads[dev]) ? dev : null) : (keyFor(p, dev) || key));
    var webCase = !p.soon && !vPlat;
    /* A browser-installed product has no file to name, so this row used to carry the product
       version that was in the feed when the site was built - the last baked number on the site,
       and stale from the day after the deploy. It now asks the feed for a web version and shows
       the number only when the feed answers with a real one: a build counter like "865" is not a
       version, and a dash is more honest than a number nobody can back. */
    var wv = null;
    if (webCase) {
      var kv1 = el("div", "kv");
      kv1.appendChild(el("span", null, t("web")));
      wv = el("b", "mono", "");
      kv1.appendChild(wv);
      facts.appendChild(kv1);
    }
    if (webCase) {
      var kv2 = el("div", "kv");
      kv2.appendChild(el("span", null, t("platform")));
      kv2.appendChild(el("b", null, fileLabel(dev)));
      facts.appendChild(kv2);
    }
    /* Every build this product ships gets its own card and its own link: a number with nothing to
       press reads as broken, not as unavailable. The build this device can actually run comes
       first and is marked as the device's own, so the card a person wants is the one their eye
       lands on. The rest follow, on every device, because the link gets forwarded. */
    var rows = [];
    /* A row the device cannot run is information, not an offer. Every device still gets every row -
       the version, the file, the size and the hash are worth reading, and the page URL is what a
       person forwards - but only a row this device can actually install keeps its Download control.
       Measured 2026-12-11: an iPhone was shown an Android card with no Download directly above a
       Windows card with one, which is the page telling a person two things at once. */
    function canRun(d, plat) {
      if (!d || d === "other") return true;
      if (d === "ios") return false;
      if (d === "android") return plat === "android";
      if (d === "windows") return plat === "windows";
      if (d === "linux") return plat === "linux" || plat === "linux-deb";
      if (d === "mac") return plat === "mac" || plat === "mac-intel";
      return true;
    }

    /* Every device gets every row. A phone cannot run an exe, but the person holding it may be
       forwarding the link to someone who can, and a list that empties itself on a device is how a
       shared link becomes a dead end. The build this device runs still comes first. */
    var keys = p.soon ? [] : dlKeys(p);
    if (keys.length) {
      var own = vPlat || keyFor(p, dev);
      var ordered = keys.slice().sort(function (a, b) { return (a === own ? -1 : 0) - (b === own ? -1 : 0); });
      var grid = el("div", "dlgrid" + (dev === "android" ? " dl-one" : ""));
      grid.style.setProperty("--a", p.accent || "#5b7cfa");
      ordered.forEach(function (k) {
        var cell = el("div", "dlcell" + (k === own ? " own" : ""));
        var card = el("a", "dlcard" + (k === own ? " own" : ""));
        card.href = dlUrl(p.slug, k);
        card.setAttribute("data-dl", p.slug + "|" + k);
        card.innerHTML = dlIcon(k) + '<b></b><span class="fk"></span><span class="vn">' + t("checking") + '</span><span class="dl">' + t("download") + '</span>';
        card.querySelector("b").textContent = platLabel(k);
        card.querySelector(".fk").textContent = fileKind(k);
        var meta = el("div", "dlmeta");
        cell.appendChild(card);
        cell.appendChild(meta);
        var runnable = canRun(dev, k);
        if (!runnable) {
          card.removeAttribute("href");
          card.classList.add("off");
        }
        grid.appendChild(cell);
        rows.push({ plat: k, own: k === own, blocked: !runnable, card: card, vn: card.querySelector(".vn"), meta: meta });
      });
      (ctlBody || facts).appendChild(grid);
      /* Two platforms, two numbers, and nothing on the page saying why. One line, once. */
      if (keys.length > 1) (ctlBody || facts).appendChild(el("p", "mnote", t("perPlatformNote")));
    }
    /* A product that ships on some platforms and not others used to say nothing about the rest, so
       two cards read as the whole story and a missing Windows build read as an oversight. Name the
       platforms it has no file for, in the words a row without a file already uses, once for the
       whole grid. A phone visitor gets none of it: there the page shows nothing it cannot run. */
    if (!p.soon) {
      var have = dlKeys(p);
      var gaps = [];
      if (have.indexOf("android") < 0) gaps.push({ n: t("android") });
      if (have.indexOf("windows") < 0) gaps.push({ n: t("windows") });
      if (have.indexOf("linux") < 0 && have.indexOf("linux-deb") < 0) gaps.push({ n: "Linux" });
      if (have.indexOf("mac") < 0 && have.indexOf("mac-intel") < 0) gaps.push({ n: "macOS" });
      if (gaps.length) {
        var miss = el("div", "dlmiss");
        gaps.forEach(function (g) {
          var m = el("span", "miss");
          m.appendChild(el("b", null, g.n));
          m.appendChild(el("span", "dlstate", t("noFilePill")));
          miss.appendChild(m);
        });
        (ctlBody || facts).appendChild(miss);
      }
    }
    /* One statement for the whole grid, once, below it. This used to be a two-column row whose
       label and badge carried the same words - "Installs from the browser" on the left and the
       same sentence again as a pill on the right - which read as a leftover rather than a fact.
       The badge alone says it, the same badge the hub card carries. */
    var badge3 = badgeFor(p, dev);
    if (badge3) {
      var foot3 = el("div", "dlfoot");
      foot3.appendChild(badge3);
      (ctlBody || facts).appendChild(foot3);
    }
    /* the panel exists for the web-version facts; once the systems moved into the control it has
       nothing else to say, and an empty panel is worse than none */
    if (facts.children.length > 1) w.appendChild(facts);
    /* #systems is the address a link can carry to this list, so the hash opens the control instead
       of landing on a closed one */
    if (ctl) {
      var openSystems = function () {
        if (location.hash !== "#systems") return;
        ctl.open = true;
        try { ctl.scrollIntoView({ block: "start" }); } catch (e) {}
      };
      window.addEventListener("hashchange", openSystems);
      openSystems();
    }

    /* Every number under a card comes from one answer, and that answer comes from a route that
       looked at the file behind the button: it follows the download route, reads the version the
       route states, and compares the served size with the feed's row. This page cannot do that
       itself - the download host sends no CORS headers, so a browser cannot read the size of a
       file it is about to hand you, and a number it could not check is the thing this component
       exists to stop printing. */
    var line = function (label, value) {
      var d = el("div", "ml");
      d.appendChild(el("span", "mk", label));
      var mv = el("span", "mv", value);
      mv.setAttribute("dir", "ltr");
      d.appendChild(mv);
      return d;
    };
    /* A size broken across two lines reads as two different numbers, so it is one run. */
    var sizeLine = function (n) {
      var d = el("div", "ml");
      d.appendChild(el("span", "mk", t("size")));
      var v = el("span", "mv");
      v.setAttribute("dir", "ltr");
      var ex = exact(n);
      if (ex) v.title = ex;
      v.appendChild(el("span", "nw", bytes(n)));
      d.appendChild(v);
      return d;
    };
    var copyBtn = function (text) {
      var b = el("button", "cpy", t("copy"));
      b.type = "button";
      b.setAttribute("aria-label", t("copy") + " " + text);
      b.addEventListener("click", function () {
        var done = function () {
          b.textContent = t("copied");
          setTimeout(function () { b.textContent = t("copy"); }, 1600);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done, function () {});
          return;
        }
        var ta = el("textarea"); ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.select();
        try { document.execCommand("copy"); done(); } catch (e) {}
        document.body.removeChild(ta);
      });
      return b;
    };
    var pill = function (word, why) { var s = el("span", "dlstate", word); if (why) s.title = why; return s; };
    /* The date the file behind the row was published, as the date alone: two rows on one page can
       both say verified while one of them is a week older, and a reader deciding what to install
       deserves to see that without opening anything. */
    var dayOf = function (s) {
      var m = /^(\d{4}-\d{2}-\d{2})/.exec(String(s || ""));
      return m ? m[1] : "";
    };
    var clear = function (node) { while (node.firstChild) node.removeChild(node.firstChild); };
    var paint = function (r, d) {
      clear(r.meta);
      if (!d || d.state === "unavailable" || d.state === "unreachable") {
        /* Three different facts share this branch, and the words say which one it is. A row the
           feed has no file for says so; a row whose route answered an error or could not be read
           says that instead, because "there is no published file for this platform" is a claim
           about our catalogue and a 503 at the Worker is a claim about a bad minute. Neither
           offers a link: a Download that lands on a 500 is worse than no Download at all. */
        var why = (d && d.reason) ? String(d.reason) : "";
        var routeTrouble = d && d.state === "unreachable";
        r.vn.textContent = t("unavailable");
        r.card.removeAttribute("href");
        r.card.classList.add("off");
        r.meta.appendChild(pill(routeTrouble || !d ? t("unavailable") : t("noFilePill"), why || undefined));
        if (d) r.meta.appendChild(el("p", "mnote", why || t("noFileNote")));
        return;
      }
      if (d.state === "refused") {
        /* No link at all. A refused row that still offers the file explains itself after the fact,
           and by then the person has already tapped it. */
        r.vn.textContent = t("unavailable");
        r.card.removeAttribute("href");
        r.card.classList.add("off");
        r.meta.appendChild(pill(t("refusedPill")));
        r.meta.appendChild(el("p", "mnote", t("refusedNote")));
        /* The specific reason travels from the API, in English, and is shown as the machine-readable
           detail it is rather than passed off as localized copy. */
        if (d.withheld) r.meta.appendChild(el("p", "mnote", String(d.reason || "")));
        return;
      }
      r.vn.textContent = d.version || t("unavailable");
      if (d.state === "label_stale") {
        /* The file is newer than the page's record. The download stays available and the record is
           named beside it; the hash is left out, because the only hash held describes the older
           file and printing it here would be the exact lie this component exists to stop. */
        r.meta.appendChild(pill(t("stalePill")));
        r.meta.appendChild(line(t("file"), d.file || ""));
        r.meta.appendChild(line(t("pageRecord"), d.feedVersion || t("unavailable")));
        r.meta.appendChild(sizeLine(d.size));
        r.meta.appendChild(el("p", "mnote", t("staleNote")));
        return;
      }
      /* The date rides in the pill rather than on a line of its own: the gate makes every new
         string cost 96 translations, and a date needs no word at all. Two rows can both read
         verified and still be a week apart, and now that gap is visible where the claim is. */
      var day = dayOf(d.published);
      r.meta.appendChild(pill(t("verified") + (day ? " \u00b7 " + day : ""), t("verifiedNote")));
      r.meta.appendChild(line(t("file"), d.file || ""));
      r.meta.appendChild(sizeLine(d.size));
      if (d.sha256) {
        var sh = el("div", "msha");
        sh.appendChild(el("span", "mk", t("sha")));
        var codeEl = el("code", null, String(d.sha256).slice(0, 12) + "\u2026" + String(d.sha256).slice(-4)); codeEl.title = d.sha256;
        codeEl.setAttribute("dir", "ltr");
        sh.appendChild(codeEl);
        /* No Copy on a row with no Download: a hash you cannot use because you cannot get the file
           is noise. The hash itself stays, as text, with the verified date above it. */
        if (!r.blocked) sh.appendChild(copyBtn(d.sha256));
        r.meta.appendChild(sh);
      }
    };
    var vread = fetch("/api/install/rows?product=" + encodeURIComponent(p.slug), { cache: "no-store" })
      .then(readJson)
      .then(function (d) {
        var byPlat = {};
        (d && d.rows ? d.rows : []).forEach(function (x) { byPlat[x.platform] = x; });
        var err = !d ? "the page could not read its own verification route" : (d.feedError || "");
        rows.forEach(function (r) {
          if (err) {
            clear(r.meta);
            r.vn.textContent = t("unavailable");
            r.meta.appendChild(pill(t("unavailable")));
            r.meta.appendChild(el("p", "mnote", err));
            return;
          }
          paint(r, byPlat[r.plat]);
          /* the number the summary carries is the same one the row carries, from the same answer */
        });
        var a = byPlat.android;
        if (heroDl && dev === "android" && a && (a.state === "verified" || a.state === "label_stale")) {
          /* The platform stays and the byte count goes: the card directly below carries the size,
             the file name and the hash, so the hero repeats none of it. What a person must not have
             to guess, on the one button they are about to press, is what they are downloading. */
          /* This used to write textContent on the control itself. On a details element that throws
             away the summary and the whole body the control exists to hold, so the moment the
             verification answer arrived on an Android phone the download grid, the version card,
             the size and the hash disappeared - and a desktop never took this branch, which is why
             every desktop frame looked right while the phone had no way to install anything. Write
             the number into the summary's own span, the way the row above does. */
        }
        return d;
      })
      .catch(function () {
        rows.forEach(function (r) {
          clear(r.meta);
          r.vn.textContent = t("unavailable");
          r.meta.appendChild(pill(t("unavailable")));
        });
      });
    if (wv) vread.then(function () {
      /* The web row has no file behind a button of its own, so it keeps asking the feed for a web
         version and shows the number only when the feed answers with a real one. */
      readVersion(p.slug, "web").then(function (res) {
        wv.textContent = (res && /\d+\.\d+/.test(res.version || "")) ? res.version : "\u2014";
      });
    });

    w.appendChild(note());
    var f = el("footer");
    /* No build stamp in the footer: it is a deploy id on a public page. It stays in the meta tag,
       which the post-check and /version.json read, and nowhere a reader can see it. */
    /* A white-label page states the product's licence instead of the store's name, and carries no
       legal row: that row belongs to the store's own pages. */
    if (HUB.brand) {
      f.textContent = HUB.brand.licence || "";
    } else {
      f.textContent = "DATUM";
      /* Same legal row as the index footer; the observer in datum-account.js fills it even though
         this footer is drawn after that script has run. */
      var lg2 = el("span"); lg2.setAttribute("data-datum-legal", "datum-site");
      f.appendChild(document.createTextNode(" · "));
      f.appendChild(lg2);
    }
    w.appendChild(f);
    main.appendChild(w);
  }

  function boot() {
    var q = {};
    try { q = Object.fromEntries(new URLSearchParams(location.search)); } catch (e) {}
    var saved = q.lang || null;
    PERSIST = !q.lang;
    if (!saved) { try { saved = localStorage.getItem("aethon-tl") || localStorage.getItem("aethon-l") || localStorage.getItem("aethon-install-l"); } catch (e) {} }
    /* An Arabic-only product opens in Arabic whatever the phone is set to; the switch still
       changes it, and a link that carries ?lang= wins over both. */
    if (!saved && HUB.brand && HUB.brand.lang) saved = HUB.brand.lang;
    if (!saved) { try {
      var ls = navigator.languages || [navigator.language];
      for (var i = 0; i < ls.length && !saved; i++) {
        var s = String(ls[i] || "").trim().toLowerCase().replace(/_/g, "-"), hit = null, p = s.split("-")[0];
        for (var j = 0; j < LANGS.length; j++) { if (LANGS[j].toLowerCase() === s) { hit = LANGS[j]; break; } }
        for (var k = 0; !hit && k < LANGS.length; k++) { if (LANGS[k].toLowerCase() === p) { hit = LANGS[k]; break; } }
        if (hit) saved = hit;
      }
    } catch (e) {} }
    var theme = q.theme === "light" ? "light" : q.theme === "dark" ? "dark" : "dark";
    if (!q.theme) { try { theme = localStorage.getItem("aethon-t") === "light" ? "light" : "dark"; } catch (e) {} }
    document.documentElement.dataset.theme = theme;
    var started = false;
    /* The release feed is read once at boot, before the first card is built, so the download links,
       the sizes and the hashes on the first paint are the feed's and not a worker's answer. */
    primeFeed();
    var start = function () { if (started) return; started = true; setLang(LANGS.indexOf(saved) >= 0 ? saved : "en"); BOOTED = true; };
    var wait = setTimeout(start, 400);
    detectArch().then(function (a) { ARCH = a; clearTimeout(wait); start(); });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();

/* accent.js - THE definition of the system accent. Loaded in the head of every page that paints it, so
   the first paint already carries the chosen colour instead of flashing the default and correcting itself.
   Why a file: on 2026-12-12 the same ten colours were written out in four places - a table in index.html,
   eleven [data-pal] rules in the palette stylesheet, the PALC list, and the :root default. The setup lane
   audited the tree and found all of them. A colour defined twice is a colour that will disagree with
   itself on the page nobody looked at. So: one table, one resolver, one applier; everything else reads it.
   The values are the setup lane's colours.ts, second revision: chroma 86, lightness solved per hue so ink
   on top still holds (4.7 light, 4.05 night), violet moved to 258, clay to 8, burnt orange to 26 and ochre
   taken as a gold so no two rows read as one colour twice. Copy this table; never re-derive it elsewhere.
   The id in storage is a choice a person made in setup. Nothing in this file invents one. */
(function(){
 var KEY='orion.accent', DEF=17;   /* an untouched install wears what Windows wears: #0078d4 */
 /* 48 rows, Microsoft's own set in Microsoft's own order, read from microsoft/PowerToys
    AppearanceSettingsViewModel.cs (WindowsColorSwatches) at main rather than recalled. night is the Windows
    hex untouched; light is the same hue and saturation with lightness at 86% for a white surface; ink is
    white or near-black, whichever clears 4.5 contrast on the tile - the light warm rows take dark ink, the
    way Windows flips its own accent text. The ar name is the colour's name: data, not UI copy. */
 /* 48 rows, Microsoft's own set in Microsoft's own order, read from microsoft/PowerToys
    AppearanceSettingsViewModel.cs (WindowsColorSwatches) at main rather than recalled. night is the Windows
    hex untouched. light is the same hue and saturation at 86% lightness, except for three rows whose light
    value could not carry a readable label at that lightness - those are darkened until one of the two inks
    clears 4.5, and the row says so below. ink is the label colour on the night tile, inkL on the light tile:
    they are separate because a tile's own lightness decides which ink wins, and one ink per row was how
    three rows shipped a label at 3.6-4.3 contrast on a white surface. */
 var T=[
  {n:1, ar:'ذهبي', night:'#ffb900', light:'#db9f00', ink:'#1a1a1a', inkL:'#1a1a1a'},
  {n:2, ar:'برتقالي', night:'#ff8c00', light:'#db7800', ink:'#1a1a1a', inkL:'#1a1a1a'},
  {n:3, ar:'يوسفي', night:'#f7630c', light:'#c94e07', ink:'#1a1a1a', inkL:'#ffffff'},
  {n:4, ar:'نحاسي', night:'#ca5010', light:'#ae450e', ink:'#ffffff', inkL:'#ffffff'},
  {n:5, ar:'طوبي', night:'#da3b01', light:'#bb3301', ink:'#ffffff', inkL:'#ffffff'},
  {n:6, ar:'مرجاني', night:'#ef6950', light:'#eb4627', ink:'#1a1a1a', inkL:'#1a1a1a'},
  {n:7, ar:'قرمزي', night:'#d13438', light:'#b7292d', ink:'#ffffff', inkL:'#ffffff'},
  {n:8, ar:'أحمر', night:'#ff4343', light:'#ec0000', ink:'#1a1a1a', inkL:'#ffffff'},
  {n:9, ar:'توتي', night:'#e74856', light:'#e22233', ink:'#1a1a1a', inkL:'#ffffff'},
  {n:10, ar:'ياقوتي', night:'#e81123', light:'#c80f1e', ink:'#ffffff', inkL:'#ffffff'},
  {n:11, ar:'وردي', night:'#ea005e', light:'#c90051', ink:'#ffffff', inkL:'#ffffff'},
  {n:12, ar:'خمري', night:'#c30052', light:'#a80047', ink:'#ffffff', inkL:'#ffffff'},
  {n:13, ar:'فوشيا', night:'#e3008c', light:'#c30078', ink:'#ffffff', inkL:'#ffffff'},
  {n:14, ar:'أرجواني', night:'#bf0077', light:'#a40066', ink:'#ffffff', inkL:'#ffffff'},
  {n:15, ar:'بنفسجي', night:'#c239b3', light:'#a7319a', ink:'#ffffff', inkL:'#ffffff'},
  {n:16, ar:'ليلكي', night:'#9a0089', light:'#840076', ink:'#ffffff', inkL:'#ffffff'},
  {n:17, ar:'أزرق', night:'#0078d4', light:'#0067b6', ink:'#ffffff', inkL:'#ffffff'},
  {n:18, ar:'كحلي', night:'#0063b1', light:'#005598', ink:'#ffffff', inkL:'#ffffff'},
  {n:19, ar:'لاڤندر', night:'#8e8cd8', light:'#6967cb', ink:'#1a1a1a', inkL:'#ffffff'},
  {n:20, ar:'نيلي', night:'#6b69d6', light:'#4846cc', ink:'#ffffff', inkL:'#ffffff'},
  {n:21, ar:'جمشتي', night:'#8764b8', light:'#734da8', ink:'#ffffff', inkL:'#ffffff'},
  {n:22, ar:'سحلبي', night:'#744da9', light:'#644291', ink:'#ffffff', inkL:'#ffffff'},
  {n:23, ar:'أوركيدي', night:'#b146c2', light:'#9b38ab', ink:'#ffffff', inkL:'#ffffff'},
  {n:24, ar:'عنابي', night:'#881798', light:'#751483', ink:'#ffffff', inkL:'#ffffff'},
  {n:25, ar:'سماوي', night:'#0099bc', light:'#00809d', ink:'#1a1a1a', inkL:'#ffffff'},
  {n:26, ar:'فولاذي', night:'#2d7d9a', light:'#276b84', ink:'#ffffff', inkL:'#ffffff'},
  {n:27, ar:'فيروزي', night:'#00b7c3', light:'#009da8', ink:'#1a1a1a', inkL:'#1a1a1a'},
  {n:28, ar:'زمردي', night:'#038387', light:'#037174', ink:'#ffffff', inkL:'#ffffff'},
  {n:29, ar:'نعناعي', night:'#00b294', light:'#00997f', ink:'#1a1a1a', inkL:'#1a1a1a'},
  {n:30, ar:'طحلبي', night:'#018574', light:'#017264', ink:'#ffffff', inkL:'#ffffff'},
  {n:31, ar:'أخضر', night:'#00cc6a', light:'#00af5b', ink:'#1a1a1a', inkL:'#1a1a1a'},
  {n:32, ar:'غابي', night:'#10893e', light:'#0e7635', ink:'#ffffff', inkL:'#ffffff'},
  {n:33, ar:'فضي', night:'#7a7574', light:'#696564', ink:'#ffffff', inkL:'#ffffff'},
  {n:34, ar:'فحمي', night:'#5d5a58', light:'#504d4c', ink:'#ffffff', inkL:'#ffffff'},
  {n:35, ar:'دخاني', night:'#68768a', light:'#596577', ink:'#ffffff', inkL:'#ffffff'},
  {n:36, ar:'رصاصي', night:'#515c6b', light:'#464f5c', ink:'#ffffff', inkL:'#ffffff'},
  {n:37, ar:'صخري', night:'#567c73', light:'#4a6b63', ink:'#ffffff', inkL:'#ffffff'},
  {n:38, ar:'حجري', night:'#486860', light:'#3e5953', ink:'#ffffff', inkL:'#ffffff'},
  {n:39, ar:'زيتوني', night:'#498205', light:'#3f7004', ink:'#ffffff', inkL:'#ffffff'},
  {n:40, ar:'عشبي', night:'#107c10', light:'#0e6b0e', ink:'#ffffff', inkL:'#ffffff'},
  {n:41, ar:'رمادي', night:'#767676', light:'#656565', ink:'#ffffff', inkL:'#ffffff'},
  {n:42, ar:'جرافيتي', night:'#4c4a48', light:'#41403e', ink:'#ffffff', inkL:'#ffffff'},
  {n:43, ar:'أردوازي', night:'#69797e', light:'#5a686c', ink:'#ffffff', inkL:'#ffffff'},
  {n:44, ar:'حديدي', night:'#4a5459', light:'#40484d', ink:'#ffffff', inkL:'#ffffff'},
  {n:45, ar:'مريمي', night:'#647c64', light:'#566b56', ink:'#ffffff', inkL:'#ffffff'},
  {n:46, ar:'سرخسي', night:'#525e54', light:'#475148', ink:'#ffffff', inkL:'#ffffff'},
  {n:47, ar:'كموني', night:'#847545', light:'#72653b', ink:'#ffffff', inkL:'#ffffff'},
  {n:48, ar:'رملي', night:'#7e735f', light:'#6c6352', ink:'#ffffff', inkL:'#ffffff'},
 ];
 function byId(n){for(var i=0;i<T.length;i++)if(T[i].n===Number(n))return T[i];for(var j=0;j<T.length;j++)if(T[j].n===DEF)return T[j];return T[0]}
 function isLight(){try{var d=document.documentElement;return d.classList.contains('light')||d.dataset.theme==='light'}catch(e){return false}}
 /* The ids are not a range: the table is the list. A record that names an id the table no longer has is
    not a choice any more, so it falls back to the default instead of painting a colour nobody can see. */
 function has(n){for(var i=0;i<T.length;i++)if(T[i].n===Number(n))return true;return false}
 function choice(){return resolved().hex}
 /* Move a colour's lightness in HLS and keep its hue and saturation. Used for the soft partner and for the
    wallpaper orbs, so both are the chosen colour rather than a second palette nobody chose. */
 function shift(hex,dl){
  var n=parseInt(String(hex).slice(1),16),r=((n>>16)&255)/255,g=((n>>8)&255)/255,b=(n&255)/255;
  var mx=Math.max(r,g,b),mn=Math.min(r,g,b),h=0,sa=0,l=(mx+mn)/2;
  if(mx!==mn){var d=mx-mn;sa=l>0.5?d/(2-mx-mn):d/(mx+mn);
   h=mx===r?(g-b)/d+(g<b?6:0):mx===g?(b-r)/d+2:(r-g)/d+4;h*=60}
  l=Math.min(0.92,Math.max(0.08,l+dl));
  var a=sa*Math.min(l,1-l);
  function f(k){var x=(k+h/30)%12;return l-a*Math.max(-1,Math.min(x-3,Math.min(9-x,1)))}
  function to(x){return Math.round(255*x).toString(16).padStart(2,'0')}
  return '#'+to(f(0))+to(f(8))+to(f(4));
 }
 function rgbOf(hex){var n=parseInt(String(hex).slice(1),16);return ((n>>16)&255)+','+((n>>8)&255)+','+(n&255)}
 /* The primary button's fill and label, decided by contrast rather than by the colour's name.
    The label is whichever of white and near-black clears more against the accent; the two stops are the
    accent's own hue and saturation with the lightness moved just far enough that the label clears 4.8 on the
    lighter end and 4.6 on the other. Where white wins the fill goes deeper, where near-black wins it goes
    lighter, so every accent a person can pick carries a readable label and no hue is invented.
    Why here: accent.js is the one definition of the accent, and a fill derived anywhere else would be the
    second copy this file exists to prevent. */
 function lum(hex){
  var n=parseInt(String(hex).slice(1),16);
  var c=[((n>>16)&255)/255,((n>>8)&255)/255,(n&255)/255].map(function(v){return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)});
  return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2];
 }
 function con(a,b){var x=lum(a),y=lum(b),hi=Math.max(x,y),lo=Math.min(x,y);return (hi+0.05)/(lo+0.05)}
 /* White label first, as the Windows language does it: the accent keeps its hue and saturation and only its
    lightness goes down, far enough that white clears 4.8 on the lighter end of the gradient. The floor is what
    stops that from turning a pale yellow into a dark olive - below l=0.40 the colour has stopped being the
    colour, so an accent that cannot carry white above the floor keeps its own brightness and takes the
    near-black label instead. Which group a colour lands in is decided by measuring, not by its name. */
 var FILL_FLOOR=0.40;
 function lOf(hex){
  var n=parseInt(String(hex).slice(1),16),r=((n>>16)&255)/255,g=((n>>8)&255)/255,b=(n&255)/255;
  return (Math.max(r,g,b)+Math.min(r,g,b))/2;
 }
 function fillFor(hex){
  if(!/^#[0-9a-f]{6}$/i.test(String(hex||'')))hex='#0078d4';
  var ink='#ffffff', base=hex, ok=false;
  var l0=lOf(hex), deepest=Math.max(0,Math.min(0.84,l0-FILL_FLOOR));
  for(var st=0;st<=deepest+1e-9;st+=0.02){
   var c=shift(hex,-st);
   if(con('#ffffff',c)>=4.8){base=c;ok=true;break}
  }
  if(!ok){
   ink=con('#ffffff',hex)>=con('#1a1a1a',hex)?'#ffffff':'#1a1a1a';
   base=hex;
   if(con(ink,base)<4.8){
    for(var st2=0.02;st2<=0.84;st2+=0.02){
     var up=shift(base,st2),dn=shift(base,-st2);
     if(con(ink,up)>=4.8){base=up;break}
     if(con(ink,dn)>=4.8){base=dn;break}
    }
   }
  }
  var other=shift(base,ink==='#ffffff'?-0.12:0.12);
  if(con(ink,other)<4.6)other=base;
  return {ink:ink,a:base,b:other,w:Math.round(Math.min(con(ink,base),con(ink,other))*100)/100};
 }
 /* The accent in force is the hex in the record, used as given. The 48 rows are a palette of suggestions, not
    a lookup: a colour a person chose is a value, and resolving it to the nearest row turned #d77bff into
    #8e8cd8 and made the accent jump when a picker wrote one thing and this file read another. A record that
    still holds a row number (older installs) is converted once to that row's hex for the current theme. */
 function resolved(){
  var th=isLight()?'light':'night',v=null;
  try{v=localStorage.getItem(KEY)}catch(e){}
  var hex=null;
  if(v&&/^[0-9]+$/.test(v)){var r=byId(parseInt(v,10));hex=th==='light'?r.light:r.night;try{localStorage.setItem(KEY,hex)}catch(e){}}
  else if(v&&/^#[0-9a-f]{6}$/i.test(String(v)))hex=String(v).toLowerCase();
  if(!hex){var d=byId(DEF);hex=th==='light'?d.light:d.night}
  var ink=con('#ffffff',hex)>=con('#1a1a1a',hex)?'#ffffff':'#1a1a1a';
  return {n:nearest(hex).n,hex:hex,soft:shift(hex,th==='light'?-0.16:0.14),ink:ink,theme:th};
 }
 /* A hex that arrives from somewhere else - a look's own accent, the terminal's "accent #rrggbb" - is not a
    new colour and must not become a second source. It resolves to the nearest row in the table, so the
    person's choice stays the record and everything that paints reads one value. */
 function hue(hex){
  var n=parseInt(String(hex).slice(1),16),r=((n>>16)&255)/255,g=((n>>8)&255)/255,b=(n&255)/255;
  var mx=Math.max(r,g,b),mn=Math.min(r,g,b),h=0,d=mx-mn;
  if(d){h=mx===r?((g-b)/d+(g<b?6:0)):mx===g?((b-r)/d+2):((r-g)/d+4);h*=60}
  return h;
 }
 /* Land a hex on a row: gate the candidates by chroma first, then measure RGB distance.
    Why the gate: with ten saturated rows hue alone was enough. At 48 the set contains greys and muted tones,
    and a pale blue-grey (#b9c2cc, saturation 16%) is genuinely closer in RGB to a pale violet than to any
    grey in the set - so distance alone sent a grey to a purple. A desaturated input should land on a
    desaturated row, and only an input that is genuinely mid-chroma is allowed to pick from everything. */
 function hls(hex){
  var n=parseInt(String(hex).slice(1),16),r=((n>>16)&255)/255,g=((n>>8)&255)/255,b=(n&255)/255;
  var mx=Math.max(r,g,b),mn=Math.min(r,g,b),l=(mx+mn)/2,d=mx-mn;
  var s=d?(l>0.5?d/(2-mx-mn):d/(mx+mn)):0;
  return {s:s,l:l};
 }
 /* Display only: which row a hex is closest to, for the swatch's selected state. Never the value. */
 function nearest(hex){
  if(!/^#[0-9a-f]{6}$/i.test(String(hex||'')))return null;
  var src=hls(hex),t=String(hex).slice(1),tr=parseInt(t.slice(0,2),16),tg=parseInt(t.slice(2,4),16),tb=parseInt(t.slice(4,6),16);
  /* 0.25 and 0.55 are the bands the set actually has: below 0.25 the rows are greys and muted stones, above
     0.55 they are colours. An input between the two is allowed the whole table. */
  var cap=src.s<0.25?0.32:(src.s<0.55?0.60:1.01);
  var best=null,bd=1e9,found=0;
  for(var pass=0;pass<2&&!found;pass++){
   var lim=pass?1.01:cap;
   for(var i=0;i<T.length;i++){
    if(hls(T[i].night).s>lim)continue;
    var h=T[i].night.slice(1),r=parseInt(h.slice(0,2),16),g=parseInt(h.slice(2,4),16),b=parseInt(h.slice(4,6),16);
    var d=(tr-r)*(tr-r)+(tg-g)*(tg-g)+(tb-b)*(tb-b);
    if(d<bd){bd=d;best=T[i];found=1}
   }
  }
  return best||T[0];
 }
 /* set() takes an id or a hex and is the only writer of the record. */
 /* set() is the one writer of the accent record. A row id stores that row's hex for the current theme; a hex is
    stored exactly as given, because a colour is a value. Every picker routes through here. */
 function set(v){
  var th=isLight()?'light':'night',hex=null,row=null;
  if(typeof v==='number'||/^[0-9]+$/.test(String(v))){row=byId(v);hex=th==='light'?row.light:row.night}
  else if(/^#[0-9a-f]{6}$/i.test(String(v||'')))hex=String(v).toLowerCase();
  if(!hex)return null;
  try{localStorage.setItem(KEY,hex)}catch(e){}
  apply();
  return {n:row?row.n:nearest(hex).n,hex:hex};
 }
 function apply(){try{
  var d=document.documentElement,r=resolved();
  d.style.setProperty('--ac',r.hex);
  d.style.setProperty('--ac2',r.soft);
  d.style.setProperty('--ac3',r.soft);
  d.style.setProperty('--acRGB',rgbOf(r.hex));
  d.style.setProperty('--ac-ink',r.ink);
  var pf=fillFor(r.hex);
  d.style.setProperty('--pri-ink',pf.ink);
  d.style.setProperty('--pri-a',pf.a);
  d.style.setProperty('--pri-b',pf.b);
  d.style.setProperty('--o19-accent',r.hex);
  d.style.setProperty('--o19-accent-soft',r.soft);
  d.style.setProperty('--o19-accent-ink',r.ink);
  d.dataset.accent=String(r.n);
  var h3=shift(r.hex,0.22),h4=shift(r.hex,-0.12);
  d.style.setProperty('--orb1',r.hex);d.style.setProperty('--orb2',h3);
  d.style.setProperty('--orb3',h4);d.style.setProperty('--orb4',r.soft);
 }catch(e){}}
 window.ORION_ACCENTS=T;
 window.ORION_ACCENT_KEY=KEY;
 window.orionAccentIds=function(){return T.map(function(x){return x.n})};
 window.orionAccentTable=function(){return T.map(function(a){return {n:a.n,ar:a.ar,light:a.light,night:a.night,ink:a.ink,inkL:a.inkL}})};
 window.orionAccent=function(){return resolved().hex};
 window.orionAccentChoice=choice;
 window.orionAccentResolved=resolved;
 window.orionAccentShift=shift;
 window.orionAccentApply=apply;
 window.orionAccentFill=fillFor;
 window.orionAccentContrast=con;
 window.orionAccentSet=set;
 window.orionAccentNearest=function(h){var r=nearest(h);return r?r.n:null};
 apply();
 /* A theme flip changes which hex is right, and it happens as a class change on the root, so it is watched
    rather than asked for at every call site. */
 try{new MutationObserver(apply).observe(document.documentElement,{attributes:true,attributeFilter:['class','data-theme']})}catch(e){}
})();

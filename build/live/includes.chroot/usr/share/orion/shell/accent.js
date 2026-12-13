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
 function choice(){try{var v=parseInt(localStorage.getItem(KEY),10);if(has(v))return v}catch(e){}return DEF}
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
 function resolved(){
  var a=byId(choice()),th=isLight()?'light':'night',hex=th==='light'?a.light:a.night;
  return {n:a.n,hex:hex,soft:shift(hex,th==='light'?-0.16:0.14),ink:th==='light'?(a.inkL||a.ink):a.ink,theme:th};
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
 function set(v){
  var row=(typeof v==='number'||/^[0-9]+$/.test(String(v)))?byId(v):nearest(v);
  if(!row)return null;
  try{localStorage.setItem(KEY,String(row.n))}catch(e){}
  apply();
  return {n:row.n,hex:resolved().hex};
 }
 function apply(){try{
  var d=document.documentElement,r=resolved();
  d.style.setProperty('--ac',r.hex);
  d.style.setProperty('--ac2',r.soft);
  d.style.setProperty('--ac3',r.soft);
  d.style.setProperty('--acRGB',rgbOf(r.hex));
  d.style.setProperty('--ac-ink',r.ink);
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
 window.orionAccentSet=set;
 window.orionAccentNearest=function(h){var r=nearest(h);return r?r.n:null};
 apply();
 /* A theme flip changes which hex is right, and it happens as a class change on the root, so it is watched
    rather than asked for at every call site. */
 try{new MutationObserver(apply).observe(document.documentElement,{attributes:true,attributeFilter:['class','data-theme']})}catch(e){}
})();

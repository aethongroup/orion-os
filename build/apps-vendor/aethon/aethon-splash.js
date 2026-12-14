/* DATUM splash + loading mark. The mark itself is the animation: it rises, a light band
   passes over it, it settles, and a hairline fills underneath. No spinner, no rings.
   API (kept stable for other DATUM properties):
     AethonSplash.play({icon:'/icons/aethon-512.png', bg:'#05060a'|'auto', glow, onDone})
     AethonSplash.busy(element, true|false)   // in-page loading state, same light-band motion
   Auto mode: <script src="/aethon-splash.js" data-icon="/icons/aethon-512.png" data-bg="auto"></script>
   ~2.05s then fades. Tap skips. Never blocks: any error removes the overlay. */
(function(){
  var cl=function(v,a,b){return Math.max(a,Math.min(b,v))},sg=function(t,a,b){return cl((t-a)/(b-a),0,1)};
  var eo=function(x){return 1-Math.pow(1-x,3)};
  var ICON='/icons/aethon-512.png';
  var CSS=[
    '@keyframes aethonSheen{0%{background-position:170% 0}100%{background-position:-70% 0}}',
    '.aethon-sheen{position:absolute;inset:0;pointer-events:none;background-image:linear-gradient(105deg,transparent 40%,rgba(255,255,255,.95) 50%,transparent 60%);background-size:300% 100%;background-repeat:no-repeat;background-position:170% 0;-webkit-mask:var(--amk) center/contain no-repeat;mask:var(--amk) center/contain no-repeat;animation:aethonSheen var(--dur,.9s) ease-in-out var(--delay,.3s) 1 both}',
    '.aethon-busy{display:inline-block;position:relative;width:1.05em;height:1.05em;vertical-align:-.18em;margin-inline-end:.5em}',
    '.aethon-busy i{position:absolute;inset:0;background:var(--amk) center/contain no-repeat;opacity:.95}',
    '.aethon-busy .aethon-sheen{--dur:1.15s;--delay:0s;animation-iteration-count:infinite}'
  ].join('');
  function style(){if(document.getElementById('aethon-anim'))return;
    var s=document.createElement('style');s.id='aethon-anim';s.textContent=CSS;document.head.appendChild(s)}
  function mark(u){return 'url("'+u+'")'}
  function play(o){o=o||{};
    var done=false,root,raf,t0;
    try{
      style();
      var icon=o.icon||ICON;
      var bg=o.bg||'#05060a';
      if(bg==='auto'){try{bg=localStorage.getItem('aethon-t')==='light'?'#f3f5fb':'#06070d'}catch(e){bg='#06070d'}}
      var glowC=o.glow||'rgba(130,140,255,.45)';
      root=document.createElement('div');
      root.setAttribute('aria-hidden','true');
      root.style.cssText='position:fixed;inset:0;z-index:2147483000;background:'+bg+';overflow:hidden;touch-action:manipulation;pointer-events:none;transition:opacity .4s ease';
      var m=Math.min(innerWidth,innerHeight);
      var S=Math.round(m*.40);
      var glow=document.createElement('div');
      glow.style.cssText='position:absolute;left:50%;top:50%;width:'+(S*2.2)+'px;height:'+(S*2.2)+'px;margin:'+(-S*1.1)+'px 0 0 '+(-S*1.1)+'px;border-radius:50%;background:radial-gradient(circle,'+glowC+',transparent 64%);opacity:0;pointer-events:none';
      var box=document.createElement('div');
      box.style.cssText='position:absolute;left:50%;top:50%;width:'+S+'px;height:'+S+'px;margin:'+(-S/2)+'px 0 0 '+(-S/2)+'px;will-change:transform,opacity;opacity:0';
      box.style.setProperty('--amk',mark(icon));
      var base=document.createElement('div');
      base.style.cssText='position:absolute;inset:0;background:var(--amk) center/contain no-repeat';
      var sheen=document.createElement('div');sheen.className='aethon-sheen';
      box.appendChild(base);box.appendChild(sheen);
      var line=document.createElement('div');
      var LW=Math.round(S*.52),LH=2;
      line.style.cssText='position:absolute;left:50%;top:50%;width:'+LW+'px;height:'+LH+'px;margin:'+(S/2+Math.round(S*.16))+'px 0 0 '+(-LW/2)+'px;border-radius:2px;background:linear-gradient(90deg,rgba(130,160,255,.85),rgba(190,140,255,.85));transform:scaleX(0);transform-origin:50% 50%;opacity:0';
      root.appendChild(glow);root.appendChild(box);root.appendChild(line);
      document.body.appendChild(root);
      var finish=function(){if(done)return;done=true;cancelAnimationFrame(raf);
        try{root.style.opacity='0';setTimeout(function(){root.remove();if(o.onDone)o.onDone()},420)}catch(e){}};
      root.addEventListener('click',finish);
      var frame=function(now){
        if(done)return;if(!t0)t0=now;var t=(now-t0)/1000;
        var rise=eo(sg(t,.05,.85));
        var settle=1+.022*Math.sin(Math.PI*sg(t,.85,1.18));
        box.style.opacity=eo(sg(t,.05,.42));
        box.style.transform='translateY('+((1-rise)*Math.round(S*.10))+'px) scale('+(.86+.14*rise)*settle+')';
        glow.style.opacity=eo(sg(t,.10,.85))*.55;
        var f=sg(t,.95,1.75);
        line.style.opacity=f>0?.9:0;
        line.style.transform='scaleX('+eo(f)+')';
        var fade=1-sg(t,1.72,2.05);
        root.style.opacity=fade;
        if(t>=2.05){finish();return}
        raf=requestAnimationFrame(frame)};
      raf=requestAnimationFrame(frame);
      setTimeout(finish,3500);
    }catch(err){try{root&&root.remove()}catch(e){}}
  }
  function busy(el,on){
    try{
      if(!el)return;style();
      var k=el.querySelector('.aethon-busy');
      if(!on){if(k)k.remove();return}
      if(k)return;
      k=document.createElement('span');k.className='aethon-busy';k.setAttribute('aria-hidden','true');
      k.style.setProperty('--amk',mark(ICON));
      k.innerHTML='<i></i><span class="aethon-sheen"></span>';
      el.insertBefore(k,el.firstChild);
    }catch(e){}
  }
  window.AethonSplash={play:play,busy:busy,next:function(){return 0}};
  var cs=document.currentScript;
  if(cs&&cs.getAttribute('data-icon')){
    var go=function(){play({icon:cs.getAttribute('data-icon'),bg:cs.getAttribute('data-bg')||undefined,glow:cs.getAttribute('data-glow')||undefined})};
    if(document.body)go();else document.addEventListener('DOMContentLoaded',go)}
})();

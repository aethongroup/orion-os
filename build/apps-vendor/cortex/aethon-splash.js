/* DATUM shared splash. Icon only, no text. 3 styles (assemble, bloom, flip), rotated on every launch.
   Usage: <script src="aethon-splash.js"></script> then AethonSplash.play({icon:'icon-512.png'});
   or auto: <script src="aethon-splash.js" data-icon="icon-512.png" data-bg="#05060a" data-glow="rgba(130,140,255,.55)"></script>
   Plays ~1.5s then fades out (total ~2.1s). Tap/click skips. It keeps moving under prefers-reduced-motion
   (by design, standing rule); it never blocks the app: any error removes the overlay. */
(function(){
  var KEY='aethon_splash_i', N=4;
  /* Four variants, one per launch, in order 1-2-3-4-1. The position is kept in localStorage
     under a name that does not change between builds, so a new version never resets the cycle.
     Variants 1-4 come from the animation set when its files are present; until then each one
     plays the built-in drawing of the same variant, so the order and the count are real either way. */
  function next(){var last=-1;try{var v=parseInt(localStorage.getItem(KEY),10);if(v>=0&&v<N)last=v}catch(e){}
    var i=(last+1)%N;try{localStorage.setItem(KEY,String(i))}catch(e){}return i}
  function assetUrl(i){try{var m=window.CORTEX_ANIM;if(!m)return null;
    var phone=innerWidth<=600&&m.mobile;var list=(phone?m.mobile:m.web)||m.web;
    return (list&&list[String(i+1)])||null}catch(e){return null}}
  var cl=function(v,a,b){return Math.max(a,Math.min(b,v))},sg=function(t,a,b){return cl((t-a)/(b-a),0,1)};
  var eo=function(x){return 1-Math.pow(1-x,3)};
  var bk=function(x){var k=1.9;return 1+(k+1)*Math.pow(x-1,3)+k*Math.pow(x-1,2)};
  function playAsset(url,bg,onDone){
    var root=document.createElement('div');
    root.setAttribute('aria-hidden','true');root.setAttribute('data-aethon-splash','1');
    root.style.cssText='position:fixed;inset:0;z-index:2147483000;background:'+(bg||'#000000')+';overflow:hidden;touch-action:manipulation;transition:opacity .45s ease;display:grid;place-items:center';
    var v=document.createElement('video');
    v.src=url;v.muted=true;v.playsInline=true;v.autoplay=true;v.setAttribute('playsinline','');v.setAttribute('muted','');
    v.style.cssText='width:100%;height:100%;object-fit:contain;-webkit-mask-image:radial-gradient(closest-side,#000 78%,transparent 100%);mask-image:radial-gradient(closest-side,#000 78%,transparent 100%)';
    root.appendChild(v);document.body.appendChild(root);
    var done=false;
    var finish=function(){if(done)return;done=true;try{root.style.opacity='0';setTimeout(function(){root.remove();onDone&&onDone()},400)}catch(e){}};
    /* the app is already live behind it: nothing waits, a tap goes straight through */
    setTimeout(function(){try{root.style.pointerEvents='none'}catch(e){}},500);
    document.addEventListener('pointerdown',finish,true);
    v.addEventListener('error',function(){document.removeEventListener('pointerdown',finish,true);finish()});
    v.addEventListener('ended',function(){document.removeEventListener('pointerdown',finish,true);finish()});
    try{v.playbackRate=1.9;var pr=v.play();if(pr&&pr.catch)pr.catch(function(){finish()})}catch(e){finish()}
    setTimeout(function(){document.removeEventListener('pointerdown',finish,true);finish()},2100);  /* never hold the app for a clip that runs long */
    return true;
  }
  function play(o){o=o||{};
    var done=false,root,raf,t0,style;
    try{
      var idx=(typeof o.style==='number')?o.style:next();
      var au=assetUrl(idx);
      if(au&&typeof o.style!=='number'){if(playAsset(au,o.bg,o.onDone))return}
      var bg=o.bg||'#05060a',glowC=o.glow||'rgba(130,140,255,.55)';
      root=document.createElement('div');
      root.setAttribute('aria-hidden','true');root.setAttribute('data-aethon-splash','1');
      root.style.cssText='position:fixed;inset:0;z-index:2147483000;background:'+bg+';overflow:hidden;touch-action:manipulation;transition:opacity .45s ease';
      var m=Math.min(innerWidth,innerHeight);
      var S=Math.round(m*.46);
      var glow=document.createElement('div');
      glow.style.cssText='position:absolute;left:50%;top:50%;width:'+(S*1.9)+'px;height:'+(S*1.9)+'px;margin:'+(-S*.95)+'px 0 0 '+(-S*.95)+'px;border-radius:50%;background:radial-gradient(circle,'+glowC+',transparent 62%);opacity:0;pointer-events:none';
      var box=document.createElement('div');
      box.style.cssText='position:absolute;left:50%;top:50%;width:'+S+'px;height:'+S+'px;margin:'+(-S/2)+'px 0 0 '+(-S/2)+'px;perspective:'+(S*2.6)+'px';
      var rings=[0,1].map(function(){var r=document.createElement('div');
        r.style.cssText='position:absolute;left:50%;top:50%;width:'+S+'px;height:'+S+'px;margin:'+(-S/2)+'px 0 0 '+(-S/2)+'px;border-radius:50%;border:2px solid '+(o.ring||'rgba(170,190,255,.7)')+';opacity:0;pointer-events:none';return r});
      var N=idx===0?6:1,ls=[];
      for(var i=0;i<N;i++){var d=document.createElement('div');
        d.style.cssText='position:absolute;inset:0;background:url('+(o.icon||'icon-512.png')+') center/contain no-repeat;opacity:0;will-change:transform,opacity'+(N>1?';clip-path:inset(0 '+(100-(i+1)*100/N)+'% 0 '+(i*100/N)+'%)':'');
        box.appendChild(d);ls.push(d)}
      root.appendChild(glow);rings.forEach(function(r){root.appendChild(r)});root.appendChild(box);
      document.body.appendChild(root);
      var finish=function(){if(done)return;done=true;cancelAnimationFrame(raf);try{root.style.opacity='0';setTimeout(function(){root.remove();if(o.onDone)o.onDone()},470)}catch(e){}};
      root.addEventListener('click',finish);
      var frame=function(now){
        if(done)return;if(!t0)t0=now;var t=(now-t0)/1000*(o.speed||1);
        var fade=1-sg(t,1.75,2.1);
        if(idx===0){
          ls.forEach(function(d,i){var s=.05+i*.1,r=eo(sg(t,s,s+.7)),dir=i%2?1:-1;
            d.style.opacity=r;d.style.transform='translate('+((1-r)*dir*S*.18)+'px,'+((1-r)*dir*-S*.4)+'px) rotate('+((1-r)*dir*10)+'deg) scale('+(.7+.3*r)+')'});
          var f=sg(t,1.0,1.4);glow.style.opacity=Math.sin(f*Math.PI)*.9;
          rings[0].style.opacity=(f>0&&f<1)?(1-f)*.8:0;rings[0].style.transform='scale('+(1+f*.9)+')';
        }else if(idx===1){
          var r2=sg(t,.05,1.05),e=bk(r2),l=ls[0];l.style.opacity=eo(sg(t,.05,.45));
          l.style.transform='scale('+(.35+.65*e)+')';l.style.filter='blur('+((1-eo(r2))*S*.06)+'px)';
          glow.style.opacity=eo(sg(t,0,.7))*(.5+.3*Math.sin(t*3));
          [.45,.7].forEach(function(s,k){var q=sg(t,s,s+.8);rings[k].style.opacity=(q>0&&q<1)?(1-q)*.8:0;rings[k].style.transform='scale('+(.9+q*1.6)+')'});
        }else if(idx===3){
          var l4=ls[0],ir=sg(t,.05,1.0);
          l4.style.opacity=eo(sg(t,.05,.4));
          l4.style.transform='scale('+(1.45-.45*eo(ir))+')';
          l4.style.clipPath='circle('+((.06+.94*eo(ir))*72)+'% at 50% 50%)';
          l4.style.filter='brightness('+(1+.5*Math.sin(sg(t,.6,1.5)*Math.PI))+')';
          var q4=sg(t,.1,1.1);rings[0].style.opacity=(q4>0&&q4<1)?(1-q4)*.85:0;
          rings[0].style.transform='scale('+(1.5-q4*1.1)+')';
          glow.style.opacity=eo(sg(t,.3,1.2))*.55;
        }else{
          var r3=eo(sg(t,.05,.95)),l3=ls[0];l3.style.opacity=eo(sg(t,.05,.35));
          l3.style.transform='rotateY('+((1-r3)*-100)+'deg) rotateX('+((1-r3)*20)+'deg) scale('+(.8+.2*r3)+')';
          l3.style.clipPath='circle('+((.1+.9*eo(sg(t,.05,.85)))*75)+'% at 50% 50%)';
          var q3=sg(t,.8,1.4);l3.style.filter='brightness('+(1+1.1*Math.sin(q3*Math.PI))+') saturate('+(1+.5*Math.sin(q3*Math.PI))+')';
          glow.style.opacity=eo(sg(t,.55,1.3))*.6;
        }
        box.style.opacity=fade;glow.style.opacity=parseFloat(glow.style.opacity||0)*fade;
        if(t>=2.1){finish();return}
        raf=requestAnimationFrame(frame)};
      raf=requestAnimationFrame(frame);
      setTimeout(finish,3500/(o.speed||1));  /* hard safety: never block the app */
    }catch(err){try{root&&root.remove()}catch(e){}}
  }
  window.AethonSplash={play:play,next:next};
  var cs=document.currentScript;
  if(cs&&cs.getAttribute('data-icon')){
    var go=function(){play({icon:cs.getAttribute('data-icon'),bg:cs.getAttribute('data-bg')||undefined,glow:cs.getAttribute('data-glow')||undefined})};
    if(document.body)go();else document.addEventListener('DOMContentLoaded',go)}
})();

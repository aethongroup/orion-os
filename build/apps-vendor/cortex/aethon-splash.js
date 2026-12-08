/* DATUM shared splash. Icon only, no text. Four styles: 0 assemble, 1 bloom (default), 2 flip, 3 iris.
   The default is fixed - one opening screen per program. Rotation is opt-in: data-rotate="1" on the
   tag, or play({rotate:true}). Pick one with data-style="2" or play({style:2}).
   Usage: <script src="aethon-splash.js"></script> starts it on its own; data-icon, data-bg and
   data-glow are optional. Or call AethonSplash.play({icon:'icon-512.png'}) yourself.
   Plays ~1.5s then fades out (total ~2.1s). It never takes a tap: pointer-events:none for its
   whole life, so the first click reaches the app underneath. It is decoration, not a gate. It keeps moving under prefers-reduced-motion
   (by design, standing rule); it never blocks the app: any error removes the overlay. */
(function(){
  var KEY='aethon_splash_i', N=4;
  var DEFAULT_STYLE=1;   /* bloom: the mark is whole from the first frame - no slices, no reveal clip */
  /* The default mark is INLINE: a background:url(file) has to be fetched and decoded before the first
     overlay frame can contain it, and on a slow device the overlay is up with no mark on it - a blank
     dark window, which is the fault this replaces. This is the same icon-512.png the default used,
     downscaled to 96x96 and carried in the file itself, so the mark cannot be missing. A passed icon
     still wins; it is preloaded with high priority so the same race is as short as it can be. */
  var DEFAULT_MARK='data:image/webp;base64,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';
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
    root.style.cssText='position:fixed;inset:0;z-index:2147483000;background:'+(bg||'#000000')+';overflow:hidden;touch-action:manipulation;pointer-events:none;transition:opacity .45s ease;display:grid;place-items:center';
    var v=document.createElement('video');
    v.src=url;v.muted=true;v.playsInline=true;v.autoplay=true;v.setAttribute('playsinline','');v.setAttribute('muted','');
    v.style.cssText='width:100%;height:100%;object-fit:contain;-webkit-mask-image:radial-gradient(closest-side,#000 78%,transparent 100%);mask-image:radial-gradient(closest-side,#000 78%,transparent 100%)';
    root.appendChild(v);document.body.appendChild(root);
    var done=false;
    var finish=function(){if(done)return;done=true;try{root.style.opacity='0';setTimeout(function(){root.remove();onDone&&onDone()},400)}catch(e){}};
    /* the app is already live behind it: nothing waits, a tap goes straight through */
    v.addEventListener('error',function(){document.removeEventListener('pointerdown',finish,true);finish()});
    v.addEventListener('ended',function(){document.removeEventListener('pointerdown',finish,true);finish()});
    try{v.playbackRate=1.9;var pr=v.play();if(pr&&pr.catch)pr.catch(function(){finish()})}catch(e){finish()}
    setTimeout(function(){document.removeEventListener('pointerdown',finish,true);finish()},2100);  /* never hold the app for a clip that runs long */
    return true;
  }
  function play(o){o=o||{};
    var done=false,root,raf,t0,style;
    /* a passed icon is a file, so put it in flight at high priority before the overlay is built */
    if(o.icon){try{if(!document.querySelector('link[data-ae-splash-preload]')){
      var pl=document.createElement('link');pl.rel='preload';pl.as='image';pl.href=o.icon;
      pl.setAttribute('fetchpriority','high');pl.setAttribute('data-ae-splash-preload','1');
      (document.head||document.documentElement).appendChild(pl);}}catch(e){}}
    try{
      /* One opening screen per program: the same variant every launch, because an app that opens
         differently each time reads as unfinished, and a chosen variant has to be reproducible.
         The other three stay in the tree and are switched on, never rotated into by default:
         play({style:2}) picks one, play({rotate:true}) or data-rotate="1" brings the rotation back. */
      var idx=(typeof o.style==='number')?o.style:(o.rotate?next():DEFAULT_STYLE);
      var au=assetUrl(idx);
      if(au&&typeof o.style!=='number'){if(playAsset(au,o.bg,o.onDone))return}
      var bg=o.bg||'#05060a',glowC=o.glow||'rgba(130,140,255,.55)';
      root=document.createElement('div');
      root.setAttribute('aria-hidden','true');root.setAttribute('data-aethon-splash','1');
      root.style.cssText='position:fixed;inset:0;z-index:2147483000;background:'+bg+';overflow:hidden;touch-action:manipulation;pointer-events:none;transition:opacity .45s ease';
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
        d.style.cssText='position:absolute;inset:0;background:url('+DEFAULT_MARK+') center/contain no-repeat;opacity:0;will-change:transform,opacity'+(N>1?';clip-path:inset(0 '+(100-(i+1)*100/N)+'% 0 '+(i*100/N)+'%)':'');
        box.appendChild(d);ls.push(d)}
      /* a passed icon is an upgrade, not the first paint: the layer is created with the inline mark,
         so it can never be empty, and the file replaces it once it has decoded */
      if(o.icon){try{var up=new Image();up.onload=function(){try{ls.forEach(function(d){d.style.backgroundImage='url('+o.icon+')'})}catch(e){}};up.src=o.icon}catch(e){}}
      root.appendChild(glow);rings.forEach(function(r){root.appendChild(r)});root.appendChild(box);
      document.body.appendChild(root);
      var finish=function(){if(done)return;done=true;cancelAnimationFrame(raf);try{root.style.opacity='0';setTimeout(function(){root.remove();if(o.onDone)o.onDone()},470)}catch(e){}};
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
  /* The tag existing is the whole condition. Requiring data-icon meant a page that loaded this file
     with no attributes got no opening screen at all: no error, no splash, the app just appears. An
     icon, a background and a glow are options, not requirements. */
  if(cs){
    var go=function(){play({icon:cs.getAttribute('data-icon')||undefined,bg:cs.getAttribute('data-bg')||undefined,glow:cs.getAttribute('data-glow')||undefined,
      style:cs.getAttribute('data-style')!==null?parseInt(cs.getAttribute('data-style'),10):undefined,
      rotate:cs.getAttribute('data-rotate')==='1'})};
    if(document.body)go();else document.addEventListener('DOMContentLoaded',go)}
})();

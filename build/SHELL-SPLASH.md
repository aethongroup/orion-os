# The splash that does not lift on a first boot with no network

Written 2026-12-14 from the vendored shell the image carries (stamp `orion-web-v563`,
build `80f2ba51706d`), for the shell lane. The image does not patch the vendored tree: the
provenance file says a change must come from the site source and be re-fetched, so this is a
description of a bug, not a patch.

## What the guest actually does

From run 49243859718's `serial-boot-nonet.log`, on an installed machine booted with no
network:

```
FB_RUNNING=[679 python3 /usr/local/bin/orion-firstboot]
FB_LOG=[12:04:40 first boot starting: 38 programs, 9 of them unavailable on this base
        12:04:46 network check failed: <urlopen error [Errno -3] ...]
FB_FRESH=yes FB_WRITTEN=48s_ago BOOT_UP=140s
NET_STATE=down no-network False
```

The first boot is not hung. It starts, fails its network check six seconds later, writes
`phase=no-network`, and keeps running as a GTK app, which is what a UI process does. The
desktop exists behind the splash: the same run's `firstboot-usable` claim reads "2 windows
after 58s". What never lifts is the shell's splash, so the card the first boot wants to show
is behind it.

## What the splash waits for

Not the network. In `index.html` the boot path is:

```js
async function boot(){
  const my=++bootToken; show('boot'); const el=$('#boot'); bootAt=Date.now();
  if(S.installed && location.hash!=='#setup'){
    try{S.boots++;save(true)}catch(e){}
    if(lockNeeded()){clearSplash();try{login()}catch(e){}return}
    clearSplash();show('desktop');
    try{desktop()}catch(e){try{show('login')}catch(e2){}}
    return;
  }
  setTimeout(function(){
    if(my!==bootToken)return;
    const b=$('#boot');
    if(b&&!b.classList.contains('hidden')){
      clearSplash();
      if(S.installed){ if(lockNeeded())login(); else desktop() }
      else installer(true)
    }
  },12000);
  el.innerHTML = '<div class="bios">…</div><div class="splash" id="sp">…';
}
```

Two things gate the splash, and neither is the network:

1. `S.installed` - local state, read before `boot()`. When it is true the splash is cleared
   in the same turn and the desktop is shown.
2. Otherwise a single 12-second timer that calls `clearSplash()` and then either the desktop
   or `installer(true)`.

So on a machine with no network the splash should lift after twelve seconds at the latest,
whatever the network does. It did not lift after sixty.

## What is not yet known, and is the question for the shell lane

Why `S.installed` was false (or `boot()` was not reached) on a machine that had just been
installed. Two candidates, and the second is the one worth checking first:

- `S.installed` is false because the state was not written, or was written to a place the
  first boot of the installed system does not read. Then `installer(true)` should have run
  and the splash should still have cleared - so this alone does not explain a splash at 60s.
- `boot()` never reached the timer: an exception before it, or `show('boot')` re-running and
  re-arming a fresh splash each time, which would also reset the twelve seconds. `bootToken`
  exists to invalidate a stale timer; if `boot()` is called twice, the second call's timer is
  the live one and the first is discarded, so a repeated `boot()` would push the lift out
  every time.

The self-test already records the shape of this: `window.__fp` carries `splashAt`,
`splashGoneAt`, `appAt`, `postFrames` and `violations`, and `violations` counts frames where
the app interface was visible while the splash was not. A machine that shows the splash and
never the app should be visible in those counters, and they are the first thing to read.

## What the timeout should be measured from

From the shell's own first paint, not from page load and not from any network call: the
splash exists to cover the gap between the first paint and the desktop being ready. Twelve
seconds from `boot()` is already the design. What is missing is a ceiling that survives
`boot()` being called again - a single absolute deadline set once per page load, so a second
`boot()` cannot extend it - and a `clearSplash()` on that deadline that runs even when
`S.installed` is false and the installer path throws.

The machine's own state is the other half: `orion-firstboot` writes `phase=no-network`
within six seconds, so the shell has something true to show a card about long before any
twelve-second ceiling is reached.

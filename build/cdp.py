"""A small CDP client for the shell gates: start a headless Chrome, talk to it, read the page.

Used by check-stack-ghost.py and tour-capsule.py. It spawns its own Chrome on a debugging port
with a throwaway profile, so a gate never depends on a browser someone left running.
"""
import base64, json, os, subprocess, tempfile, threading, time, urllib.request, websocket
class Chrome:
    def __init__(self, W=1440, H=900, port=9601):
        self.W, self.H = W, H
        prof = tempfile.mkdtemp(prefix='cdpprof-')
        self.proc = subprocess.Popen(['google-chrome','--headless=new','--no-sandbox','--disable-gpu','--hide-scrollbars',
            '--remote-debugging-port=%d'%port,'--user-data-dir='+prof,'--window-size=%d,%d'%(W,H),
            '--force-device-scale-factor=1','about:blank'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.ws=None
        for _ in range(80):
            try:
                data=json.load(urllib.request.urlopen('http://127.0.0.1:%d/json'%port,timeout=1))
                page=[t for t in data if t.get('type')=='page'][0]
                self.ws=websocket.create_connection(page['webSocketDebuggerUrl'],timeout=30); break
            except Exception: time.sleep(0.25)
        if not self.ws: raise SystemExit('chrome did not come up')
        self.cv=threading.Condition(); self.pend={}; self.mid=[0]
        self.frames=[]; self.outdir=None; self.stop=threading.Event()
        threading.Thread(target=self._reader,daemon=True).start()
    def _reader(self):
        while not self.stop.is_set():
            try: raw=self.ws.recv()
            except Exception: break
            if not raw: break
            msg=json.loads(raw)
            if 'id' in msg:
                with self.cv:
                    self.pend[msg['id']]=msg; self.cv.notify_all()
            elif msg.get('method')=='Page.screencastFrame':
                p=msg['params']
                if self.outdir:
                    i=len(self.frames)
                    open(os.path.join(self.outdir,'%05d.jpg'%i),'wb').write(base64.b64decode(p['data']))
                    self.frames.append({'i':i,'t':p['metadata']['timestamp']})
                try: self.ws.send(json.dumps({'id':0,'method':'Page.screencastFrameAck','params':{'sessionId':p['sessionId']}}))
                except Exception: pass
    def cmd(self, method, params=None, timeout=25):
        with self.cv:
            self.mid[0]+=1; my=self.mid[0]
        self.ws.send(json.dumps({'id':my,'method':method,'params':params or {}}))
        end=time.time()+timeout
        with self.cv:
            while my not in self.pend:
                if time.time()>end: raise RuntimeError('timeout '+method)
                self.cv.wait(0.2)
            msg=self.pend.pop(my)
        if 'error' in msg: raise RuntimeError(method+': '+json.dumps(msg['error'])[:200])
        return msg.get('result',{})
    def js(self, expr, awaitp=False):
        r=self.cmd('Runtime.evaluate',{'expression':expr,'returnByValue':True,'awaitPromise':awaitp,'userGesture':True})
        return r.get('result',{}).get('value')
    def click(self,x,y,pause=0.08):
        self.cmd('Input.dispatchMouseEvent',{'type':'mouseMoved','x':x,'y':y,'button':'none'}); time.sleep(pause)
        self.cmd('Input.dispatchMouseEvent',{'type':'mousePressed','x':x,'y':y,'button':'left','clickCount':1}); time.sleep(0.05)
        self.cmd('Input.dispatchMouseEvent',{'type':'mouseReleased','x':x,'y':y,'button':'left','clickCount':1})
    def drag(self,x1,y1,x2,y2,steps=14,hold=0.06):
        self.cmd('Input.dispatchMouseEvent',{'type':'mouseMoved','x':x1,'y':y1,'button':'none'}); time.sleep(0.1)
        self.cmd('Input.dispatchMouseEvent',{'type':'mousePressed','x':x1,'y':y1,'button':'left','clickCount':1}); time.sleep(0.12)
        for k in range(1,steps+1):
            self.cmd('Input.dispatchMouseEvent',{'type':'mouseMoved','x':x1+(x2-x1)*k/steps,'y':y1+(y2-y1)*k/steps,'button':'left'})
            time.sleep(hold)
        self.cmd('Input.dispatchMouseEvent',{'type':'mouseReleased','x':x2,'y':y2,'button':'left','clickCount':1}); time.sleep(0.2)
    def xy(self, sel):
        return self.js("(()=>{const e=document.querySelector(%s);if(!e)return null;const b=e.getBoundingClientRect();if(b.width<1||b.height<1)return null;return [Math.round(b.x+b.width/2),Math.round(b.y+b.height/2)]})()"%json.dumps(sel))
    def click_sel(self, sel, settle=0.8):
        p=self.xy(sel)
        if not p: print('  MISS',sel); return False
        self.click(*p); time.sleep(settle); return True
    def tile(self, label, settle=2.4):
        p=self.js("(()=>{const t=[...document.querySelectorAll('.smwrap button')].filter(b=>(b.innerText||'').trim().split('\\n').pop()===%s)[0];if(!t)return null;const b=t.getBoundingClientRect();return [Math.round(b.x+b.width/2),Math.round(b.y+b.height/2)]})()"%json.dumps(label))
        if not p: print('  MISS tile',label); return False
        self.click(*p); time.sleep(settle); return True
    def setup(self):
        self.cmd('Page.enable'); self.cmd('Runtime.enable')
        self.cmd('Emulation.setDeviceMetricsOverride',{'width':self.W,'height':self.H,'deviceScaleFactor':1,'mobile':False})
    def startcast(self, outdir, quality=85):
        self.outdir=outdir
        self.cmd('Page.startScreencast',{'format':'jpeg','quality':quality,'maxWidth':self.W,'maxHeight':self.H,'everyNthFrame':1})
    def stopcast(self):
        self.cmd('Page.stopScreencast'); time.sleep(0.4); self.outdir=None
    def close(self):
        self.stop.set()
        try: self.cmd('Browser.close',timeout=5)
        except Exception: pass
        self.proc.terminate()

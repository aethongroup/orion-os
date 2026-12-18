# The full ORBIT app set in the number-5 language (chunky body, one solid mass, one cut)
# App list taken from the live build's own registry (launcher app keys a_*).
APPS=['files','term','notes','set','mon','calc','about','edit','arc','browse','cam','clock','media','net','pdf','prod','shot','store','view','weather']
NAME={'files':'Files','term':'Terminal','notes':'Notes','set':'Settings','mon':'System Monitor','calc':'Calculator',
 'about':'About ORBIT','edit':'Text Editor','arc':'Archive','browse':'Browser','cam':'Camera','clock':'Clock',
 'media':'Media player','net':'Network','pdf':'PDF viewer','prod':'Product','shot':'Screenshot','store':'Store',
 'view':'Image viewer','weather':'Weather'}
AR={'files':'ملفات','term':'طرفية','notes':'ملاحظات','set':'إعدادات','mon':'مراقب النظام','calc':'آلة حاسبة',
 'about':'حول ORBIT','edit':'محرر النصوص','arc':'أرشيف','browse':'متصفح','cam':'كاميرا','clock':'ساعة',
 'media':'مشغّل الوسائط','net':'شبكة','pdf':'عارض PDF','prod':'المنتج','shot':'لقطة الشاشة','store':'متجر',
 'view':'عارض الصور','weather':'الطقس'}
# one hue per app: light edge, face, shaded side
COL={'files':('#83B9F0','#4C8FE0','#2C67B0'),'notes':('#F9DC85','#F2C14E','#BE8E28'),
 'term':('#5C6476','#3A4150','#1F232C'),'set':('#C6CDD8','#98A2B3','#687182'),
 'mon':('#79DCB4','#3FBF8B','#1F855C'),'calc':('#F8C48C','#F09A4E','#B96A21'),
 'about':('#BCA9F2','#9472E6','#5F3FB0'),'edit':('#CFE79B','#A3CC5E','#6D9633'),
 'arc':('#DCC08C','#B99A55','#7C682F'),'browse':('#9FB6F2','#6E86E8','#3F55A8'),
 'cam':('#B7A0CC','#8A6BA8','#5C4276'),'clock':('#A6E3EA','#5FC3D6','#2A87A0'),
 'media':('#8FDCD2','#43C0B0','#1F8078'),'net':('#A8C2E8','#6D93CC','#3E5F92'),
 'pdf':('#F49A9A','#DC5B5B','#9E2F2F'),'prod':('#A3C6CE','#6C9AA6','#3F646E'),
 'shot':('#C8BCAE','#9A8B7C','#645749'),'store':('#F0A8C8','#DE6FA1','#A33A6C'),
 'view':('#F8A99A','#EE7A63','#B8452F'),'weather':('#B9E2FF','#6FB9F0','#3A7FBF')}
SIL={
 'files':['M2 6.4h6.8l2.4 2.8H22v11.2H2z'],
 'notes':['M5.4 2h9.2l4 4v16H5.4z'],
 'term':['M2.2 4.6h19.6v14.8H2.2z'],
 'set':['M12 3.4a8.6 8.6 0 100 17.2 8.6 8.6 0 000-17.2z','M10.5 1.2h3v3.2h-3z','M10.5 19.6h3v3.2h-3z','M1.2 10.5h3.2v3H1.2z','M19.6 10.5h3.2v3h-3.2z'],
 'mon':['M2.2 4.6h19.6v11.4H2.2z','M9.2 16h5.6v3.6H9.2z','M5.8 19.6h12.4v2.2H5.8z'],
 'calc':['M5.4 1.4h13.2a2.4 2.4 0 012.4 2.4v16.8a2.4 2.4 0 01-2.4 2.4H5.4A2.4 2.4 0 013 20.6V3.8a2.4 2.4 0 012.4-2.4z'],
 'about':['M12 1.6a7.9 7.9 0 100 15.8 7.9 7.9 0 000-15.8z','M7.2 14.4h9.6l2.4 7.4h-5.2L12 18.2l-2 3.6H4.8z'],
 'edit':['M5.6 2.4h12.8a2 2 0 012 2v15.2a2 2 0 01-2 2H5.6a2 2 0 01-2-2V4.4a2 2 0 012-2z'],
 'arc':['M3.6 4.2a1.6 1.6 0 011.6-1.6h13.6a1.6 1.6 0 011.6 1.6v3.8H3.6z','M4.8 8h14.4v11.4a1.8 1.8 0 01-1.8 1.8H6.6a1.8 1.8 0 01-1.8-1.8z'],
 'browse':['M12 2.4a9.6 9.6 0 100 19.2 9.6 9.6 0 000-19.2z'],
 'cam':['M3 8.4a2.4 2.4 0 012.4-2.4h13.2A2.4 2.4 0 0121 8.4v10.2a2.4 2.4 0 01-2.4 2.4H5.4A2.4 2.4 0 013 18.6z','M8.4 3.2h7.2a1.6 1.6 0 011.6 1.6v1.2H6.8V4.8a1.6 1.6 0 011.6-1.6z'],
 'clock':['M12 2.6a9.4 9.4 0 100 18.8 9.4 9.4 0 000-18.8z'],
 'media':['M6 2.6h12a3.4 3.4 0 013.4 3.4v12a3.4 3.4 0 01-3.4 3.4H6a3.4 3.4 0 01-3.4-3.4V6A3.4 3.4 0 016 2.6z'],
 'net':['M12 2.6a3.7 3.7 0 100 7.4 3.7 3.7 0 000-7.4z','M6.2 13.8a3.6 3.6 0 100 7.2 3.6 3.6 0 000-7.2z','M17.8 13.8a3.6 3.6 0 100 7.2 3.6 3.6 0 000-7.2z'],
 'pdf':['M5.4 2.6h13.2v13.4l-4.6 4.6H5.4z'],
 'prod':['M12 2.2l8.4 4.8v10L12 21.8l-8.4-4.8v-10z'],
 'shot':['M3 6a3 3 0 013-3h12a3 3 0 013 3v12a3 3 0 01-3 3H6a3 3 0 01-3-3z'],
 'store':['M13.2 2.6h6a2 2 0 012 2v6l-9.2 9.2a2 2 0 01-2.8 0L3 13.8a2 2 0 010-2.8z'],
 'view':['M12 6.2c4.6 0 8.6 2.8 9.8 5.8-1.2 3-5.2 5.8-9.8 5.8S3.4 15 2.2 12C3.4 9 7.4 6.2 12 6.2z'],
 'weather':['M12.4 6.2a4.6 4.6 0 014.6 4.6v6.8H7.8v-6.8a4.6 4.6 0 014.6-4.6z','M8.2 9.2a3.6 3.6 0 013.6 3.6v4.8H4.6v-4.8a3.6 3.6 0 013.6-3.6z','M4.6 15.4h14.8a2.3 2.3 0 010 4.6H4.6a2.3 2.3 0 010-4.6z'],
}
CUT={
 'files':'M6.2 12.4h11.6v2.2H6.2z',
 'notes':'M8.6 11.6h7v2h-7z',
 'term':'M6.6 8.4 11.4 12l-4.8 3.6v-2.4L8.6 12 6.6 10.8z M12.8 13.6h5.2v1.8h-5.2z',
 'set':'M12 8.2a3.8 3.8 0 100 7.6 3.8 3.8 0 000-7.6z',
 'mon':'M6 9.2h2.4l1.8-2.6 2.4 5.8 1.6-2.6h3.4v2h-2.2l-2.7 4.4-2.4-5.8-1 1.2H6z',
 'calc':'M6 5.2h12v3.8H6z M6.2 11.6h4.6v4.2H6.2z M13.2 11.6h4.6v4.2h-4.6z M6.2 17h4.6v3.2H6.2z M13.2 17h4.6v3.2h-4.6z',
 'about':'M12 5.4a4.1 4.1 0 100 8.2 4.1 4.1 0 000-8.2z',
 'edit':'M8 5.8h2v2H8z M11.2 5.8h5v2h-5z M8 9.6h8.2v1.8H8z M8 12.8h8.2v1.8H8z M8 16h5.4v1.8H8z',
 'arc':'M9.6 12.8h4.8v2.6H9.6z',
 'browse':'M15.6 8.2l-2.2 5.4-5.4 2.2 2.2-5.4z',
 'cam':'M12 9.4a4.3 4.3 0 100 8.6 4.3 4.3 0 000-8.6z',
 'clock':'M10.9 6.4h2.2v6.4h-2.2z M10.9 10.8h5.8v2.2h-5.8z',
 'media':'M9.6 7.6 16.4 12l-6.8 4.4z',
 'net':'M12 4.4a1.9 1.9 0 100 3.8 1.9 1.9 0 000-3.8z',
 'pdf':'M8.4 8.4h7.2v2.4H8.4z M8.4 12.6h4.6v2.2H8.4z',
 'prod':'M11 7.4h2v4.6l3.9 2.3-1 1.8-3.9-2.3-3.9 2.3-1-1.8 3.9-2.3z',
 'shot':'M9.4 5.6h10.2v9.2h-2.6V8.2H9.4z',
 'store':'M15.2 5.4a2 2 0 100 4 2 2 0 000-4z',
 'view':'M12 8.4a3.6 3.6 0 100 7.2 3.6 3.6 0 000-7.2z',
 'weather':'M15.2 7a2.5 2.5 0 100 5 2.5 2.5 0 000-5z',
}
import math
# --- About ORBIT: a flat reading of his four-orb mark (union + dark overlap lenses)
R=6.3; _C=8.1; _D=15.9; _MID=(_C+_D)/2
def _circ(cx,cy,r=R):
    return 'M%.2f %.2fa%.2f %.2f 0 1 0 %.2f 0a%.2f %.2f 0 1 0-%.2f 0z'%(cx-r,cy,r,r,2*r,r,r,2*r)
ORB_UNION=' '.join(_circ(x,y) for x,y in [(_C,_C),(_D,_C),(_C,_D),(_D,_D)])
_h=math.sqrt(R*R-((_D-_C)/2)**2)
def _lens(cx,cy,vert):
    if vert:
        return 'M%.2f %.2fA%.2f %.2f 0 0 1 %.2f %.2fA%.2f %.2f 0 0 1 %.2f %.2fZ'%(cx,cy-_h,R,R,cx,cy+_h,R,R,cx,cy-_h)
    return 'M%.2f %.2fA%.2f %.2f 0 0 1 %.2f %.2fA%.2f %.2f 0 0 1 %.2f %.2fZ'%(cx-_h,cy,R,R,cx+_h,cy,R,R,cx-_h,cy)
ORB_LENS=' '.join([_lens(_MID,_C,True),_lens(_MID,_D,True),_lens(_C,_MID,False),_lens(_D,_MID,False)])
# --- Screenshot: a capture frame with the captured plate inside it
SHOT_BODY='M3 6a3 3 0 013-3h12a3 3 0 013 3v12a3 3 0 01-3 3H6a3 3 0 01-3-3z'
SHOT_HOLE='M5.9 5.9h12.2a1.8 1.8 0 011.8 1.8v8.6a1.8 1.8 0 01-1.8 1.8H5.9a1.8 1.8 0 01-1.8-1.8V7.7a1.8 1.8 0 011.8-1.8z'
SHOT_PIECE='M8.4 8.2h7.2a1.4 1.4 0 011.4 1.4v4.8a1.4 1.4 0 01-1.4 1.4H8.4a1.4 1.4 0 01-1.4-1.4V9.6a1.4 1.4 0 011.4-1.4z'
def paths(a):   # returns (face path with its cut, silhouette for the side/edge, extra layers)
    if a=='about': return ORB_UNION, ORB_UNION, []
    if a=='shot':  return SHOT_BODY+' '+SHOT_HOLE, SHOT_BODY, [(SHOT_PIECE,'D')]
    f,s=body_paths(a); return f, s, []
def _extra(a):
    out=''
    for path,tone in paths(a)[2]:
        L,M,D=COL[a]; out+='<path d="%s" fill="%s"/>'%(path,{'L':L,'M':M,'D':D}[tone])
    return out
def body_paths(a):
    return ' '.join([p for p in SIL[a]]+[CUT[a]]), ' '.join(SIL[a])
def svg(body,size,vb='0 0 24 24'):
    return '<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="%s">%s</svg>'%(size,size,vb,body)
def blend(c1,c2,t):
    a=[int(c1[i:i+2],16) for i in (1,3,5)]; b=[int(c2[i:i+2],16) for i in (1,3,5)]
    return '#%02X%02X%02X'%tuple(int(round(x+(y-x)*t)) for x,y in zip(a,b))
BOT={'files':21.2,'notes':22.0,'term':19.4,'set':22.8,'mon':21.8,'calc':22.0,'about':22.2,'edit':21.6,'arc':21.2,
 'browse':21.6,'cam':21.0,'clock':22.0,'media':21.4,'net':21.0,'pdf':20.6,'prod':21.8,'shot':21.0,'store':19.8,
 'view':17.8,'weather':20.0}
BASE=19.6
def lift(a): return BASE-BOT[a]

# --- per-icon shape exceptions ---------------------------------------------------------------
# The rim is the light copy at -1.3,-1.3 that gives every mark its lit top-left edge. It is
# dropped only where the silhouette it is copied from turns into a different object once the
# copy steps outside it. Each row says which shape, what the rim does to it, and at what size
# the read broke - so the next person can judge whether their case belongs here instead of
# finding a bare special case in the drawing code.
#
#   notes  silhouette M5.4 2h9.2l4 4v16H5.4z, a plain page with a square top-left corner. The
#          rim steps out above and to the left of that corner as a lighter band, and a lighter
#          band over a plain rectangle is a folder tab - Files' tab sits in the same place, so
#          at 40px (the desktop tile) the note read as a second folder. Without the rim the
#          mark is a page with a folded corner and a rule. The dark +2.2,+2.2 copy stays, so
#          the mark still sits on the same shelf as its neighbours. 2026-12-17.
RIM_OMIT={'notes':'plain page silhouette; the rim steps out of the square top-left corner as a folder tab at 40px'}
def rim(a,sil,L):
    if a in RIM_OMIT: return ''
    return '<g transform="translate(-1.3,-1.3)"><path d="%s" fill="%s"/></g>'%(sil,L)
def idle(a,size):
    L,M,D=COL[a]; face,sil,extra=paths(a)
    return svg('<g transform="translate(2.2,2.2)"><path d="%s" fill="%s"/></g>'
               '%s'
               '<path fill-rule="evenodd" d="%s" fill="%s"/>%s'%(sil,D,rim(a,sil,L),face,M,_extra(a)),size)
def hover(a,size):
    L,M,D=COL[a]; face,sil,extra=paths(a); F=blend(M,L,.30)
    return svg('<g transform="translate(12,12) scale(1.09) translate(-12,-12)">'
               '<g transform="translate(2.2,2.2)"><path d="%s" fill="%s"/></g>'
               '%s'
               '<path fill-rule="evenodd" d="%s" fill="%s"/>%s</g>'%(sil,D,rim(a,sil,L),face,F,_extra(a)),size)
def running(a,size):
    L,M,D=COL[a]; face,sil,extra=paths(a); y=lift(a)
    # The glyph sits y units up on the running state. That used to be a wrapper transform around the
    # whole glyph group, and a nested transform is the one construct two SVG renderers can disagree
    # about: on 2026-12-18 the deploy's renderer drew this mark 12.5% narrower than every other
    # renderer on a tree where the shipped files were byte-identical to a render here. The shift is
    # the canvas now - the viewBox starts y higher and the shelf is offset by the same amount so it
    # stays exactly where it was - which is the same picture with no transform to trip on.
    if not y:
        return svg('<g transform="translate(2.2,2.2)"><path d="%s" fill="%s"/></g>'
                   '%s'
                   '<path fill-rule="evenodd" d="%s" fill="%s"/>%s'
                   '<rect x="5.8" y="21.3" width="12.4" height="2.5" rx="1.25" fill="%s"/>'
                   %(sil,D,rim(a,sil,L),face,M,_extra(a),L),size)
    return svg('<g transform="translate(2.2,2.2)"><path d="%s" fill="%s"/></g>'
               '%s'
               '<path fill-rule="evenodd" d="%s" fill="%s"/>%s'
               '<rect x="5.8" y="%.2f" width="12.4" height="2.5" rx="1.25" fill="%s"/>'
               %(sil,D,rim(a,sil,L),face,M,_extra(a),21.3-y,L),size,'0 %.2f 24 24'%(-y))
STATE={'idle':idle,'hover':hover,'running':running}


# --- writer -----------------------------------------------------------------
# The masters are 24x24 viewBox SVG at the drawn size; the shell scales them. Nothing here
# writes a background: the drawing is the shape and its two offset copies, on transparency.
def write_svg(outdir='svg'):
    import os
    os.makedirs(outdir, exist_ok=True)
    n = 0
    for a in APPS:
        for state, fn in STATE.items():
            body = fn(a, 24)
            # fn() returns a full <svg> element; keep it as the master verbatim
            with open(os.path.join(outdir, '%s-%s.svg' % (a, state)), 'w') as f:
                f.write(body)
            n += 1
    return n


if __name__ == '__main__':
    print('orion-appset-gen: wrote %d masters to svg/' % write_svg())

"""Hand-drawn profiles for boots, sleeves, bracers and the five schools' arms."""
from math import sin, cos, tau, pi
from raiment import DYES
from geo import add, scale


def limbs(g, kind, side):
    dye, gleam, shade, silk, gold, hide, skin=DYES[kind]
    male=kind in (1,4)
    edge='ffe9ae' if kind!=3 else 'dfedff'
    dark='201a2d' if kind!=1 else '112448'
    k=1.15 if male else .98
    # Bones point down -Z and +X is the outboard side of each arm.
    def contour(profile, color, stretch=1):
        g.loft([(z,w*k,d*k) for z,w,d in profile],color,n=24)
    def cuff(z,r,depth,col,ratio=.98):
        contour([(z-depth,r*.92,r*.92*ratio),(z-depth*.84,r,r*ratio),
                 (z-.002,r,r*ratio),(z,r*.89,r*.89*ratio)],col)

    g.part('upper'+side)
    cloth=silk if kind in (0,2) else shade
    g.ell((0,0,-.025),(.067*k,.064*k,.076*k),cloth)
    contour([(-.335,.026,.032),(-.31,.041,.041),(-.28,.041,.041),
             (-.246,.048,.048),(-.222,.052,.052),(-.186,.055,.058),
             (-.126,.052,.053),(-.054,.066,.066),(0,.061,.060)],cloth)
    if kind in (0,1,4):
        # Overlapping lamellae, shouldered ridge and bright edge piping.
        for i in range(2 if kind==0 else 3):
            z=.061-i*.044
            r=(.077-i*.004)*k
            n=26
            def flange(t,j):
                radius=r*(.48+.66*j)
                return (radius*cos(t)+.004, radius*sin(t),
                        z-.087*j+.018*(1-j)-.028*j*cos(t))
            rows=[[flange(tau*a/n,j) for a in range(n+1)] for j in (0,.32,.71,.89,.96,1)]
            for a,b,c in zip(rows,rows[1:],[gold if i==0 else hide,dye,shade,gold,edge]):
                g.strip(a,b,c)
            if i==0:
                g.ell((.062*k,0,.008),(.018,.029,.038),gold)
                g.ell((.075*k,0,.012),(.014,.018,.027),gleam)
    else:
        cuff(-.041,.069,.052,dye)
        cuff(-.037,.070,.010,gold)
        cuff(-.088,.069,.009,gold)
        for j in range(3):
            x=.071*k
            g.tube([(x,-.032,-.052-j*.014),(x+.004,.001,-.067-j*.014),
                    (x,.033,-.052-j*.014)],.003,edge)
    cuff(-.158,.057,.025,shade)
    cuff(-.166,.058,.008,gold)
    cuff(-.26,.048,.017,dye)

    g.part('lower'+side)
    g.ell((0,0,0),(.042*k,.042*k,.044*k),cloth)
    contour([(-.315,.022,.023),(-.289,.032,.034),(-.255,.028,.03),
             (-.214,.030,.034),(-.18,.034,.037),(-.13,.042,.042),
             (-.085,.046,.045),(-.06,.048,.048),(0,.038,.038)],shade)
    # Vambrace plates are tapered to the wrist. The dorsal stripe follows its curve.
    cuff(-.034,.052,.035,hide)
    cuff(-.044,.053,.008,gold)
    cuff(-.239,.036,.032,hide)
    cuff(-.244,.037,.011,gold)
    section=[(-.252,.033,.003),(-.203,.036,.020),(-.14,.044,.023),
             (-.076,.050,.031),(-.025,.046,.013),(-.008,.047,.001)]
    for sign in (-1,1):
        mid=[(r*k+.008,0,z) for z,r,w in section]
        border=[(r*k-.004,sign*w*k,z) for z,r,w in section]
        g.strip(mid,border,dye if sign==1 else hide)
        g.tube(border,.003,gold,n=6)
    g.tube(mid,.003,edge,n=6)
    g.ell((.057*k,0,-.083),(.008,.012,.023),gleam)
    # Cupped hand, covered palm, fingers and thumb encircle the hilt.
    g.part('palm'+side)
    g.ell((0,.003,0),(.045*k,.041*k,.045*k),dark)
    for i in range(4):
        x=(i-1.5)*.018*k
        g.ell((x,-.029,.002),(.0105*k,.014*k,(.028+(i%3)*.001)*k),hide,n=12,m=8)
        g.ell((x,-.030,.021),(.0105*k,.013*k,.011*k),gold,n=10,m=6)
    g.tube([(.032*k,.008,.029),(.037*k,-.019,.025),(.016*k,-.039,.011)],
           [.021,.019,.014],hide)

    g.part('thigh'+side)
    # Woven trousers. Hips remain completely covered through a lunge.
    stocking=dark if kind!=2 else '283944'
    g.ell((0,0,-.04),(.086,.086,.10),stocking)
    g.loft([(-.453,.045,.044),(-.429,.055,.057),(-.38,.053,.062),
            (-.325,.061,.066),(-.245,.069,.072),(-.169,.077,.086),
            (-.117,.082,.092),(-.054,.083,.086),(.016,.076,.07)],stocking,n=24,fold=.025,waves=7)
    for z,r,col in ((-.285,.071,hide),(-.30,.072,gold),(-.334,.065,dye)):
        g.loft([(z-.012,r*.94,r),(z,r*.94,r*1.04)],col)
    for sign in (-1,1):
        g.tube([(.068,.033*sign,-.136),(.073,.022*sign,-.221),(.066,.009*sign,-.305),
                (.057,0,-.363)],.0035,gold if sign==1 else dye)
    g.part('shin'+side)
    # The front of the greave is -Y.
    g.ell((0,0,-.009),(.057,.063,.067),stocking)
    g.loft([(-.462,.033,.040),(-.433,.037,.049),(-.394,.038,.043),
            (-.36,.037,.042),(-.307,.04,.043),(-.236,.048,.052),
            (-.173,.059,.064),(-.115,.062,.064),(-.045,.052,.054),(.016,.047,.049)],
           shade,n=26)
    g.ell((0,-.048,-.008),(.054,.031,.066),hide)
    g.ell((0,-.071,-.009),(.031,.011,.039),gold)
    g.ell((0,-.078,-.009),(.018,.009,.026),gleam)
    for sign in (-1,1):
        out=[(sign*x,y,z) for x,y,z in [
            (.004,-.046,-.397),(.026,-.035,-.318),(.040,-.045,-.20),
            (.053,-.036,-.12),(.061,-.02,-.042),(.049,-.044,.034),(.001,-.060,.067)]]
        ridge=[(0,-r,z) for r,z in [(.052,-.397),(.053,-.318),(.071,-.20),
                  (.077,-.12),(.081,-.042),(.083,.034),(.060,.067)]]
        g.strip(ridge,out,dye if sign==1 else hide)
        g.tube(out,.0035,gold,n=6)
    g.tube(ridge,.0034,edge,n=6)
    for z,r in [(-.328,.044),(-.377,.042),(-.104,.064)]:
        g.loft([(z-.011,r,r*1.1),(z,r,r*1.12)],gold,n=20)
    g.part('shoe'+side)
    # Flexible arched instep, raised toe and a level sole.
    g.loft([(-.094,.041,.124,0,-.062),(-.085,.047,.131,0,-.062),
            (-.077,.049,.134,0,-.062),(-.057,.049,.135,0,-.065),
            (-.032,.046,.096,0,-.027),(-.010,.04,.063,0,-.003),
            (.034,.038,.05,0,0)],dark,n=24)
    g.loft([(-.091,.046,.13,0,-.062),(-.082,.048,.134,0,-.062)],hide)
    g.loft([(-.080,.050,.135,0,-.062),(-.076,.050,.135,0,-.062)],gold)
    for sign in (-1,1):
        g.tube([(sign*.045,-.065,-.048),(sign*.028,-.146,-.043),
                (0,-.194,-.058)],.004,gold)


def weapons(g,kind):
    dye,gleam,shade,silk,gold,hide,skin=DYES[kind]
    sparkle='fff6d6' if kind!=3 else 'e5faff'

    def forged(profile):
        # Inner ridge / spine / cutting edge along a curved blade.
        for side in (-1,1):
            edge=[(x,0,z-w) for x,z,w in profile]
            back=[(x,0,z+w) for x,z,w in profile]
            ridge=[(x,side*min(.013,w*.4),z+.24*w) for x,z,w in profile]
            inset=[(x,side*min(.01,w*.35),z-w*.66) for x,z,w in profile]
            g.strip(back,ridge,dye)
            g.strip(ridge,inset,gleam)
            g.strip(inset,edge,sparkle)
            g.tube(ridge,.0027,gold,n=5)
        g.tube(back,.0038,gold,n=5)

    def handle(length):
        g.tube([(-.154,0,0),(-.141,0,0),(.055,0,0),(length,0,0)],
               [.003,.018,.015,.018],hide,n=12)
        for i in range(-3,3):
            x=i*.033
            g.tube([(x,0,0),(x+.007,0,0)],.017,gold,n=10)
        g.ell((-.139,0,0),(.024,.022,.023),gold,n=12,m=8)
        g.ell((-.155,0,0),(.014,.016,.016),gleam,n=10,m=6)

    g.part('weaponR')
    if kind in (0,4):
        handle(.13)
        if kind==0:
            forged([(.086,0,.029),(.18,.003,.033),(.39,.011,.032),(.6,.033,.027),
                    (.75,.063,.021),(.84,.102,.008),(.875,.127,.0001)])
        else:
            forged([(.09,0,.04),(.19,0,.066),(.266,0,.053),(.69,.0,.038),(.878,0,.0001)])
            for s in (-1,1):
                g.tube([(.114,0,.03*s),(.213,0,.101*s),(.35,0,.065*s),(.396,0,.032*s)],
                       [.004,.013,.006,.001],gold)
        for s in (-1,1):
            g.tube([(.083,0,0),(.08,0,.052*s),(.109,0,.091*s),(.162,0,.095*s)],
                   [.02,.019,.013,.001],gold,n=12)
        g.ell((.094,0,0),(.048,.024,.034),gold)
        g.ell((.094,-.021,0),(.029,.012,.018),gleam)
    if kind==1:
        handle(.49)
        g.tube([(.111,0,0),(.415,0,0)],[.021,.026],gold)
        for s in (-1,1):
            profile=[(z*s,r,r*.79,.468,0) for z,r in [
                (.0,.082),(.052,.084),(.073,.073),(.106,.092),(.118,.092),(.132,.069)]]
            g.loft(profile,dye,n=10)
            g.loft(profile[3:5],gold,n=10)
            g.ell((.468,0,.129*s),(.068,.056,.014),silk)
        g.ell((.467,-.066,0),(.062,.015,.072),gold)
        g.ell((.467,-.079,0),(.036,.014,.047),gleam)
        g.part('weaponL')
        # Shield centre is at the left fist. Face is angled towards the opponent.
        for r,y,col in [(1,.015,gold),(.93,0,dye),(.78,-.02,shade),(.7,-.026,silk)]:
            g.ell((0,y,0),(.183*r,.04,.247*r),col)
        for i in range(8):
            a=i*tau/8
            g.tube([(0,-.075,0),(.082*sin(a),-.077,.106*cos(a)),
                    (.158*sin(a),-.026,.214*cos(a))],[.01,.016,.002],gold)
        g.ell((0,-.083,0),(.044,.019,.064),gleam)
    if kind==2:
        g.part('weaponL')
        for s in (-1,1):
            g.tube([(s*x,0,z) for x,z in [(0,0),(.07,0),(.158,-.044),(.248,-.056),
                    (.35,-.035),(.44,.021),(.52,.046),(.57,.027)]],
                   [.019,.016,.026,.024,.018,.012,.011,.002],gold,n=12)
            g.tube([(s*x,0,z) for x,z in [(.08,0),(.175,-.019),(.286,-.008),(.45,.045)]],
                   [.003,.018,.012,.001],gleam)
            g.ell((s*.157,-.018,-.043),(.042,.012,.017),silk)
        # The nocking point and limbs are joined by independently transformed strings.
        for suffix in ('A','B'):
            g.part('string'+suffix)
            g.tube([(0,0,0),(0,0,-1)],.0022,'ffeab6',n=6)
    if kind==3:
        for s in ('R','L'):
            g.part('weapon'+s)
            handle(.336)
            forged([(.191,.008,.012),(.304,0,.063),(.357,-.059,.050),
                    (.372,-.127,.038),(.336,-.207,.021),(.257,-.266,.0001)])
            g.ell((.31,-.017,0),(.036,.011,.036),sparkle)

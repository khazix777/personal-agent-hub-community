"""Original ceremonial field dress. Pattern pieces are laid onto the body in radians/metres."""
from math import cos, exp, pi, sin, tau

# Silk, highlight, shadow, lining, metal, leather, skin.
DYES = [
    ('be2433', 'ff6246', '4a101e', 'fff2d0', 'ffca65', '912b20', 'f8cfbb'),
    ('24518a', '5cc4ed', '101d44', 'd6f0ff', 'ffc568', '45527b', 'dfa888'),
    ('008666', '6de4b8', '123537', 'ffffce', 'ebc562', '82462d', 'ffdfcb'),
    ('522481', 'b985ff', '12102b', 'cebdef', 'b4d6ff', '272a58', 'f5cbbf'),
    ('342943', 'e59940', '100e20', 'ffdb78', 'f6b845', '86380d', 'e8b790'),
]


def blend(a, b, weight):
    return tuple(round(int(a[i:i+2], 16) * (1-weight) + int(b[i:i+2], 16) * weight)
                 for i in (0, 2, 4))


def raiment(g, kind):
    main, bright, dark, lining, gold, leather, skin = DYES[kind]
    male = kind in (1, 4)
    radius = .057 if male else .050

    # Waist, ribs, shoulders and trapezius. The radial tailoring coordinate is
    # shared by the cloth, stitched motifs and raised borders to keep them flush.
    rows = [
        (.841, .100, .106, .061, .065, 0),
        (.872, .153, .156, .090, .091, .008),
        (.939, .183, .180, .117, .116, .012),
        (.987, .172, .174, .112, .111, .009),
        (1.041, .138, .155, .097, .109, .001),
        (1.078, .126, .147, .089, .106, 0),
        (1.114, .116, .141, .085, .100, -.001),
        (1.160, .111, .138, .082, .099, .002),
        (1.211, .121, .151, .088, .106, .004),
        (1.261, .136, .171, .097, .116, .002),
        (1.304, .146, .183, .104, .123, .002),
        (1.353, .159, .196, .113, .130, .002),
        (1.404, .167, .202, .110, .124, .002),
        (1.445, .177, .209, .098, .116, .003),
        (1.470, .177, .204, .087, .103, .004),
        (1.487, .146, .169, .076, .090, .006),
        (1.509, .086, .099, .059, .067, .008),
        (1.522, .049, .058, .046, .054, .006),
    ]

    def body(a, z, lift=0):
        for lo, hi in zip(rows, rows[1:]):
            if z <= hi[0]:
                break
        t = min(1, max(0, (z-lo[0])/(hi[0]-lo[0])))
        def at(i):
            return lo[i] + t*(hi[i]-lo[i])
        x, y = at(1+male), at(3+male)
        # Soft fullness in the chest and a central seam in the fitted bodice.
        fullness = (.012 if male else .033) * exp(-((z-1.347)/.063)**2)
        bust = fullness * exp(-((abs(a)-.453)/.531)**2)
        return (x+lift)*sin(a), at(5)-(y+lift+bust)*cos(a), z

    def fabric(point, width, height, color, flip=False):
        vertices, faces, colors = [], [], []
        for j in range(height+1):
            for i in range(width+1):
                u, v = i/width, j/height
                vertices.append(point(u, v))
                colors.append(color(u, v) if callable(color) else color)
                if i and j:
                    n = len(vertices)-1
                    face = (n-width-2, n-width-1, n, n-1)
                    faces.append(face[::-1] if flip else face)
        g.mesh(vertices, faces, colors)

    def piping(point, color=gold, width=.0023, steps=10):
        g.tube([point(i/steps) for i in range(steps+1)], width, color, n=5)

    def facing(a, b, z0, z1, color, lift=.004, trim=True, count=30, rows=3):
        def panel(u, v):
            t = a+(b-a)*u
            z = z0(t)*(1-v) + z1(t)*v
            return body(t, z, lift+.002*sin(pi*v))
        fabric(panel, count, rows, color)
        if trim:
            piping(lambda u: panel(u, 0), steps=count)
            piping(lambda u: panel(u, 1), steps=count)

    def clasp(z, width, height, lift):
        x, y, z = body(0, z, lift)
        g.ell((x, y, z), (width, .013, height), dark, 14, 8)
        for scale, tint in [(1.03, gold), (.75, dark), (.61, bright)]:
            y -= .006
            edge = [(0, y, z+height*scale), (-width*scale, y, z),
                    (0, y, z-height*scale), (width*scale, y, z)]
            g.mesh(edge+[(0, y-.016, z)], [(i, (i+1)%4, 4) for i in range(4)],
                   [tint, tint, tint, tint, lining if tint == bright else tint], smooth=False)

    g.part('torso')
    fabric(lambda u, v: body((u-.5)*tau, 1.003+v*.519), 40, 33,
           lambda u, v: blend(main, dark, .55-.16*cos(u*16*pi+v*3)))
    g.loft([(1.471, .086, .074), (1.505, radius+.008, radius+.006),
            (1.535, radius, radius, 0, -.004), (1.579, radius, radius, 0, -.01),
            (1.615, radius+.008, radius+.009, 0, -.014),
            (1.648, radius*.88, radius*.85, 0, -.022)], skin)
    # Inner collar, overlapping lapels, and the soft V of the neckline.
    collar = [1.405, 1.372, 1.393, 1.432, 1.396][kind]
    facing(-1.11, 1.11, lambda a: collar+.099*abs(a), lambda a: 1.515,
           skin if kind in (0, 2) else dark, .004, False, 30, 7)
    for s in (-1, 1):
        for j, color in enumerate([lining, dark, gold]):
            def lapel(u, v):
                width = [.267, .087, .033][j]
                d = [0, .267, .354][j]+width*u
                a = (v**1.32)*1.08 + d*(1.38-.48*v)
                return body(s*a, collar+.108*v-.051*d*(1-v), .008+j*.002)
            fabric(lapel, 4, 15, color, flip=s > 0)
            piping(lambda v: lapel(0, v), color=gold if not j else dark, width=.0015)

    # Abdominal lames have a raised rib and double border. Each layer is a
    # separate piece so the shadow below a plate remains visible from the side.
    for j in range(3):
        z = 1.088+j*.055
        def hem(a):
            return z + .037*(1-cos(a)) + (.014 if male else .027)*abs(sin(2*a))
        facing(-pi, pi, hem, lambda a: hem(a)+.056,
               lambda u, v: blend(dark, main, .25+.72*sin(2.65*v)), .007+j*.001, True, 48, 3)
    # Winged cuirass and shoulder straps.
    for s in (-1, 1):
        def breast(u, v, lift=0):
            a = .006+u*1.46
            low = 1.237+.053*u+.022*sin(u*pi)
            high = collar-.018+.052*u
            z = low+(high-low)*v
            contact = .014-.012*u**9
            return body(s*a, z, contact+.008*sin(v*pi)*sin(u*pi)+lift)
        def tint(u, v):
            base = leather if kind == 2 else main
            if kind == 3:
                return blend(dark,base,.23+.59*v)
            return blend(base,dark,.57*(1-v)**2+.2*(.5+.5*cos(5*pi*u-v*2)))
        fabric(breast, 17, 11, tint, flip=s<0)
        piping(lambda u: breast(u, 0), steps=20, width=.004)
        piping(lambda u: breast(u, 1), steps=20, width=.003)
        def shoulder(u, v):
            t = .53+.272*u+.48*v
            return body(s*t, 1.393+v*.105, .009)
        fabric(shoulder, 5, 10, dark if kind==3 else main, s<0)
        piping(lambda v: shoulder(0, v))
        piping(lambda v: shoulder(1, v))
        if kind == 1:
            # Staggered rows of silver-tipped scales.
            for row in range(3):
                for col in range(7):
                    def scale(u, v):
                        a = (col+.8+.36*(row%2)+(u-.5)*.96)/8.4
                        b = .044+row*.23+.23*v+.153*abs(2*u-1)*(1-v)
                        return breast(a, b, .002+.005*sin(u*pi))
                    fabric(scale, 4, 2, lambda u,v:blend(lining, main, v*.82), s<0)
                    piping(lambda u: scale(u, 0), lining, .001, 4)
        else:
            # Changing curvature gives feather, leaf and sickle shapes.
            for j in range(4):
                def feather(u,v):
                    a = .067+.049*j+u*(.87-.124*j)
                    rise = u**[2.38,1,1.28,.81,1.7][kind]
                    b = .065+.153*j+rise*(.68-.072*j)
                    b += (v-.5)*sin(u*pi)*(.245 if kind==2 else .148)
                    return breast(a,b,.003+.004*sin(v*pi))
                colors = [lining, gold, lining, bright]
                if kind == 2:
                    colors = [bright, main, bright, gold]
                if kind == 3:
                    colors = [lining, bright, main, bright]
                fabric(feather, 14, 3, colors[j], s<0)
                piping(lambda u: feather(u,.54), main if j%2==0 else dark,.0012)
    if kind == 2:
        # Cross-body leather baldric, ending at the quiver side.
        def strap(u, v):
            a = .91-1.89*v+.25*(u-.5)
            return body(a, 1.11+.372*v, .014+.016*sin(pi*v))
        fabric(strap, 7, 26, lambda u,v: blend(leather, dark, .27+.26*cos(2*pi*u)))
        for edge in (0, 1):
            piping(lambda v: strap(edge,v), gold,.002,26)
    if kind in (0, 4):
        # Broad pleated sash crossed over the lower rib plates.
        def sash(u,v):
            a = (u-.5)*3.52
            return body(a, 1.119+.047*v+.043*sin(a), .014+.004*sin(9*v))
        fabric(sash,28,6,lambda u,v:blend(lining if kind==0 else gold,
                                          main if kind==0 else leather, .27+.24*cos(9*v)))
        piping(lambda u:sash(u,1),gold,.0027,28)
    clasp(1.303, .034, .060, .032)
    clasp(1.388, .016, .025, .022)

    # Individual necklines and textile accents.
    if kind in (1, 3, 4):
        height = [0, 1.533, 0, 1.548, 1.524][kind]
        g.loft([(1.467, .126, .091), (1.506, .083, .073),
                (height, radius+.011, radius+.013, 0, -.004)],
               dark if kind != 1 else main, n=30, fold=.02)
        piping(lambda u: ((radius+.011)*sin(u*tau), -(radius+.013)*cos(u*tau)-.004,
                           height), gold, .003, 34)
        clasp(1.476, .019, .031, .017)
    if kind == 3:
        # Draped cowl with alternating bias folds.
        def cowl(u,v):
            a = (u-.5)*tau
            z = 1.424+.096*v+.017*sin(2*a+v*3)
            r = .093+.012*sin(13*v+3*a)-.022*v
            return (r+.021*(1-v))*sin(a), -(r+.059*(1-v))*cos(a), z
        fabric(cowl,40,10,lambda u,v:blend(main,dark,.46+.29*cos(v*13+u*6*pi)))
        piping(lambda u:cowl(u,1),gold,.0024,40)
        piping(lambda u:cowl(u,0),bright,.003,40)
    if kind in (0, 3):
        # A pair of tied silk streamers. Placed above the back mantle so they
        # remain visible in profile even with the head turned toward the foe.
        for j in (0, 1):
            def scarf(u, v):
                l = ([.46, .35] if kind == 0 else [.61, .45])[j]
                phase = 7*v+.5*j
                return ((j-.5)*(.087+.133*v)+.015*sin(phase),
                        .06+l*v, 1.471-(.10+.12*j)*v+.053*sin(phase)
                        +(.5-u)*(.062+.047*sin(pi*v))-.105*v**6*u+.031*v**8*sin(pi*u))
            fabric(scarf, 5, 16, lambda u,v: blend(main,bright,.25+.17*cos(5*u+v*9)))
            piping(lambda v: scarf(.05,v), gold, .0018, 18)
            piping(lambda v: scarf(.94,v), dark, .002, 18)
    if kind == 4:
        # Sun wheel, suspended behind the shoulder blades.
        def orbit(a, r, y=.229):
            return sin(a)*r, y, 1.384+cos(a)*r
        for r, width, tint in [(.285,.014,dark),(.272,.005,gold),(.298,.006,gold),
                                (.317,.002,bright)]:
            piping(lambda u: orbit(tau*u,r), tint, width, 80)
        for j in range(20):
            angle = j*tau/20
            tip = .386 if j%5==0 else .348 if j%2==0 else .327
            edge = [orbit(angle,.254), orbit(angle-.06,.295), orbit(angle,tip),
                    orbit(angle+.06,.295), orbit(angle,.298,.205)]
            g.mesh(edge,[(i,(i+1)%4,4) for i in range(4)],
                   [gold,leather,lining,gold,bright],smooth=False)

    g.part('pelvis')
    fabric(lambda u,v:body((u-.5)*tau,.841+v*.272),36,16,dark)
    g.ell((0,.004,.907),(.153,.100,.065),dark,24,12)
    # High girdle, crossed obi cords and clasp.
    facing(-pi, pi, lambda a: 1.033+.011*abs(sin(a)),lambda a:1.117+.015*cos(2*a),
           leather if kind==2 else dark, .015, True, 44, 6)
    for s in (-1,1):
        facing(-pi, pi, lambda a:1.065+.015*sin(a)*s,lambda a:1.081+.015*sin(a)*s,
               gold if kind == 4 else main,.022,True,44,2)
        for j in range(4):
            g.ell(body(s*(.47+.311*j),1.097,.025),(.006,.006,.006),gold,8,5)
    clasp(1.078,.044,.054,.031)
    # Side guards overlapping like roof tiles, flared to clear the upper legs.
    for s in (-1,1):
        for j in range(3):
            def lamella(u,v):
                a = .31+2.26*u
                z = 1.066-j*.027-.049*(1-v)
                z += .028*sin(pi*u)+.014*abs(sin(u*pi*2))
                # The leading hip tucks up at the end of a fall.
                if s > 0:
                    z += .065*exp(-((a-1.235)/.47)**2)*(1.08-.60*v)
                flare = .024+.010*(2-j)+.024*(1-v)
                return body(s*a,max(.925,z),flare)[:2]+(z,)
            fabric(lamella,24,5,lambda u,v:blend(main,dark,.19+.7*v),s<0)
            piping(lambda u:lamella(u,0),lining if kind==1 else gold,.0033,24)
            for edge in [0,1]:
                piping(lambda v:lamella(edge,v),gold,.0025,6)
        for j in range(2):
            def strand(v):
                a = .34+1.4*v
                z = 1.068-(.043+.023*j)*sin(pi*v)
                if s>0:
                    z += .052*exp(-((a-1.235)/.40)**2)
                return body(s*a,z,.055+.028*sin(pi*v))
            piping(strand, gold if j==0 else bright,.0022,22)
            for k in range(7):
                g.ell(strand(.20+.1*k),(.004,.004,.005),lining,7,5)

    # A shallow tabard protects the front without cutting across the knees.
    def apron(u,v):
        f = u*2-1
        w = .060+.012*v
        h = [.139,.136,.132,.137,.138][kind]
        return (w*f, -.126-.080*v-.006*cos(f*2*pi+v),
                1.044-v*(h-.062*abs(f)**1.12))
    fabric(apron,18,14,lambda u,v:blend(lining if kind in (0,2) else main,dark,
                                         .18+.14*sin(4*pi*u+v)),True)
    for edge in [0,1]:
        piping(lambda v:apron(edge,v),gold,.003)
    piping(lambda u:apron(u,1),gold,.004,16)
    piping(lambda u:apron(u,.91),main if kind in (0,2) else lining,.0024,16)
    for s in (-1,1):
        def motif(u,v):
            x,y,z=apron(.5+s*(.32*v+.16*(u-.5)*sin(v*pi)),.83-.55*v)
            return x,y-.004,z
        fabric(motif,6,9,main if kind in (0,2) else gold)
    # Each tail follows a folded, billowing sheet. The cloth trails toward +Y,
    # leaving room below the hip for strides and lunges.
    for s in (-1,1):
        for j in range(2):
            def train(u,v):
                phase = 7*v+s*.53
                d = 2*u-1
                # Both pieces emerge inside the obi. The second, shorter strip
                # runs on the outside of the first with an air gap below it.
                travel = v*(1-.22*j)
                fan = 1-(1-travel)**4
                sweep = [.461,.444,.535,.524,.56][kind]
                drop = [.344,.520,.413,.297,.523][kind]
                if kind in (0,2,3) and s>0:
                    drop *= .82
                w = (.041+.082*sin(travel*1.68))*(1-.62*j)
                if kind == 3:
                    w *= 1-.69*v**4
                if kind == 2:
                    w *= 1-.54*v**5
                x = .069+.109*fan+.066*j*fan+.029*sin(5*travel)+w*d
                y = .058+sweep*travel+.011*sin(7*travel+5*u)+.07*j*fan
                z = 1.051-drop*travel+.049*travel*sin(phase)+.05*j*fan
                z += .033*travel*cos(7*u+3*travel)+.067*d*v**5
                return s*x,y,z
            def silk(u,v):
                light = .5+.5*cos(4*pi*u+1.32*v+.78*s)
                if j==1 and kind in (0,2):
                    return blend(lining,leather,.1+.33*light)
                return blend(bright if j else main,dark,.09+.68*light)
            fabric(train,12,21,silk,s>0)
            for edge in (0,1):
                piping(lambda v:train(edge,v),gold,.0025,21)
            for edge in (.94,1):
                piping(lambda u:train(u,edge), gold,.003,12)
            for edge in (.09,.91):
                piping(lambda v:train(edge,v),main if j else bright,.0018,21)
        if kind in (0, 2, 4):
            # Small articulated pendants attached to the belt rather than the legs.
            for j in range(3):
                def cord(v):
                    return (s*(.133+.106*sin(v*1.67)+.022*j),
                            .006+.216*v-.025*j, 1.04-(.209+.054*j)*v)
                piping(cord,gold,.0025,12)
                g.ell(cord(.94),(.010,.010,.014),gold,7,5)
                x,y,z=cord(1)
                plumage = bright if kind == 2 else main if kind == 0 else gold
                def tuft(u,v):
                    return (x+s*.034*v, y+.077*v+(.032*u-.016)*sin(pi*v),
                            z-.087*v+(.027*u-.013)*sin(pi*v))
                fabric(tuft,5,8,lambda u,v:blend(plumage,lining,.35*sin(pi*u)))
    g.part('torso')

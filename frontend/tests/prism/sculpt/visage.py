"""Portrait sculpts in millimetres, centred on the eye line. Only Geo primitives are needed."""
from bisect import bisect_right
from math import asin, atan2, cos, exp, hypot, pi, sin, sqrt, tau
from geo import add, cross, rgb, scale, sub, unit

# Base skin, eye, light facet, lip, base hair, satin highlight and hair tip.
PALETTE = [
    ('f8cfbb', 'af341a', 'ffbe52', 'cc4b4e', '171120', '664355', 'd92f32'),
    ('dfa888', '155581', '80dcff', 'a2554c', '10182f', '546e96', '253962'),
    ('ffdfcb', '008874', '97ffe3', 'dc666f', 'b2a080', 'fff8d8', 'e3f4de'),
    ('f5cbbf', '832398', 'f691ed', 'a72e50', '201427', '9558b3', '8244a2'),
    ('e8b790', 'ae5410', 'ffdd69', '9e5140', 'a0875d', 'fff6cd', 'ffecc3'),
]
GOLD, BRASS, PEARL = 'f5bd64', 'a26128', 'fff5cc'


def mm(p):
    return (p[0]*.001, p[1]*.001, 1.704+p[2]*.001)


def mix(c, d, a):
    c = rgb(c) if isinstance(c,str) else c
    d = rgb(d) if isinstance(d,str) else d
    a = max(0, min(1,a))
    return tuple(round(x+(y-x)*a) for x,y in zip(c,d))


def hermite(a,b,c,d,t):
    return b + .5*t*(c-a+t*(2*a-5*b+4*c-d+t*(3*(b-c)+d-a)))


def sample(data, t):
    u = min(len(data)-2, int(t))
    return tuple(hermite(*v, t-u) for v in zip(data[max(0,u-1)], data[u], data[u+1],
                                                data[min(len(data)-1,u+2)]))


def curve(data, n=5):
    return [sample(data,i/n) for i in range(n*(len(data)-1)+1)]


def line(g, data, radius, color, n=5, steps=4):
    if isinstance(radius,(float,int)):
        radius = [radius]*len(data)
    path = curve([(*v,r) for v,r in zip(data,radius)],steps)
    g.tube([mm(p) for p in path], [max(.00001,p[3]*.001) for p in path], color, n=n)


def oval(g, center, radii, color, n=12, m=8):
    g.ell(mm(center), scale(radii,.001), color, n=n,m=m)


def grid(g, rows, colors, flip=False, wrap=False):
    w = len(rows[0])
    faces = []
    for start in range(0,(len(rows)-1)*w,w):
        for i in range(w if wrap else w-1):
            a,b = start+i,start+(i+1)%w
            faces.append((a,a+w,b+w,b) if flip else (a,b,b+w,a+w))
    g.mesh([mm(p) for row in rows for p in row],faces,colors)


class Face:
    def __init__(self,g,k):
        self.g, self.k = g,k
        self.skin,self.iris,self.fire,self.lip,*self.hair = PALETTE[k]
        self.male = k in (1,4)
        self.eye_open = (1,.73,1.07,.91,.67)[k]
        self.tilt = (5,4,1.8,7,3)[k]
        self.eye_center = (34,34.5,33.5,34.5,35)[k]
        self.eye_width = (20,18.7,20.1,20.3,18.5)[k]
        self.jaw = (0,1,-.25,-.17,1.18)[k]
        j = self.jaw
        # z, half width, forward distance and rear distance, measured in the sagittal plane.
        self.rows = [
            (-124,1,72,-70), (-122,12+4*j,80,-49), (-117,21+7*j,85,-22),
            (-108,33+8*j,88,4), (-96,46+8*j,88,22), (-82,56+8*j,89,40),
            (-66,65+7*j,90,63), (-44,74+4*j,91,83), (-25,79+3*j,91,93),
            (-12,81+2*j,90,98), (0,81+2*j,89,101), (14,82+2*j,90,105),
            (29,83+2*j,91,107), (50,82+2*j,87,105), (72,77,76,97),
            (88,65,62,84), (101,52,45,67), (111,31,24,44), (116,.45,-8,9),
        ]
        self.heights = [r[0] for r in self.rows]

    def section(self,z):
        i = max(0,min(len(self.rows)-2,bisect_right(self.heights,z)-1))
        a,b = self.rows[i],self.rows[i+1]
        t = (z-a[0])/(b[0]-a[0])
        _,w,front,back = sample(self.rows,i+t)
        return w,(back-front)*.5,(front+back)*.5

    def sculpt(self,x,z):
        # Orbital hollows, cheekbones, glabella, nose bridge, tip, alae, philtrum and chin.
        a = abs(x)
        def bell(u,v,w,h):
            return exp(-((a-u)/w)**2-((z-v)/h)**2)
        male = self.male
        return (4.4*bell(44,-23,24,18) - 4.7*bell(34,0,19,13)
                + (3.3+2.3*male)*bell(31,17,23,10) + 2.2*bell(2,15,11,20)
                + (11+2*male)*bell(0,-14,9+male,32)
                + (15.2+male)*bell(0,-37,10.1+male,11.9)
                + (6.5+1.3*male)*bell(10+male,-41,5.6,6)
                - 1.1*bell(0,-55,3.4,6) + 2.2*bell(8,-67,17,15)
                + 1.62*bell(0,-104,18,13) - 1.5*bell(0,-91,19,6))

    def surface(self,x,z):
        w,cy,ry = self.section(z)
        return cy-ry*sqrt(max(0,1-(x/w)**2))-self.sculpt(x,z)

    def point(self,x,z,rise=0):
        return (x,self.surface(x,z)-rise,z)

    def complexion(self,x,z):
        a = abs(x)
        def tint(u,v,w,h):
            return exp(-((a-u)/w)**2-((z-v)/h)**2)
        male = self.male
        col = mix(self.skin,'ffefdc', .34*tint(13,21,56,99))
        col = mix(col,'de625a',(.13 if male else .33)*tint(48,-24,24,14))
        col = mix(col, 'a54551' if not male else '74372f',
                  .33*tint(38,6,26,11) + .14*tint(38,-9,24,6))
        col = mix(col,'c0554d',.28*tint(0,-42,14,8)+.15*tint(0,-77,24,12))
        col = mix(col,'ffefe6',.29*tint(0,-32,4,8)+.23*tint(42,-17,13,5))
        return col

    def cranium(self):
        # Denser samples near the nose and lips. The rear of the skull sits under the hair.
        angles = [i*.016 for i in range(-64,65)]
        angles += [1.024+(tau-2.048)*i/42 for i in range(1,42)]
        rows,cols = [],[]
        for j in range(131):
            z = -124+j*240/130
            w,cy,ry = self.section(z)
            row = []
            for t in angles:
                x = w*sin(t)
                front = cos(t) > 0
                y = cy-ry*cos(t)-(self.sculpt(x,z) if front else 0)
                row.append((x,y,z))
                cols.append(self.complexion(x,z) if front else self.skin)
            rows.append(row)
        grid(self.g,rows,cols,wrap=True)

    def rim(self,s,coords,radii,color,lift=.6,n=5):
        line(self.g,[self.point(s*x,z,lift) for x,z in coords],radii,color,n=n)

    def eye(self,s):
        g = self.g
        male = self.male
        center,w = self.eye_center,self.eye_width
        lining = '261822' if self.k != 2 else '543431'

        def edge(t):
            x = center+w*(2*t-1)
            a = -3+(self.tilt+1)*t
            h = max(0,sin(t*pi))**.83 * self.eye_open
            return x,a-7.2*h,a+10.6*h

        def lens(x,z):
            return .65+2.55*max(0,1-((x-center)/w)**2-(z/14)**2)
        rows,cols = [],[]
        for j in range(23):
            v = j/22
            row = []
            for i in range(65):
                t = i/64
                x,lo,hi = edge(t)
                z = lo+(hi-lo)*v
                row.append(self.point(s*x,z,lens(x,z)))
                iris_r = 8.2 if male else 9.4
                radius = hypot((x-center)/iris_r,(z-.6)/(iris_r*1.12))
                col = mix('fff9ef','deafae',abs(2*t-1)**3*.68)
                col = mix(col,'714961',max(0,v-.58)*1.22)
                if radius < 1:
                    facet = sin(atan2(z-.6,x-center)*23)*.06
                    col = mix(self.iris,self.fire,.41-z*.112+facet)
                    col = mix(col,'281b2e',max(0,(radius-.78)*5.3)+max(0,(.51-radius)*14))
                    col = mix(col,'231324',max(0,z*.15))
                cols.append(col)
            rows.append(row)
        grid(g,rows,cols,flip=s<0)
        for x,z,r,c in [(center-3*s,2.4,1.54,'fffefa'),(center+3*s,-3.6,.85,self.fire)]:
            oval(g,self.point(s*x,z,lens(x,z)+.24),(r,.64,r),c,n=10,m=5)
        # Upper and lower lash lines, raised above the curved lens. Taper to the outer canthus.
        for top in [True,False]:
            path,radii = [],[]
            for i in range(13):
                t = i/12
                x,lo,hi = edge(t)
                z = hi if top else lo
                path.append(self.point(s*x,z,lens(x,z)+.13))
                r = (.17+1.38*t**.67+.91*sin(pi*t))*(.71 if male else 1)
                radii.append(r if top else .18+.42*t**2)
            if top:
                x,lo,z = edge(1)
                path.extend([self.point(s*(x+4),z+1.8,1),self.point(s*(x+8),z+4.1,.85)])
                radii.extend([.84,.02])
            line(g,path,radii,lining if top else '814037',steps=2)
        self.rim(s,[(13,-4),(22,8*self.eye_open),(36,14*self.eye_open),(51,12*self.eye_open),
                    (58,7*self.eye_open)], [.05,.37,.54,.49,.01], '95514f',.5)
        self.rim(s,[(20,-9),(33,-11),(47,-8)], [.06,.72,.04], 'ffe4cd',.45)
        if not male:
            for j in range(4):
                x,lo,z = edge(.76+.064*j)
                line(g,[self.point(s*x,z,lens(x,z)+.4),self.point(s*(x+4),z+2.4,1.6),
                        self.point(s*(x+6+j*.31),z+4.5+j*.27,1.2)], [.75,.48,.02],lining)
        height = (18,14,19,17,13)[self.k]
        if male:
            points = [(10,height+1),(17,height+1),(32,height+6),(48,height+11),(65,height+12)]
            radii = [.54,3.3,3.4,2,.04]
        else:
            points = [(11,height),(24,height+4),(39,height+8),(51,height+9),(63,height+6)]
            radii = [.25,2.34,2.17,1.21,.05]
        brow = ('36202a','231821','7c5d49','391c3e','634224')[self.k]
        self.rim(s,points,radii,brow,1.15,7)
        for j in range(4):
            self.rim(s,[(11+j*2,height-1+j*.54),(14+j*2,height+3+j*.51),
                        (22+j*2,height+5+j*.54)],[.04,.48,.06],brow,.98)

    def lips(self):
        wide = 24 if self.male else 22
        depth = .72 if self.male else 1
        def seam(t):
            return -73.2+(.2 if self.k==4 else 1.8)*t*t+.53*sin(abs(t)*pi*1.6)
        for sign in [-1,1]:
            rows,colors = [],[]
            for j in range(9):
                v = j/8
                row = []
                for i in range(41):
                    t = i/20-1
                    taper = 1-t*t
                    h = 6.9 if sign<0 else 5.2+1.8*exp(-((abs(t)-.3)/.18)**2)
                    z = seam(t)+sign*h*taper*v*depth
                    rise = .3+(1.6*(1-v)+2.49*sin(v*pi))*taper
                    row.append(self.point(t*wide,z,rise))
                    color = mix(self.lip,'f59c91',.54 if sign<0 else .08)
                    color = mix(color,'6e262c',.37*(1-v)**3)
                    colors.append(mix(color,self.skin,.45*v**3+.26*abs(t)**3))
                rows.append(row)
            grid(self.g,rows,colors,flip=sign<0)
        path = [self.point(t*wide,seam(t),2.24-1.64*t*t) for t in (j/10 for j in range(-10,11))]
        line(self.g,path,[.16+.48*sin(i*pi/20) for i in range(21)],'64232b',steps=1)
        if not self.male:
            self.rim(1,[(-9,-76),(-4,-76.5),(0,-76.8)],[.05,.58,.05],'ffd1bd',3.98)

    def ears(self,s):
        g = self.g
        oval(g,(s*80,-2,-19),(12,12,27),self.skin)
        oval(g,(s*83,-11,-17),(6,4,17),'%02x%02x%02x'%mix(self.skin,'a14840',.58))
        line(g,[(s*x,y,z) for x,y,z in [(80,-12,-31),(88,-10,-20),(91,-6,0),(87,-7,7),
                                             (80,-12,6),(77,-14,-5)]],[1,2.3,2.1,2.6,1.7,.5],self.skin)
        oval(g,(s*83,-13,-38),(4.3,3.3,4.3),GOLD)
        oval(g,(s*83,-16,-38),(2.5,1.5,2.5),self.fire)
        if self.male and s==1:
            return
        bottom = (-95,-60,-108,-79,-71)[self.k]
        line(g,[(s*83,-13,-38),(s*86,-24,-48),(s*87,-27,bottom+14)],.84,GOLD)
        for u in (1,-1):
            line(g,[(s*86,-23,-47),(s*(86+4*u),-26,bottom*.52-21),
                    (s*87,-27,bottom+8)],.55,GOLD)
        oval(g,(s*87,-27,bottom+8),(3.3,2.8,9),self.iris)
        oval(g,(s*87,-30,bottom+8),(1.33,1,6),self.fire)

    def paint(self):
        self.cranium()
        self.lips()
        for s in (-1,1):
            self.eye(s)
            self.ears(s)
            self.rim(s,[(4.3,-46.7),(7,-45.6),(10.6,-45.8),(13,-44.9)],
                     [.06,.91,.72,.02],'914b42',.68)
            self.rim(s,[(11,-46),(14,-43),(13,-38)],[.04,.44,.05],'c68870',.57)


def lock(g, path, tones, depth=.54, facing=(0,-1,0), silk=1, detail=4):
    """A shaped lock with glossy ridges. The last coordinate at each control is half-width."""
    shadow,light,tip = tones
    points = curve(path,detail)
    rows,colors = [],[]
    glints = [[] for _ in range(silk)]
    widths = []
    n = 10
    prev = None
    for i,p in enumerate(points):
        t = i/(len(points)-1)
        center = p[:3]
        tangent = unit(sub(points[min(i+1,len(points)-1)][:3],points[max(0,i-1)][:3]))
        width = max(.055,p[3])
        u = unit(cross(facing,tangent))
        if prev is not None and sum(a*b for a,b in zip(prev,u))<0:
            u = scale(u,-1)
        v = unit(cross(tangent,u))
        prev = u
        def surface(a,d=0):
            return add(center,add(scale(u,width*cos(a)),scale(v,(width*depth+d)*sin(a))))
        row = []
        sat = .6+.26*cos(t*tau*1.86-1.8)
        for j in range(n):
            angle = j*tau/n
            row.append(surface(angle))
            shine = abs(sin(angle))**.75 * (sat+.12*cos(8*angle))
            col = mix(shadow,light,.08+shine*.83)
            col = mix(col,tip,max(0,t-.38)**1.34*2)
            colors.append(col)
        rows.append(row)
        for j,s in enumerate(glints):
            s.append(mm(surface(1.12+j*.73+.08*cos(7*t),.34)))
        widths.append(max(.000022,min(.00057,width*.000089))*sin(pi*t)**.45)
    grid(g,rows,colors,wrap=True)
    for j,streak in enumerate(glints):
        shine = '%02x%02x%02x'%mix(light,'ffe4bf',.15)
        g.tube(streak,widths,shine if j==0 else shadow,n=4)


def leaf(g,root,tip,width,tints=(GOLD,BRASS,PEARL),normal=(0,-1,0)):
    """Creased gold filigree or a gemstone with a raised central ridge."""
    along = unit(sub(tip,root))
    side = unit(cross(normal,along))
    mid = add(scale(root,.53),scale(tip,.47))
    a = add(mid,scale(side,width))
    b = add(mid,scale(side,-width))
    heart = add(mid,scale(normal,width*.73))
    back = sub(mid,scale(normal,width*.48))
    pts = [root,a,tip,b,heart,back]
    c,d,e = tints
    faces = [((i+1)%4,i,4) for i in range(4)]+[(i,(i+1)%4,5) for i in range(4)]
    g.mesh([mm(p) for p in pts],faces,[d,c,e,d,e,c],smooth=False)


class Coiffure:
    def __init__(self,face):
        self.g = face.g
        self.k = face.k
        self.tone = face.hair
        self.spark = (face.iris,face.fire,PEARL)
        self.gem = face.fire
        self.silver = ('7a8497','fff8ed','d6eef9')


    def scalp(self):
        g,k = self.g,self.k
        def hairline(u):
            a = abs(u)
            if a < 1.56:
                return 57+7*sin(a*4)-65*(a/1.56)**2
            return -8-76*sin(a-1.56)
        def dome(u,v,r=0):
            h = hairline(u)
            theta = asin(h/132)*(1-v)+pi*.5*v
            return ((94+r)*sin(u)*cos(theta), 8-(115+r)*cos(u)*cos(theta),
                    (132+r)*sin(theta))
        cols,rows = [],[]
        for j in range(-1,22):
            row = []
            for i in range(72):
                u = -pi+i*tau/72
                row.append(dome(u,max(j,0)/21,-19 if j<0 else 0))
                cols.append(mix(self.tone[0],self.tone[1],.27+.1*cos(u*25)))
            rows.append(row)
        grid(g,rows,cols,wrap=True)
        # Fine ridges are pulled into the tie from every angle.
        for s in (-1,1):
            for j in range(13):
                angle = (j+.4)*pi/13
                path = []
                for i in range(6):
                    v = i/6
                    f = angle*(1-v*.23)+.32*sin(v*pi)+.39*v
                    x,y,z = dome(s*f,v,1.63 if k!=3 else 3.6)
                    path.append((x,y,z,(10.1 if j%2 else 12.9)*(1-v)+2.1))
                path.append((s*4,26,129,1.1))
                nx,ny = sin(angle)*s,-cos(angle)
                lock(g,path,self.tone,.61,(nx,ny,.56),silk=1 if j%2 else 0,detail=3)

    def side(self,s):
        # Locks at the temples frame the ears while letting the earring read in profile.
        g,k = self.g,self.k
        def drape(points,shade=None,depth=.41,silk=1):
            lock(g,[(s*x,y,z,w) for x,y,z,w in points],shade or self.tone,depth,silk=silk)
        for i in range(3):
            end = [-158,-94,-185,-116,-128][k]+i*15
            x = [81,83,98,82,91][k]+(9 if s>0 else -1)
            drape([(22+i*18,-56,94-i*9,4),(61+i*9,-67,62-i*8,14-i*1.4),
                   (75+i*4,-56+i*7,16,12-i*1.1),(71+i*7,-48+i*4,max(-34,end*.32),7),
                   (79+i*5,-47+i*7,end*.66,4),(x+i*7,-69+i*18,end,.1)],
                  self.silver if k==1 and i==2 else None,silk=2)
        if k==0:
            drape([(0,-73,106,7),(23,-94,84,16),(58,-93,59,12),(72,-75,18,7),
                   (65,-76,-38,.1)],silk=2)
            if s<0:
                drape([(6,-79,95,7),(12,-101,67,12),(41,-101,47,8),(52,-89,22,.1)])
            else:
                drape([(11,-79,81,10),(28,-98,70,10),(40,-96,35,.1)])
        elif k==1:
            drape([(-12*s,-62,105,8),(20,-89,83,15),(55,-84,60,14),
                   (73,-58,28,4),(70,-45,-33,0)],silk=2)
            if s<0:
                drape([(2,-62,104,11),(22,-103,75,14),(43,-99,54,9),(55,-93,15,1),
                       (58,-86,-10,.04)],self.silver,silk=2)
                drape([(13,-87,92,7),(15,-103,58,7),(25,-104,41,3.5),(14,-98,20,.01)])
        elif k==2:
            drape([(0,-75,103,5),(32,-83,90,17),(64,-83,58,18),(80,-70,19,11),
                   (73,-66,-27,5),(86,-54,-73,.03)],silk=2)
            drape([(2,-86,79,3),(24,-102,61,8),(41,-100,41,5),(62,-75,19,0)])
        elif k==3:
            for i in range(4):
                d = s*-16
                z = (11 if s>0 else -14)+18*cos(i*1.65)
                drape([(d,-24+i*12,121,7),(d+36,-86+i*7,91,23),
                       (42+i*10,-101+i*10,62,17),(56+i*10,-90+i*10,20,10),
                       (58+i*8,-73+i*8,z-38,3.8),(66+i*4,-56+i*7,z-61,.01)],
                      silk=2)
            if s>0:
                drape([(-28,-64,105,10),(-24,-101,69,23),(8,-110,46,14),
                       (22,-103,30,6),(29,-98,13,.05)],silk=2)
                drape([(-28,-64,101,10),(-38,-101,68,15),(-44,-104,43,7),
                       (-57,-91,14,.05)],silk=2)
        else:
            drape([(0,-68,110,8),(21,-89,90,15),(53,-85,70,19),(75,-68,47,12),
                   (76,-56,14,5),(64,-69,-38,.03)],silk=2)
            drape([(2,-66,108,11),(33,-98,81,10),(53,-92,50,7),(59,-86,25,.03)])

        # Loose temple filaments break up the silhouette, curling outwards near the jaw.
        length = (146,84,181,111,134)[k]
        shade = ('852638','3b4b68','f5deae','69347c','eac996')[k]
        for j in range(3):
            n = j-1
            line(g,[(s*(38+6*n),-84,76),(s*(62+4*n),-80,49+6*n),
                    (s*(66+8*n),-74,22),(s*(69+n*8),-64,-27),
                    (s*(66+n*8),-56,-length*.58),
                    (s*(77+7*n),-64,-length*.89),(s*(101+6*n),-76,-length+14*n)],
                 [.11,.65,.67,.58,.54,.42,.02],shade,steps=5)
        # Slim coloured accent locks at the parting.
        if k in (0,1,3):
            side = 1 if k==3 else 0
            line(g,[(s*1,-84,98),(s*19,-109,79),(s*39,-108,66),
                    (s*(47+side*13),-103,48),(s*(44+side*7),-99,24)],
                 [.02,.69,.87,.57,.03],shade,steps=5)

    def curtain(self):
        g,k = self.g,self.k
        for i in range(17):
            a = -1.42+i*2.84/16
            x,y = sin(a),cos(a)
            end = (-120,-171,-457,-99,-436)[k]+22*cos(i*1.5)
            if k==3:
                end -= 36*abs(x)
            size = (12 if k not in (0,1) else 7)
            flow = k in (2,4)
            root = (56*x,13+74*y,94,9)
            bend = 3*cos(i*2.65)
            path = [root,(88*x,15+95*y,53+6*sin(i),16),
                    ((96+bend)*x,17+(108+bend)*y,10,21),
                    ((94+1.5*bend)*x,20+(102+2*bend)*y,-39,19)]
            if flow:
                path += [((105+2*bend)*x,58+103*y,-118,21),
                         ((116+4*bend)*x-9,148+80*y,-210,16),
                         (106*x-37+25*cos(i),183+88*y,end*.81,11),
                         (118*x-71,288+54*y,end,.08)]
            else:
                path += [((101 if k==3 else 81)*x,24+89*y,min(-55,end*.68),size),
                         ((111 if k==3 else 74)*x,29+102*y,end,.08)]
            lock(g,path,self.tone,.59,(x,y,.03),silk=1,detail=3)
            if i%2:
                line(g,[(pt[0]+x*pt[3]*.62,pt[1]+y*pt[3]*.62,pt[2]) for pt in path],
                     [.07]+[.57]*(len(path)-2)+[.02],self.tone[1],n=4,steps=3)

    def bound(self):
        g,k = self.g,self.k
        high = k==1
        y,z = (29,126) if high else (74,104)
        oval(g,(0,y,z),(48,51,44),self.tone[0],22,12)
        for i in range(8):
            t = i/7
            lock(g,[(-14,y+12,z-22,3),(-40,y+19-30*t,z,13),(-22,y+22-49*t,z+36,9),
                    (16,y+17-55*t,z+39,12),(40,y+9-25*t,z+7,12),(24,y,z-19,2)],
                 self.tone,.51,(0,-1,0),silk=i%2,detail=3)
        for h,r,c in [(0,40,BRASS),(5,49,GOLD),(12,51,BRASS),(18,52,GOLD)]:
            points = [(r*sin(i*tau/24),y-r*cos(i*tau/24),z+h) for i in range(25)]
            line(g,points,3 if h==12 else 2,c,n=6,steps=1)
        for s in (-1,1):
            leaf(g,(0,y-51,z+8),(s*55,y-32,z+52),8)
            leaf(g,(s*16,y-48,z+8),(s*87,y-20,z+32),6)
            line(g,[(0,y-27,z+22),(s*71,y-44,z+36),(s*93,y-46,z+38)],[3,2,.35],GOLD)
        leaf(g,(0,y-60,z-7),(0,y-57,z+47),14)
        leaf(g,(0,y-68,z+3),(0,y-68,z+33),7,self.spark)
        if high:
            return
        # A fan of tapered, wind-swept black and vermilion ribbons.
        for j in range(13):
            u = (j-6)/6
            f = sin(j*3.7)
            lock(g,[(u*18,90,110,7),(-14+u*28,132,164+u*18,18),
                    (-48+u*39,206,144+u*38,25),(-64+u*38,263,54+u*45+24*f,22),
                    (-127+u*47,302,-86+u*52,17),(-148+u*40,355,-181+23*f+92*u,10),
                    (-201+u*26,435,-234+76*u+28*f,.06)],
                 self.tone,.72,(-.79,-.64,.04),silk=2)
        for i in range(6):
            f = cos(i*2.57)
            t = sin(i*1.92)
            line(g,[(3*f,87,121),(-19+28*t,122,183+21*f),
                    (-72-18*t,213,177+34*f),(-112+28*t,282,55+51*f),
                    (-158+29*t,318,-81+78*f),(-207+37*t,390,-202+72*f)],
                 [.26,.88,1.13,.86,.59,.02],('9e2334','db4a3b','682137')[i%3],steps=6)
        for s in (-1,1):
            lock(g,[(s*16,112,128,4),(-43+s*34,153,155,7),(-88+s*27,209,92,9),
                    (-133+s*25,282,15+42*s,7),(-210,364,-40+89*s,0)],
                 ('7c0d23','ff9858','ff3a26'),.21,(-1,0,0))

    def wreath(self):
        g,k = self.g,self.k
        # The comb and circlet sit in front of the hairline, following the forehead.
        for s in (-1,1):
            if k in (2,4):
                for i in range(6):
                    t = .14+i*.215
                    x,y,z = 101*sin(t),-111*cos(t),53+13*sin(t*2)
                    root = (s*x,y,z)
                    tip = (s*(x+27+8*i),y+7,z+34+9*sin(i*1.9))
                    leaf(g,root,tip,9 if k==2 else 7)
                    if k==2:
                        leaf(g,(s*(x+5),y-4,z+5),(tip[0],tip[1]-5,tip[2]-6),4,self.spark)
                    oval(g,(s*x,y-4,z),(2.4,2.4,2.4),PEARL)
                line(g,[(0,-114,45),(s*34,-109,59),(s*75,-76,68),(s*107,-34,63)],
                     [1.4,2.4,2.4,1],GOLD)
                line(g,[(0,-111,40),(s*26,-107,48),(s*66,-88,58),(s*102,-45,54)],
                     [1.1,.7,.8,1.2],GOLD)
            if k==0:
                for i in range(4):
                    x,y,z = 83+i*8,-63+i*7,117-i*18
                    leaf(g,(s*66,-91+i*4,49-i*4),(s*x,y,z),6.6)
                    leaf(g,(s*74,-93+i*4,54-i*4),(s*x,y-2,z-6),4,self.spark)
                oval(g,(s*72,-89,48),(6,4,6),GOLD)
                oval(g,(s*72,-93,48),(4,3,4),'ed2d25')
            if k==3 and s==-1:
                tint=('a783ab','ebebff','faebff')
                for i in range(3):
                    leaf(g,(-71,-90,41-i*9),(-124-i*6,-23,101-21*i),7,tint)
                leaf(g,(-74,-92,17),(-72,-92,60),11,tint)
                leaf(g,(-74,-101,24),(-72,-100,52),6,self.spark)
            if k==4:
                # Solar spokes fan behind the crown instead of obscuring the face.
                for j in range(7):
                    a = .154+j*.206
                    r = 187+25*cos(j*pi)-j*2
                    leaf(g,(s*77*sin(a),28,19+84*cos(a)),
                         (s*r*sin(a),37,19+r*cos(a)),12)
                    leaf(g,(s*92*sin(a),14,19+94*cos(a)),
                         (s*(r-24)*sin(a),25,19+(r-24)*cos(a)),6,self.spark)
                line(g,[(s*149*sin(i*.05),32,19+149*cos(i*.05)) for i in range(33)],
                     2.3,GOLD,steps=1)
                leaf(g,(s*149,32,26),(s*149,32,-13),6)
                oval(g,(s*149,27,11),(3.1,3.2,3.1),'fb812e')
        if k in (2,4):
            leaf(g,(0,-115,29),(0,-101,98 if k==2 else 151),12)
            leaf(g,(0,-124,42),(0,-116,83),7,self.spark)
            oval(g,(0,-112,31),(2.9,2.4,3.5),PEARL)
        if k==0:
            leaf(g,(0,-93,29),(0,-94,52),4,('9f2425','ec3c27','ffd276'))

    def sculpt(self):
        self.scalp()
        self.curtain()
        for s in (-1,1):
            self.side(s)
        if self.k in (0,1):
            self.bound()
        self.wreath()


def visage(g,kind):
    g.part('head')
    face = Face(g,kind)
    face.paint()
    Coiffure(face).sculpt()

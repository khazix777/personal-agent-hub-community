"""Small offline mesh builder. Units in metres, +Z up, -Y toward camera."""
import math
from collections import defaultdict
from functools import lru_cache

sin, cos, tau = math.sin, math.cos, math.tau


def add(a,b):
    return tuple(x+y for x,y in zip(a,b))


def sub(a,b):
    return tuple(x-y for x,y in zip(a,b))


def scale(a,s):
    return tuple(x*s for x in a)


def unit(a):
    return scale(a, 1/max(1e-9,math.hypot(*a)))


def cross(a,b):
    x,y,z=a
    i,j,k=b
    return y*k-z*j, z*i-x*k, x*j-y*i


@lru_cache(None)
def rgb(color):
    s=color.lstrip('#')
    if len(s)==3:
        s=''.join(c*2 for c in s)
    return tuple(int(s[i:i+2],16) for i in (0,2,4))


class Geo:
    def __init__(self):
        self.bins=defaultdict(lambda:[[],[],[],[]])
        self.part('torso')

    def part(self, name):
        self.key=name

    def mesh(self, verts, faces, color, smooth=True):
        v,f,c,s=self.bins[self.key]
        j=len(v)
        v.extend(verts)
        f.extend([tuple(q+j for q in p) for p in faces])
        if isinstance(color, str):
            c.extend([rgb(color)]*len(verts))
        else:
            assert len(color)==len(verts), (len(color),len(verts),self.key)
            c.extend([rgb(col) if isinstance(col,str) else col for col in color])
        s.extend([smooth]*len(faces))

    def _ring(self, rings, color):
        n=len(rings[0])
        f=[(j+i,j+(i+1)%n,j+(i+1)%n+n,j+i+n)
           for j in range(0,n*(len(rings)-1),n) for i in range(n)]
        self.mesh([p for r in rings for p in r], f, color)

    def ell(self, center, radii, color, n=20, m=12):
        x,y,z=center
        a,b,c=radii
        rings=[]
        for j in range(m+1):
            u=math.pi*(j/m-.5)
            rings.append([(x+a*sin(tau*i/n)*cos(u), y-b*cos(tau*i/n)*cos(u),
                           z+c*sin(u)) for i in range(n)])
        self._ring(rings,color)

    def loft(self, rows, color, n=32, fold=0, waves=10):
        rings=[]
        for z,rx,ry,*offset in rows:
            x,y=(offset+[0,0])[:2]
            ring=[]
            for i in range(n):
                u=tau*i/n
                a=1+fold*cos(waves*u)
                ring.append((x+rx*a*sin(u),y-ry*a*cos(u),z))
            rings.append(ring)
        self._ring(rings,color)

    def tube(self, points, radius, color, n=8):
        if len(points)<2:
            return
        rings=[]
        u=None
        for j,p in enumerate(points):
            r=radius[j] if isinstance(radius,(list,tuple)) else radius
            tangent=unit(sub(points[min(j+1,len(points)-1)],points[max(0,j-1)]))
            if u is None or math.hypot(*cross(tangent,u))<1.e-5:
                u=(1,0,0) if abs(tangent[0])<.8 else (0,1,0)
            v=unit(cross(tangent,u))
            u=cross(v,tangent)
            rings.append([add(p,add(scale(u,r*cos(i*tau/n)),scale(v,r*sin(i*tau/n))))
                          for i in range(n)])
        self._ring(rings,color)

    def strip(self,a,b,color,smooth=True):
        n=len(a)
        assert n==len(b)
        self.mesh([*a,*b],[(i,i+1,i+1+n,i+n) for i in range(n-1)],color,smooth)

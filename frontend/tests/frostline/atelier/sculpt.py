"""Build both game LODs and a portable rigged glTF in Blender 4.3, offline.
Run from the project root with
blender -b --factory-startup --python-exit-code 1 -P frontend/tests/frostline/atelier/sculpt.py
Coordinates are metres in Three space (+Y up, -Z downhill).
"""
from math import pi, sin, cos, exp
from pathlib import Path
import base64
import json
import struct
import sys

import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE))
from equipment import equipment

OUT = HERE.parents[2] / 'src/modules/frostline/athlete.ts'
ART = Path('.tools/atelier')
ART.mkdir(exist_ok=True, parents=True)
# Bind landmarks. The animated IK supplies independent global bone transforms.
bones = {'hip': (0, 1.03, 0), 'neck': (0, 1.595, -.035)}
bones['belt'] = bones['hip']
parent = {'neck': 'hip', 'belt': 'hip'}
for sign, side in [(-1,'L'), (1,'R')]:
    for name, x, y, p in [('thigh',.104,1.03,'hip'),('shin',.104,.585,'thigh'),
                          ('boot',.104,0,'shin'),('arm',.214,1.482,'hip'),
                          ('fore',.214,1.168,'arm'),('hand',.214,.823,'fore')]:
        bones[name + side] = (x * sign, y, 0)
        parent[name + side] = p if p=='hip' else p + side

def xyz(p):
    return (p[0], -p[2], p[1])

pearl, gold, ember, red, wine = 0xfff4dc, 0xeab265, 0xff5735, 0xe23622, 0x921724
navy, ink, seam, teal = 0x203347, 0x101d2b, 0x425869, 0x255461

def tint(c, brightness):
    return sum(max(0,min(255,round((c>>k & 255)*brightness))) << k for k in [0,8,16])

class Tailor:
    def __init__(self, low):
        self.low = low
        self.points, self.faces, self.shades, self.weights = [], [], [], []

    def point(self, name, p, c, blend=None, gloss=0):
        v = Vector(bones[name]) + Vector(p)
        self.points.append(xyz(v))
        self.shades.append((c>>16, (c>>8)&255, c&255, gloss))
        self.weights.append((name, *(blend or (name,0))))
        return len(self.points)-1

    def surface(self, rows, cap=True, wrap=True):
        n = len(rows[0])
        for prev, row in zip(rows,rows[1:]):
            for j in range(n if wrap else n-1):
                k = (j+1)%n
                self.faces.extend([(prev[j],row[j],row[k]),(prev[j],row[k],prev[k])])
        if cap:
            for j in range(1,n-1):
                self.faces.extend([(rows[0][0],rows[0][j],rows[0][j+1]),
                                   (rows[-1][0],rows[-1][j+1],rows[-1][j])])

    def loft(self, bone, rings, colour, n=12, warp=None, skin=None, gloss=0):
        rows = []
        for i, ring in enumerate(rings):
            y,rx,rz,z,x = (tuple(ring)+(0,0))[:5]
            row = []
            for j in range(n):
                a = 2*pi*j/n
                p = (x+rx*sin(a),y,z-rz*cos(a))
                if warp:
                    p = warp(i,a,*p)
                c = colour(i,j,a) if callable(colour) else colour
                row.append(self.point(bone,p,c,skin(i,a) if skin else None,gloss))
            rows.append(row)
        self.surface(rows)
        return rows

    def piping(self,rows,index,tone):
        # Offset a narrow strip from the very same vertices and weights as
        # the fabric. A rigid tube at a bent joint would detach in deep turns.
        line = []
        for ring in rows:
            v = ring[index]
            bone, second, mix = self.weights[v]
            p = Vector(self.points[v])
            neighbour = Vector(self.points[ring[(index+1)%len(ring)]])
            prev = Vector(self.points[ring[index-1]])
            cross = (neighbour - prev).normalized()
            normal = cross.cross(Vector((0,0,1))).normalized()
            def attach(offset):
                x,y,z = p+normal*.0015+cross*offset
                return self.point(bone,Vector((x,z,-y))-Vector(bones[bone]),tone,(second,mix))
            line.append([attach(-.00155),attach(.00155)])
        self.surface(line,False,False)

    def tube(self, bone, points, radius, colour, n=6):
        path = list(map(Vector, points))
        rows = []
        x = None
        for i,v in enumerate(path):
            y = (path[min(i+1,len(path)-1)] - path[max(i-1,0)]).normalized()
            if x is None:
                x = y.orthogonal().normalized()
            z = x.cross(y).normalized()
            x = y.cross(z)
            rows.append([self.point(bone,v+(x*sin(2*pi*j/n)-z*cos(2*pi*j/n))*radius,
                                    colour,gloss=45) for j in range(n)])
        self.surface(rows)

    def plate(self, bone, sections):
        rows = []
        for z,y,w,c in sections:
            rows.append([self.point(bone,(x,h,z),tone,gloss=65) for x,h,tone in
                         [(-w,y,c),(w,y,c),(w,y-.019,navy),(-w,y-.019,ink)]])
        self.surface(rows)

    def jacket(self):
        # Fit the waist, add oblique creases, a compressed hem and storm flap.
        rings=[(-.015,.21,.154,.009,wine),(-.01,.218,.16,.009,red),
               (.004,.217,.163,.008,red),(.009,.212,.155,.008,wine),
               (.033,.202,.152,.007,red),(.059,.194,.145,.004,red),
               (.076,.19,.137,0,red),(.087,.179,.131,0,0xc0261f),
               (.105,.18,.129,0,red),(.155,.172,.124,0,red),
               (.233,.183,.133,-.004,red),(.287,.198,.14,-.008,red),
               (.322,.202,.143,-.009,red),(.33,.204,.144,-.009,pearl),
               (.401,.217,.141,-.005,pearl),(.406,.216,.14,-.005,red),
               (.459,.222,.126,0,ember),(.491,.209,.11,0,red),
               (.524,.125,.105,-.008,wine),(.54,.082,.085,-.008,wine)]
        if self.low:
            rings=[r for i,r in enumerate(rings) if i not in (3,4,7,8,10,11,18)]
        def colour(i,j,a):
            y,_,_,_,c = rings[i]
            lum = 1-.18*abs(sin(a))**6 if y<.33 else 1-.04*abs(sin(a))
            return tint(c,lum)
        def cut(i,a,x,y,z):
            if .25<y<.452:
                y -= .059*(1-abs(sin(a)))
            if .018<y<.23:
                y += .022*sin(3*a+.7)*sin(y*13)
                z += .006*cos(3*a+y*19)
            return x,y,z
        def waist(i,a):
            return ('belt',max(0,min(1,(.205-rings[i][0])/.16)))
        self.loft('hip',[r[:4] for r in rings],colour,12 if self.low else 28,cut,waist)
        self.loft('belt',[(-.129,.07,.076,.014),(-.105,.156,.107,.012),
                          (-.068,.188,.135,.014),(-.035,.198,.138,.012),
                          (.003,.198,.137,.009),(.026,.15,.104,.005)],
                  lambda i,j,a:[ink,ink,navy,navy,ink,ink][i],12 if self.low else 24)
        self.loft('hip',[(.45,.119,.104),(.508,.13,.127,-.022),
                         (.56,.12,.128,-.027),(.576,.102,.113,-.028)],
                  lambda i,j,a:[red,wine,red,ink][i],12 if self.low else 22)
        # Folded hood with a recessed central draw seam.
        self.loft('hip',[(.364,.056,.028,.137),(.396,.118,.043,.135),
                         (.466,.15,.06,.117),(.53,.127,.058,.096),
                         (.554,.098,.042,.089)],
                  lambda i,j,a: tint([wine,red,red,ember,wine][i],1-.1*cos(8*a)),
                  10 if self.low else 22, lambda i,a,x,y,z:(x,y+.02*abs(sin(a)),z))
        if self.low:
            return
        def trim(start,end,a,width,color):
            line = []
            for i,(y,rx,rz,z,_) in enumerate(rings):
                if start<=y<=end:
                    x,y1,z1=cut(i,a,rx*sin(a),y,z-rz*cos(a))
                    line.append([self.point('hip',(x+u*cos(a)+.001*sin(a),y1,z1+u*sin(a)-.001*cos(a)),color,waist(i,a)) for u in (-width,width)])
            self.surface(line,False,False)
        trim(-.01,.46,0,.005,ink)
        self.tube('hip',[(0,.45,-.127),(0,.508,-.153),(0,.559,-.156)],.005,ink)
        self.tube('hip',[(0,.493,-.149),(0,.53,-.156)],.008,gold)
        self.tube('hip',[(0,.398,.178),(0,.466,.177),(0,.529,.154)],.0024,wine)
        for side in (-1,1):
            trim(.033,.155,.8976*side,.0045,wine)
            trim(.087,.105,.8976*side,.006,gold)
            trim(.009,.287,2.24399*side,.002,wine)
            trim(.076,.287,2.46839*side,.002,wine)

    def suit(self, side, sign):
        # Continuous surfaces cross each joint. Blend the inner elbow and the
        # back of the knee over a narrow band, keep the boot cuff rigid.
        rings=[(-.805,.071,.072,ink),(-.793,.082,.086,navy),
               (-.765,.083,.087,teal),(-.754,.08,.085,navy),(-.703,.078,.082,navy),
               (-.69,.085,.091,seam),(-.676,.077,.079,ink),(-.637,.077,.083,navy),
               (-.563,.078,.084,navy),(-.515,.088,.093,navy),
               (-.49,.083,.089,seam),(-.481,.083,.086,ink),
               (-.445,.09,.099,navy),(-.41,.083,.091,navy),(-.392,.087,.095,seam),
               (-.374,.084,.089,ink),(-.345,.087,.104,navy),(-.245,.098,.11,navy),
               (-.14,.1,.115,navy),(-.081,.099,.116,navy),
               (-.04,.091,.103,navy),(.007,.072,.078,navy)]
        if self.low:
            rings=[r for i,r in enumerate(rings) if i in [0,1,3,7,9,11,12,13,16,17,18,19,21]]
        def panels(i,j,a):
            y,_,_,c = rings[i]
            if sign*sin(a)>.76 and -.392<y<-.085:
                c = teal
            if sign*sin(a)<-.55:
                c = tint(c,.67)
            return c
        def leg(i,a,x,y,z):
            y += .017*sin(2*a+y*11+sign)*exp(-((y+.46)**2)/.018)
            return x,y,z+.006*sin(a+y*12)
        def knee(i,a):
            y = rings[i][0]
            if y>-.22:
                return ('belt',min(1,(y+.22)/.18))
            return ('shin'+side,max(0,min(1,(-.339-y)/.212)))
        rows=self.loft('thigh'+side,[r[:3] for r in rings],panels,8 if self.low else 16,leg,knee)
        if not self.low:
            self.piping(rows[16:20],4*sign,seam)
            self.piping(rows[4:9],4*sign,teal)
        rings=[(-.622,.048,.051,ink),(-.604,.052,.052,ink),
               (-.596,.055,.054,gold),(-.59,.055,.055,ink),(-.577,.058,.059,ink),
               (-.57,.059,.06,wine),(-.547,.06,.06,red),(-.456,.066,.072,red),
               (-.397,.073,.079,red),(-.379,.065,.07,wine),
               (-.364,.074,.075,ember),(-.346,.065,.066,red),
               (-.314,.07,.074,red),(-.277,.067,.072,wine),
               (-.246,.069,.075,red),(-.191,.073,.079,red),
               (-.122,.078,.08,red),(-.116,.079,.08,pearl),
               (-.046,.08,.084,pearl),(-.039,.08,.084,red),
               (.003,.078,.084,red),(.035,.063,.074,red),
               (.053,.044,.055,red),(.064,.017,.028,red)]
        if self.low:
            rings=[r for i,r in enumerate(rings) if i in [0,4,5,7,8,9,12,13,15,16,17,18,19,20,22,23]]
        def drape(i,a,x,y,z):
            y += .014*sign*sin(a) if -.18<y<-.03 else .009*sin(a*2+7*y)
            return x-sign*max(0,y+.02)*.61,y,z+.005*cos(a+11*y)
        def sleeve(i,j,a):
            c = rings[i][-1]
            return tint(c,.95+.14*sign*sin(a))
        def elbow(i,a):
            y=rings[i][0]
            if y>-.065:
                return ('hip',min(1,(y+.065)/.12))
            return ('fore'+side,max(0,min(1,(-.22-y)/.188)))
        rows=self.loft('arm'+side,[r[:3] for r in rings],sleeve,8 if self.low else 16,drape,elbow)
        if not self.low:
            self.piping(rows[6:11],4*sign,wine)
            self.piping(rows[14:17],4*sign,wine)

    def head(self):
        n = 14 if self.low else 32
        self.loft('neck',[(-.045,.076,.078),(.019,.083,.1,-.009),
                          (.044,.087,.104,-.022),(.08,.093,.11,-.018),
                          (.123,.099,.114,-.004),(.18,.088,.107)],
                  lambda i,j,a:[ink,ink,navy,ink,0x122438,ink][i],n)
        # Pearl crown and the wraparound woven strap.
        cap=[(.077,.088,.112),(.09,.105,.128),(.123,.112,.135),
             (.154,.113,.136),(.171,.111,.135),(.198,.104,.125),
             (.224,.091,.109),(.247,.069,.085),(.261,.045,.055),(.268,.02,.026)]
        self.loft('neck',cap[::2]+[cap[-1]] if self.low else cap,pearl,n,
                  lambda i,a,x,y,z:(x,y+max(0,cos(a))*.082*max(0,(.166-y)/.089),z+.008),gloss=98)
        self.loft('neck',[(.114,.112,.141,.008),(.118,.115,.142,.008),
                          (.145,.116,.144,.008),(.149,.114,.141,.008)],
                  lambda i,j,a: gold if cos(a)<-.986 else (ink if i in (0,3) else navy),n)
        for s in (-1,1):
            self.loft('neck',[(.045,.012,.02,0,s*.09),(.068,.019,.043,0,s*.093),
                              (.119,.02,.066,-.012,s*.096),(.139,.014,.032,0,s*.097)],ink,
                      6 if self.low else 12)
            if not self.low:
                self.tube('neck',[(s*.029,.247,-.069),(s*.039,.232,-.087),
                                  (s*.051,.216,-.093)],.005,teal,7)
                self.tube('neck',[(s*.03,.212,.119),(s*.052,.217,.105),
                                  (s*.073,.225,.072)],.004,seam,6)
        # Cylindrical, nose-notched shield. The reflected snow line is painted
        # into the lens; high gloss supplies moving highlights while carving.
        m = 12 if self.low else 32
        lines=[(0,0x081d30),(.16,0x084152),(.31,0x16989e),(.35,0xffdc9f),
               (.4,0x50d8d6),(.57,0x088b9c),(.82,0x0c4559),(1,0x081f33)]
        if self.low:
            lines=lines[::2]+[lines[-1]]
        def lens(u,v,expand=0):
            a = u*(1.39+.065*v)
            x = (.116+expand)*sin(a)
            y = .073+.019*exp(-70*u*u)+.014*u**6-expand
            y += v*(.17-.016*u*u+expand-y)
            z = -.033-(.123+.009*sin(v*pi)+expand)*cos(a)
            return (x,y,z)
        rows=[]
        for v,c in lines:
            rows.append([self.point('neck',lens(2*j/m-1,v),c,gloss=255) for j in range(m+1)])
        self.surface(rows,False,False)
        # Recessed foam gasket closes the gap between helmet and shield.
        for v in (0,1):
            edge=[lens(2*i/m-1,v) for i in range(m+1)]
            behind=[(x*.88,y+(v-.5)*.012,z+.047) for x,y,z in edge]
            self.surface([[self.point('neck',p,ink) for p in row] for row in
                          ([edge,behind] if v else [behind,edge])],False,False)
            line=[lens(2*i/m-1,v) for i in range(m+1)]
            self.tube('neck',line,.0055,ink,4 if self.low else 7)
            if not self.low:
                self.tube('neck',[(x,y,z-.005) for x,y,z in line],.0018,gold,4)
        for s in (-1,1):
            edge=[lens(s,v) for v in (0,.5,1)]
            foam=[(x*.965,y,z+.048) for x,y,z in edge]
            self.surface([[self.point('neck',p,ink) for p in row] for row in
                          ([edge,foam] if s<0 else [foam,edge])],False,False)
            self.tube('neck',edge,.006,ink)
        if not self.low:
            self.tube('neck',[lens(u,.8+.15*(u+.73),.002) for u in [-.73,-.6,-.5,-.38,-.26]],
                      .0023,0xbde7e6)


    def build(self):
        self.jacket()
        self.head()
        self.suit('L',-1)
        self.suit('R',1)
        equipment(self.loft,self.tube,self.low,self.plate)
        bpy.ops.wm.read_factory_settings(use_empty=True)
        geo = bpy.data.meshes.new('Tailored shell')
        geo.from_pydata(self.points,[],self.faces)
        geo.update()
        assert not geo.validate()
        for p in geo.polygons:
            p.use_smooth = True
        cloth = bpy.data.objects.new('Frostline',geo)
        bpy.context.collection.objects.link(cloth)
        colors = geo.color_attributes.new(name='Tint',type='BYTE_COLOR',domain='POINT')
        for dest, (r,g,b,_) in zip(colors.data,self.shades):
            dest.color_srgb = (r/255,g/255,b/255,1)
        data = bpy.data.armatures.new('Athlete')
        rig = bpy.data.objects.new('Athlete',data)
        bpy.context.collection.objects.link(rig)
        bpy.context.view_layer.objects.active = rig
        bpy.ops.object.mode_set(mode='EDIT')
        for name, pos in bones.items():
            b = data.edit_bones.new(name)
            b.head = xyz(pos)
            b.tail = b.head + Vector((0,0, .22 if name in ('hip','neck') else -.108))
            if name in parent:
                b.parent = data.edit_bones[parent[name]]
        bpy.ops.object.mode_set(mode='OBJECT')
        cloth.parent = rig
        cloth.modifiers.new('Rig','ARMATURE').object = rig
        groups = {name:cloth.vertex_groups.new(name=name) for name in bones}
        for i,(a,b,w) in enumerate(self.weights):
            if w < 1:
                groups[a].add([i],1-w,'REPLACE')
            if w:
                groups[b].add([i],w,'REPLACE')
        bpy.context.view_layer.update()
        # Store the same smooth Blender mesh with two influences per vertex.
        # Positions are quantised to 0.25 mm. No general glTF decoder in game.
        raw = bytearray(struct.pack('<I',len(geo.vertices)))
        for i,v in enumerate(geo.vertices):
            x,y,z = v.co
            nx,ny,nz = v.normal
            a,b,w = self.weights[i]
            raw.extend(struct.pack('<hhhbbbBBBBBBB',*(round(p*4000) for p in (x,z,-y)),
                                   *(round(p*127) for p in (nx,nz,-ny)),*self.shades[i],
                                   list(bones).index(a),list(bones).index(b),round(w*255)))
        for tri in geo.polygons:
            raw.extend(struct.pack('<3H',*tri.vertices))
        print('LOD',self.low,len(self.points),'vertices',len(self.faces),'triangles')
        bpy.ops.export_scene.gltf(filepath=str(ART.resolve()/('Frostline-Lite.glb' if self.low else 'Frostline-Athlete.glb')),
                                  export_format='GLB', export_animations=False,
                                  export_vertex_color='ACTIVE',export_active_vertex_color_when_no_material=True)
        return base64.b64encode(raw).decode('ascii')

with OUT.open('w') as out:
    out.write('// Original vertex data. Rebuild with tests/frostline/atelier/sculpt.py in Blender.\n')
    out.write('export const bind = '+json.dumps(bones)+'\n')
    for low in [True,False]:
        encoded = Tailor(low).build()
        out.write("export const "+("lite" if low else "full")+" = '"+encoded+"'\n")

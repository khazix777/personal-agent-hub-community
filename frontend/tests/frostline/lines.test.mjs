import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera} from 'three'
import {Trail, routes, launchHeight, launchLength, threadEdge, threadHeight} from '../../src/modules/frostline/trail.ts'
import {terrain} from '../../src/modules/frostline/terrain.ts'

for (const [id, route] of routes.entries()) {
  test(route.code+' keeps the race survey and offers the same two lines in style and hunt', () => {
    const race = new Trail(id)
    const style = new Trail(id,'style')
    const hunt = new Trail(id,'hunt')
    assert.equal(race.mode,'race')
    assert.deepEqual(new Trail(id,'race').features,race.features)
    assert.deepEqual(style.features,hunt.features)
    assert.equal(style.gates,race.gates)
    assert.ok(race.features.every(f=>['gate','jump','rock'].includes(f.kind)))
    const ordinary = f=>f.kind==='gate' || f.kind==='jump'
    assert.deepEqual(style.features.filter(ordinary),race.features.filter(ordinary))
    const features = style.features
    assert.deepEqual(features[1],{s:87,kind:'launch',offset:-4.55,radius:2.05})
    assert.ok(features.some(f=>f.kind==='rock'))
    for (const [i,f] of features.entries()) {
      assert.ok(f.s>0 && f.s<route.length && (!i || f.s>features[i-1].s))
      if (ordinary(f)) continue
      const extent = f.kind==='thread' ? threadEdge : f.radius
      // Navigating the central 2.6 m cannot touch a new structure.
      assert.ok(Math.abs(f.offset)-extent>=1.3)
      assert.ok(Math.abs(f.offset)+extent<=route.width-.45+1e-8)
    }
    const launches = features.filter(f=>f.kind==='launch')
    const threads = features.filter(f=>f.kind==='thread')
    assert.ok(launches.length>=3 && threads.length>=9)
    assert.equal(threads.length%3,0)
    for (const lines of [launches,threads]) {
      assert.deepEqual(new Set(lines.map(f=>Math.sign(f.offset))),new Set([-1,1]))
    }
    for (let i=0;i<threads.length;i+=3) {
      const trio=threads.slice(i,i+3)
      const side=Math.sign(trio[0].offset)
      const s=trio[0].s
      assert.deepEqual(trio.map(f=>f.s),[s,s+12,s+24])
      assert.deepEqual(trio.map(f=>side*f.offset),[3.85,5.1,3.85])
      // A one-metre shared opening lets a fast skier hold a line or carve.
      const left = Math.max(...trio.map(f=>f.offset-f.radius))
      const right = Math.min(...trio.map(f=>f.offset+f.radius))
      assert.ok(right-left>=1)
    }
  })

  test(route.code+' pro kickers rise continuously inside the marked width only', () => {
    const trail = new Trail(id,'style')
    for (const [i,f] of trail.features.entries()) {
      if (f.kind==='thread') assert.equal(trail.lip(f.s,f.offset,i),0)
      if (f.kind!=='launch') continue
      assert.ok(f.s-launchLength>trail.features[i-1].s)
      assert.equal(trail.lip(f.s-launchLength,f.offset,i),0)
      assert.equal(trail.lip(f.s-launchLength/2,f.offset,i),launchHeight/4)
      for (const side of [-1,1]) {
        assert.equal(trail.lip(f.s,f.offset+side*(f.radius-.001),i),launchHeight)
        assert.equal(trail.lip(f.s,f.offset+side*(f.radius+.001),i),0)
      }
      assert.equal(trail.lip(f.s,0,i),0)
    }
  })
}

test('the active mesh contains the takeoff lips, crystal apertures and both shoulders in either quality', () => {
  const original=globalThis.document
  globalThis.document={createElement:()=>({getContext:()=>({fillRect(){}})})}
  try {
    const camera=new PerspectiveCamera(61,16/9,.08,2400)
    for (const id of [0,1,2]) for (const low of [true,false]) {
      const trail=new Trail(id,'style')
      const land=terrain(trail,low)
      assert.equal(land.root.children.length,low?4:5)
      const markers=land.root.children[1].geometry
      const p=markers.attributes.position
      for (const {kind,s,offset,radius} of trail.features) {
        if (kind!=='launch' && kind!=='thread') continue
        const x=trail.center(s)+offset, y=trail.elevation(s)
        camera.position.set(trail.center(s-25),trail.elevation(s-25)+2,25-s)
        camera.lookAt(x,y,-s)
        land.update(s-25,camera)
        const {start,count}=markers.drawRange
        const vertex=(dx,h)=>{
          for (let i=start;i<start+count;i++) {
            if (Math.abs(p.getZ(i)+s)<.001 && Math.abs(p.getX(i)-x-dx)<.001 &&
              Math.abs(p.getY(i)-y-h)<.001) return
          }
          assert.fail('missing active marker '+JSON.stringify({id,low,kind,s,dx,h}))
        }
        if (kind==='thread') vertex(0,threadHeight)
        for (const side of [-1,1]) {
          if (kind==='launch') {
            // The artwork uses the same 55 mm snow clearance as the race jumps.
            vertex(side*radius,launchHeight+.055)
          } else {
            vertex(side*radius,0)
            vertex(side*threadEdge,0)
          }
        }
      }
    }
  } finally {
    if (original===undefined) delete globalThis.document
    else globalThis.document=original
  }
})

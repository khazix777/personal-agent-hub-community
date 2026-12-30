// Run against local Vite with an optional second argument "path". Each sample
// advances the same pose sequence independent of the browser presentation rate.
import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import { mkdir,writeFile } from 'node:fs/promises'
const origin = new URL(process.argv[2] || 'http://127.0.0.1:5173')
const path = process.argv[3]==='path'
assert.ok(['127.0.0.1','localhost'].includes(origin.hostname))
const browser = await chromium.launch({executablePath:process.env.HUB_CHROMIUM})
try {
  for (const low of [true,false]) {
    const page = await browser.newPage({viewport:{width:960,height:540},deviceScaleFactor:1})
    page.setDefaultTimeout(120_000)
    await page.route('**/bench',route=>route.fulfill({contentType:'text/html',body:'<body style="margin:0"><canvas></canvas></body>'}))
    await page.goto(new URL('/bench',origin).href)
    const summary = await page.evaluate(async ({low,path})=>{
      const base='/src/modules/frostline/'
      const [{createScene},{Trail},{Run,neutral}]=await Promise.all(['scene','trail','run'].map(n=>import(base+n+'.ts')))
      const t = new Trail(0)
      const r = new Run(t,false,[0,0,0])
      const c = document.querySelector('canvas')
      c.style.width=(low?821:640)+'px'
      c.style.height=(low?462:360)+'px'
      const setup=performance.now()
      const scene=createScene(c,t,low)
      const gl=c.getContext('webgl2')
      const debug=gl.getExtension('WEBGL_debug_renderer_info')
      const renderer=debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)
      const input=neutral()
      for(let i=0;i<180;i++)r.step(1/120,input)
      const start=r.s
      scene.draw(r,false)
      gl.readPixels(316,181,1,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4))
      const init=performance.now()-setup
      let previous,calls=0,triangles=0,submitMs=0
      const frames=[]
      for(let i=0;i<=75;i++){
        if(path) for(let j=0;j<4;j++) {
          const end=r.s+Math.max(6,r.speed*.45)
          input.steer=Math.max(-1,Math.min(1,(Math.atan((t.center(end)-r.x)/(end-r.s))-.19*r.yaw)/.62))
          input.tuck=true
          r.step(1/120,input)
        }
        const now=await new Promise(resolve=>requestAnimationFrame(resolve))
        const begin=performance.now()
        scene.draw(r,false)
        if(i>=15) {
          submitMs+=performance.now()-begin
          calls+=scene.stats.calls
          triangles+=scene.stats.triangles
          if(i>15) frames.push(now-previous)
        }
        previous=now
      }
      const error=gl.getError()
      const image=c.toDataURL()
      scene.dispose()
      frames.sort((a,b)=>a-b)
      const count=frames.length+1
      return {renderer,low,path,init,image,buffer:[c.width,c.height],start,station:r.s,frames:frames.length,error,
        calls:calls/count,triangles:triangles/count,submitMs:submitMs/count,
        fps:1000*frames.length/frames.reduce((a,b)=>a+b),p50:frames[29],p95:frames[56],p99:frames[59],
        over50:frames.filter(t=>t>50).length,over100:frames.filter(t=>t>100).length,intervals:frames}
    },{low,path})
    assert.deepEqual(summary.buffer,[640,360])
    assert.equal(summary.error,0)
    assert.ok(summary.calls>0 && summary.triangles>0)
    if(process.argv[4]) {
      const folder=process.argv[4]
      await mkdir(folder,{recursive:true})
      await writeFile(folder+'/'+(low?'low':'high')+'.png',Buffer.from(summary.image.split(',')[1],'base64'))
    }
    delete summary.image
    console.log(JSON.stringify(summary))
    await page.close()
  }
} finally {
  await browser.close()
}

// Run from the frontend directory. The gallery renders the real vector rigs and terrain painters.
import fs from 'node:fs'
import { chromium } from '@playwright/test'
import { build } from 'esbuild'
import { resolve } from 'node:path'

const out = process.env.EBBWATCH_OUTPUT || 'test-results/ebbwatch'
const root = 'src/modules/ebbwatch/'
const { outputFiles } = await build({
  stdin: {
    contents: `
      export { paintModel, stature } from './figures.ts'
      export { paintScene } from './scenery.ts'
      export { project, charts } from './terrain.ts'
      export { names, classes, heroes, deployment } from './company.ts'
      export { chronicle } from './chronicle.ts'
    `,
    resolveDir: resolve(root),
  },
  bundle: true, write: false, platform: 'browser', target: 'es2022',
  format: 'iife', globalName: 'EbbwatchArt',
})
const art = outputFiles[0].text

fs.mkdirSync(out, { recursive: true })
const svg = name => {
  const template = fs.readFileSync(root + 'art/' + name + '.vue','utf8').split('<template>')[1].split('</template>')[0]
  const markup = template.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ')
    .replaceAll(':id="uid + \'-', 'id="').replaceAll('\'"', '"')
    .replaceAll(':href="\'#\' + uid + \'-', 'href="#')
    .replace(/:(fill|stroke)="\'url\(#\' \+ uid \+ \'-/g, '$1="url(#')
  return 'data:image/svg+xml;base64,' + Buffer.from(markup).toString('base64')
}
const head = `<style>
*{box-sizing:border-box}body{margin:0;color:#ffecbf;background:#081a29;font-family:'Noto Serif CJK SC',serif;position:relative}
main{height:100vh;background:radial-gradient(ellipse at 40% 36%,#203f50,transparent 70%),repeating-radial-gradient(ellipse at 25% 88%,transparent 0 18px,#ddad6511 19px 20px);padding:32px 60px}
main:after{content:'';position:absolute;inset:18px;border:1px solid #b98b54;outline:1px solid #b98b547a;outline-offset:5px;pointer-events:none}
header,footer{display:flex;align-items:center;gap:24px}header img{width:100px}
h1{font-size:50px;letter-spacing:.16em;margin:0}small{font:16px Georgia;letter-spacing:.3em;color:#deb36e}
aside{margin-left:auto;color:#efc887;letter-spacing:.14em;font-size:22px}section{display:flex;justify-content:space-between;gap:36px;margin:32px 0}article{position:relative;overflow:hidden;background:radial-gradient(circle at 50% 33%,#fbdf96 0,#ca8646 29%,#f3db99 29.1% 29.4%,#795331 29.5% 30%,transparent 30.1% 32%,#d49952 32.1% 32.3%,transparent 32.4% 34%,#b18352 34.1% 34.3%,transparent 34.4%),linear-gradient(#092031,#245560 65%,#0a1c29);height:688px;border:1px solid #a58754;flex:1;clip-path:polygon(0 8%,10% 0,90% 0,100% 8%,100% 100%,0 100%)}
article img{width:102%;position:absolute;top:2%;left:-1%}article div{position:absolute;inset:auto 0 0;padding:110px 30px 32px;background:linear-gradient(transparent,#0a1e30 48%,#071828)}
strong{font-size:42px;letter-spacing:.2em;font-weight:700}article small{font-size:20px;margin-left:20px;letter-spacing:.15em}p{color:#c3dbda;font-size:20px;margin:12px 0 0;letter-spacing:.08em}footer{border-top:1px solid #be925c88;padding-top:25px}
b{display:inline-block;width:58px;height:22px}
canvas{display:block}figure{margin:0;position:relative;outline:1px solid #b98b54;outline-offset:4px}
figure div{display:flex;align-items:center;padding:20px 28px;position:absolute;left:0;bottom:0;right:0;background:linear-gradient(transparent,#061323);height:140px}
figure div strong{font-size:32px}figure div small{padding:15px;border:1px solid #bf995a;margin-left:auto;background:#0e2333cc}
</style><main><header><img src="${svg('crest')}"><h1>潮碑守夜</h1><small>EBBWATCH &nbsp; / &nbsp; THE DROWNED BELLS</small>`
const browser = await chromium.launch({ executablePath: process.env.HUB_CHROMIUM })
try {
  await renderGallery(await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 }))
} finally {
  await browser.close()
}

async function renderGallery(page) {
  await page.setContent(head+`<aside>壹 &nbsp; / &nbsp; 守灯人列传</aside></header><section>`+
  [['lin','阮临','持盾人','「潮水会退，路得有人守着。」'],['yan','晏青','观潮弓','「风是向岸吹的。钟声也该是。」'],['su','素汐','司灯医','「把名字念出来，就是一盏灯。」']].map(([id,name,type,line])=>`<article><img src="${svg(id)}"><div><strong>${name}</strong><small>${type}</small><p>${line}</p></div></article>`).join('')+
  `</section><footer><small>WATCH OF THE SALT SEA &nbsp; ● &nbsp; I — VI</small>`+['#163744','#287075','#5dbbb1','#c6d6cb','#e9bb6b','#bd5139'].map(c=>`<b style="background:${c}"></b>`).join('')+`<aside>铜绿 / 朱砂 / 沉金</aside></footer></main>`)
  await page.screenshot({path:out+'/ebbwatch-cast.png'})

  // A single browser bundle keeps the proofs on the actual combat rig, including nested imports.
  await page.addScriptTag({ content: art })
  const roster = await page.evaluate(() => {
    const { heroes, names, classes } = EbbwatchArt
    return [...heroes, 'raider', 'bolt', 'guard', 'priest', 'king'].map((role, i) => ({
      role, name: names[role], title: classes[i] ?? ['轻袭', '远射', '重甲', '司祭', '首领'][i - 3],
    }))
  })

  await page.setContent(head + `<aside>贰 &nbsp; / &nbsp; 海门战场</aside></header>
    <section style="gap:30px"><figure><canvas width="1200" height="760"></canvas>
    <div><strong>沉钟旧港</strong><small>第一潮 &nbsp; / &nbsp; 收复渡口</small></div></figure>
    <canvas id="units" width="250" height="760"></canvas></section></main>`)
  await page.evaluate(roster => {
    const { charts, paintModel, paintScene, project, deployment, heroes, stature } = EbbwatchArt
    const c = document.querySelector('canvas').getContext('2d')
    const u = document.querySelector('#units').getContext('2d')
    paintScene(c, charts[0], 0)
    const { start, foes } = deployment[0]
    const positions = [...heroes.map((role, i) => [role, start[i]]), ...foes]
      .map(([role, cell], i) => ({ role, ...project(0, cell), flip: i >= heroes.length }))
      .sort((a, b) => a.y - b.y)
    for (const { role, x, y, flip } of positions) {
      c.fillStyle = '#061b2e88'
      c.beginPath()
      c.ellipse(x, y, 18, 7, 0, 0, Math.PI * 2)
      c.fill()
      paintModel(c, role, x, y, stature, { phase: 1, flip })
    }
    for (const [i, { role, name, title }] of roster.entries()) {
      paintModel(u, role, 48, 85 + i * 94, 70, { phase: 1 })
      u.fillStyle = i < 3 ? '#a9deda' : '#f3bc96'
      u.font = 'bold 21px "Noto Serif CJK SC"'
      u.fillText(i < 3 ? title : name, 115, i * 94 + 58)
    }
  }, roster)
  await page.screenshot({ path: out + '/ebbwatch-models.png' })

  await page.setViewportSize({ width: 1860, height: 928 })
  await page.setContent(`<style>
    body{margin:0;padding:24px;background:#081e29;display:grid;grid-template-columns:repeat(3,1fr);gap:18px}
    article{position:relative}canvas{width:100%;outline:1px solid #cca367}
    p{margin:0 0 10px;font:700 22px 'Noto Serif CJK SC';color:#ffdda0;letter-spacing:.18em}
    span{font:14px Georgia;letter-spacing:.3em;float:right;margin-top:10px}
  </style>`)
  await page.evaluate(() => {
    const { paintScene, charts, chronicle } = EbbwatchArt
    charts.forEach((chart, i) => {
      const a = document.createElement('article')
      a.innerHTML = `<p><span>EBBWATCH / 0${i + 1}</span>${chronicle[i].title}</p><canvas width="1200" height="760"></canvas>`
      document.body.append(a)
      paintScene(a.querySelector('canvas').getContext('2d'), chart, i)
    })
  })
  await page.screenshot({ path: out + '/ebbwatch-charts.png' })

  await page.setViewportSize({ width: 1980, height: 1630 })
  await page.setContent(head + `<aside>肆 &nbsp; / &nbsp; 八人兵装图</aside></header>
    <style>
      section{display:grid;grid-template-columns:repeat(4,1fr);gap:25px;margin:16px 0 0}
      .plate{position:relative;overflow:hidden;border:1px solid #e8c690;outline:1px solid #ab8457;outline-offset:4px;
        background:radial-gradient(ellipse at 57% 41%,#f5edcb 8%,#b1c6ba 60%,#547b7e)}
      .foe{background:radial-gradient(ellipse at 57% 41%,#fbebca 8%,#dbb79f 60%,#8d6261)}
      .plate canvas{width:100%}
      .plate i{position:absolute;left:22px;top:20px;font:24px Georgia;color:#123545;letter-spacing:.15em}
      .plate div{display:flex;align-items:center;justify-content:space-between;background:#0a2532;padding:15px 27px;
        border-top:1px solid #e6b877}
      .plate strong{font-size:29px}.plate small{font:20px 'Noto Serif CJK SC';letter-spacing:.16em}
    </style>
    <section>` + roster.map(({ name, title }, i) =>
    `<div class="plate ${i < 3 ? '' : 'foe'}"><i>0${i + 1}</i><canvas width="446" height="614"></canvas>
    <div><strong>${name}</strong><small>${title}</small></div></div>`
  ).join('') + '</section></main>')
  await page.evaluate(roster => {
    const { paintModel } = EbbwatchArt
    document.querySelectorAll('.plate canvas').forEach((canvas, i) => {
      const c = canvas.getContext('2d')
      const x = canvas.width / 2
      for (const radius of [144, 149, 173]) {
        c.beginPath()
        c.arc(x, 257, radius, 0, Math.PI * 2)
        c.strokeStyle = '#92633377'
        c.lineWidth = radius === 144 ? 2.5 : 1
        c.stroke()
      }
      for (let n = 0; n < 60; n++) {
        const a = Math.PI * n / 30
        const end = n % 5 === 0 ? 150 : 165
        c.beginPath()
        c.moveTo(x + 173 * Math.cos(a), 257 + 173 * Math.sin(a))
        c.lineTo(x + end * Math.cos(a), 257 + end * Math.sin(a))
        c.stroke()
      }
      for (const [rx, ry, color] of [[131, 23, '#081c2b22'], [84, 13, '#081c2b44']]) {
        c.beginPath()
        c.ellipse(x, 555, rx, ry, 0, 0, 2 * Math.PI)
        c.fillStyle = color
        c.fill()
      }
      paintModel(c, roster[i].role, x - 15, 554, 442, { phase: .55 })
    })
  }, roster)
  await page.screenshot({ path: out + '/ebbwatch-regalia.png' })

  const poses = [
    ['静立', { phase: .6 }],
    ['防守', { phase: .4, guard: true, attack: .5 }],
    ['行军', { phase: .75, step: .45 }],
    ['出手', { phase: .3, attack: .42 }],
    ['背面', { phase: .8, back: true }],
  ]
  await page.setViewportSize({ width: 2930, height: 1910 })
  await page.setContent(head + `<aside>伍 &nbsp; / &nbsp; 姿态与动作</aside></header>
    <style>
      section{display:grid;grid-template-columns:130px repeat(8,1fr);gap:2px;margin:12px 0 0}
      section strong,section p{display:grid;place-content:center;font-size:25px;letter-spacing:.15em;text-align:center;margin:0}
      section strong{height:64px;color:#ffdfa1}
      section canvas{width:100%;background:linear-gradient(#e7d5ae,#a9c8bd);border-bottom:5px solid #d7be88}
      section canvas.foe{background:linear-gradient(#f5e2ba,#c59f91)}
    </style><section><span></span>` +
    roster.map(({ name }) => `<strong>${name}</strong>`).join('') +
    poses.map(([name]) => `<p>${name}</p>` + roster.map((_, i) =>
      `<canvas class="${i < 3 ? '' : 'foe'}" width="334" height="322"></canvas>`).join('')).join('') +
    '</section></main>')
  await page.evaluate(({ roster, poses }) => {
    document.querySelectorAll('canvas').forEach((canvas, j) => {
      const c = canvas.getContext('2d')
      const { role } = roster[j % roster.length]
      const [, pose] = poses[Math.floor(j / roster.length)]
      const x = pose.attack && !pose.guard ? 100 : 158
      c.fillStyle = '#06162233'
      c.beginPath()
      c.ellipse(x, 284, 72, 11, 0, 0, Math.PI * 2)
      c.fill()
      EbbwatchArt.paintModel(c, role, x, 283, 228, pose)
      if (!c.getTransform().isIdentity) throw new Error(role + ' left a transform on the canvas')
      const { width, height } = canvas
      const data = c.getImageData(0, 0, width, height).data
      const opaque = (x, y) => data[(x + y * width) * 4 + 3] > 192
      for (let x = 0; x < width; x++) {
        if (opaque(x, 0) || opaque(x, height - 1)) throw new Error(role + ' clipped vertically at ' + j)
      }
      for (let y = 0; y < height; y++) {
        if (opaque(0, y) || opaque(width - 1, y)) throw new Error(role + ' clipped horizontally at ' + j)
      }
    })
  }, { roster, poses })
  await page.screenshot({ path: out + '/ebbwatch-poses.png' })
}

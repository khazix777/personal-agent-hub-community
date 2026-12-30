// Convert local, rigged Blender GLBs to cropped, alpha-preserving WebP sprites.
// Run from frontend. node tests/prism/bake.mjs source-dir output-dir [01234] [proof|cast|bake]
import { chromium } from '@playwright/test'
import { build } from 'esbuild'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const [source, destination, roles='01234', mode='bake']=process.argv.slice(2)
if(!source||!destination||!['proof','cast','bake'].includes(mode)||!/^[0-4]+$/.test(roles)) throw new Error('Specify GLB and output folders')
mkdirSync(destination,{recursive:true})
const bundle=await build({entryPoints:[resolve(import.meta.dirname,'studio.mjs')],bundle:true,format:'iife',write:false})
const browser=await chromium.launch({executablePath:process.env.HUB_CHROMIUM,args:['--enable-unsafe-swiftshader']})
function write(name,url){
  const ext=url.startsWith('data:image/webp')?'webp':'png'
  const buf=Buffer.from(url.split(',')[1],'base64')
  writeFileSync(resolve(destination,name+'.'+ext),buf)
  console.log(name,ext,buf.length)
}
try{
  const page=await browser.newPage()
  page.on('pageerror',e=>console.error(e))
  page.on('console',m=>{if(m.type()==='error') console.log(m.text().slice(0,180))})
  await page.addScriptTag({content:bundle.outputFiles[0].text})
  await page.setContent('<input type=file>')
  const frames=[]
  for(const id of roles){
    await page.setInputFiles('input',resolve(source,'actor'+id+'.glb'))
    await page.evaluate(async id=>window.openSculpt(await document.querySelector('input').files[0].arrayBuffer(),+id),id)
    if(mode==='cast'){
      write('body'+id,await page.evaluate(()=>window.fullBody()))
    }else if(mode==='proof'){
      write('turn'+id,await page.evaluate(()=>window.proof()))
      write('close'+id,await page.evaluate(()=>window.closeup()))
    }else{
      const result=await page.evaluate(()=>window.bake())
      frames.push(result.frames)
      write('figure'+id,result.url)
    }
  }
  if(mode==='bake'&&roles==='01234'){
    writeFileSync(resolve(destination,'frames.json'),JSON.stringify(frames)+'\n')
    write('portraits',await page.evaluate(()=>window.portraits()))
    write('faces',await page.evaluate(()=>window.heads()))
  }
} finally {await browser.close()}

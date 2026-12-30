// Decode once at native resolution. With an HTMLImageElement, software
// canvases may decode the WebP again on the first cropped draw.
type Sheet=HTMLImageElement|ImageBitmap
async function decode(url:string):Promise<Sheet>{
  const pic=new Image()
  pic.decoding='async'
  await new Promise<void>((resolve,reject)=>{
    pic.onload=()=>resolve()
    pic.onerror=reject
    pic.src=url
  })
  if(typeof createImageBitmap==='function'){
    try{return await createImageBitmap(pic)}catch{/* fall back to the DOM image */}
  }
  await pic.decode()
  return pic
}

// Retain at most the two announced competitors, including work in flight.
// A rematch may request the same kind again before a stale decode settles.
export class Cast {
  private cache=new Map<number,Promise<Sheet>>()
  private urls:string[]
  constructor(urls:string[]){this.urls=urls}
  private trim(kinds:number[]){
    for(const [i,job] of this.cache){
      if(kinds.includes(i))continue
      this.cache.delete(i)
      void job.then(pic=>{if('close' in pic)pic.close()},()=>{})
    }
  }
  clear(){this.trim([])}
  async load(kinds:number[]){
    this.trim(kinds)
    const sheets:Sheet[]=[]
    await Promise.all([...new Set(kinds)].map(async i=>{
      let job=this.cache.get(i)
      if(!job){
        job=decode(this.urls[i])
        this.cache.set(i,job)
      }
      try{sheets[i]=await job}
      catch(e){
        if(this.cache.get(i)===job)this.cache.delete(i)
        throw e
      }
    }))
    return sheets
  }
}

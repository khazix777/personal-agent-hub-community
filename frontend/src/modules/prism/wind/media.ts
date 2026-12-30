import { roster } from './moves'
const art=import.meta.glob<string>('./[pf]*.webp',{eager:true,import:'default'})
export const portraits=roster.map((_,kind)=>art['./p'+kind+'.webp'])

// Retain only the two current actors. Decode on the intermission, never in
// the frame callback. Replacing this object also releases the previous match.
export class Cast {
  private cache=new Map<number,HTMLImageElement>()
  async load(kinds:number[]){
    this.cache.forEach((_,i)=>{if(!kinds.includes(i))this.cache.delete(i)})
    const sheets:HTMLImageElement[]=[]
    await Promise.all([...new Set(kinds)].map(async i=>{
      let pic=this.cache.get(i)
      if(!pic){
        pic=new Image()
        pic.decoding='async'
        pic.src=art['./f'+i+'.webp']
        await pic.decode()
        this.cache.set(i,pic)
      }
      sheets[i]=pic
    }))
    return sheets
  }
}

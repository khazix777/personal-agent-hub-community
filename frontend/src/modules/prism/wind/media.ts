import { roster } from './moves'
const art=import.meta.glob<string>('./[pf]*.webp',{eager:true,import:'default'})
export const portraits=roster.map((_,kind)=>art['./p'+kind+'.webp'])
export const fighters=roster.map((_,kind)=>art['./f'+kind+'.webp'])

export const names = ['赤翎','潮卫','弧弦','影镰','日蚀神王']
export const elements = ['焰','冰','雷']
export const special = ['长刀突进，贴身连斩','盾锤震退，回复架势','雷矢贯穿，远程压制']
export const titles = ['镜潮台','赤羽关','焚冕','浮岛哨','夜巡','玄冕','逆星门','破晓','日蚀']
export const roman = ['未合成','Ⅰ','Ⅱ','Ⅲ']
export const roles = ['突袭','守御','远射']
export const counter = [
  '长刀善于突进。看到重击预警，向后闪避再还击。',
  '盾锤擅长格挡。用职业技破防，再接符核。',
  '雷弓擅长游射。格挡箭矢，向前闪避接近。',
  '双镰会闪避重击。先诱使对手交闪，再用重击。',
  '半血后会蚀变。留好闪避，躲开全场日蚀陨。'
]
export const combo = (a:number,b:number) => a===b?'共鸣 · 同元素续印增伤'
  : ['','熔裂 · 追加爆发伤害','过载 · 持续灼烧 2 秒','冻结 · 冻结 0.8 秒'][a+b]
export function perk(gear:number,level:number) {
  return [
    '普攻吸取伤害的 '+(10+10*level)+'% 作为生命',
    '精准格挡回复 '+(2+level)+'% 最大生命',
    '成功闪避使两种技能冷却缩短 '+((level+1)/2)+' 秒',
    '异元素联动的额外伤害提升 '+(15+25*level)+'%',
    '符核命中减速 2 秒，获得 '+(20+15*level)+' 点护盾',
    '技能命中后下次普攻追加 '+(12+10*level)+' 点伤害'
  ][gear]
}

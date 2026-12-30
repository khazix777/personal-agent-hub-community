// Frame data at 60 Hz. Reach is measured between floor anchors, before travel.
// The active box ends 42 units earlier, at the near edge of a standing torso.
export type Effect = 'strike'|'shot'|'rush'|'anti'|'counter'|'grab'|'spin'|'sweep'
export type Level = 'mid'|'low'|'high'|'throw'
export interface Move {
  id:string
  name:string
  command:string
  clip:string
  type:'normal'|'special'|'super'|'throw'
  level:Level
  effect:Effect
  startup:number
  active:number
  recovery:number
  damage:number
  reach:number
  bottom:number
  top:number
  hitstun:number
  blockstun:number
  // Total approach over startup, projectile speed, and protection from strikes.
  travel:number
  speed:number
  safe:number
  floor:boolean
  tip:string
}
export interface Combo {name:string; ids:string[]; tip:string}
export interface Kit {
  name:string
  style:string
  color:string
  speed:number
  moves:Move[]
  combos:Combo[]
}

interface Style {
  name:string
  style:string
  color:string
  speed:number
  // Individual changes to startup, recovery and damage for punches and kicks.
  fist:[number,number,number]
  foot:[number,number,number]
  uniques:Move[]
  combos:Combo[]
}

function build(s:Style):Kit {
  function normal(id:string, command:string, name:string, clip:string, timing:[number,number,number],
                  damage:number, reach:number, bottom:number, top:number, hitstun:number, tip:string,
                  level:Level='mid', floor=false): Move {
    const [start,end,power]=clip.endsWith('p')?s.fist:s.foot
    const [startup,active,recovery]=timing
    return {id,command,name,clip,level,type:'normal',effect:floor?'sweep':'strike',tip,reach,bottom,top,
      startup:startup+start,active,recovery:recovery+end,damage:damage+power,hitstun,blockstun:hitstun-6,
      travel:0,speed:0,safe:0,floor}
  }
  const moves = [
    normal('lp','A','探拳','lp',[4,3,8],38,228,216,286,16,'最快起手，可接轻脚或重击，蹲姿可避。'),
    normal('lk','B','截腿','lk',[6,3,10],48,247,83,148,17,'中段牵制，可接重击。'),
    normal('hp','C','直贯','hp',[9,4,17],88,260,164,278,22,'远距离直拳，命中可接必杀。'),
    normal('hk','D','高鞭','hk',[11,4,19],102,254,204,294,23,'远距离高踢，蹲姿可避。'),
    normal('nearHp','近C','崩掌','hp',[6,4,13],84,251,127,276,23,'近身重拳，适合确认必杀。'),
    normal('nearHk','近D','破顶','hk',[8,4,15],96,248,152,305,23,'近身重脚，可取消接必杀。'),
    normal('clp','2A','伏拳','clp',[4,3,8],34,224,104,185,16,'低姿快速截击，可接轻脚或重击。'),
    normal('clk','2B','点踝','clk',[5,4,11],42,242,10,68,18,'下段起手，可接重击。','low'),
    normal('chp','2C','架山','chp',[7,4,14],77,230,103,273,23,'贴身打断或取消接必杀。'),
    normal('chk','2D','扫堂','chk',[10,5,22],83,282,9,78,18,'扫倒对手，收招不能取消。','low',true),
    normal('jlp','跳A','扑拳','jp',[4,6,9],41,211,106,200,17,'空中抢先，落地可接普攻。','high'),
    normal('jlk','跳B','踏风','jk',[5,7,10],47,243,40,140,17,'空中向下压制。','high'),
    normal('jhp','跳C','坠星','jp',[7,5,15],84,216,117,221,22,'对空重拳，需要站防。','high'),
    normal('jhk','跳D','折翼','jk',[8,6,16],92,252,29,143,22,'跳入踢击，低空命中可接地面连段。','high'),
    { ...special('grab','擒摔','throw','grab',[4,2,25],116,179,0,'破防御，不能投空中、硬直或起身中的对手。'),
      id:'throw',command:'投',type:'throw' as const },
    ...s.uniques,
  ]
  return {name:s.name,style:s.style,color:s.color,speed:s.speed,moves,combos:s.combos}
}

const inputs={wave:'236P',moon:'214K',rise:'623P',super:'236236P',grab:'投'}
function special(id:keyof typeof inputs, name:string, clip:string, effect:Effect, timing:[number,number,number],
                 damage:number, reach:number, travel:number, tip:string, extra:Partial<Move>={}):Move {
  const [startup,active,recovery]=timing
  const isSuper=id==='super'
  return {
    id, name, clip, effect, startup, active, recovery, damage, reach, travel, tip,
    command:inputs[id],type:isSuper?'super':'special',
    level:effect==='grab'?'throw':'mid', bottom:95, top:272, hitstun:25, blockstun:14,
    speed:0,safe:isSuper?6:0,floor:isSuper||effect==='grab'||effect==='anti', ...extra,
  }
}

const sequence=(name:string, ids:string[], tip:string):Combo=>({name,ids,tip})

export const roster:Kit[]=[
  build({
    name:'赤翎',style:'均衡 · 火羽',color:'#ff744c',speed:6.1,fist:[0,0,0],foot:[0,0,0],
    uniques:[
      special('wave','燧火','hp','shot',[11,1,21],112,150,0,'中速火羽，射出后可跟进。',{speed:17,bottom:125,top:210}),
      special('moon','霞落','spin','spin',[15,4,19],128,263,92,'前移劈落，必须站防。',{level:'high'}),
      special('rise','冲天焰','rise','anti',[5,6,26],145,211,42,'起手避打，迎击跳入，落空易被反击。',{top:389,safe:6}),
      special('super','朱雀穿云','hp','rush',[8,5,26],304,261,294,'爆发突进，确认火羽命中立即追击。'),
    ],
    combos:[
      sequence('引火',['lp','nearHp','wave'],'贴身轻拳，重拳命中后向前搓拳。'),
      sequence('拔地',['clk','chp','rise'],'轻脚打下段，蹲重拳后前、下、斜前下接拳。'),
      sequence('穿云',['nearHp','wave','super'],'火羽出手时再搓一圈，命中停顿中补拳。'),
      sequence('燎原',['lp','lk','nearHp','wave'],'轻拳接轻脚，近身重拳命中后向前搓拳。'),
    ],
  }),
  build({
    name:'潮卫',style:'投技 · 重心',color:'#60baff',speed:5.1,fist:[1,1,10],foot:[1,2,6],
    uniques:[
      special('wave','潮堤靠','hp','rush',[10,5,19],140,230,105,'低重心突进，可用超必杀追击。',{bottom:60,top:232}),
      special('moon','暗潮绊','chk','sweep',[12,5,21],132,278,48,'大范围扫腿，迫使对手蹲防。',{level:'low',bottom:12,top:80,floor:true}),
      special('rise','断流投','throw','grab',[5,3,30],218,210,26,'近身破防投，抓回避，跳起可解。'),
      special('super','万钧潮壁','hp','rush',[9,6,28],343,241,192,'重压冲撞，擅长迎击和推向墙角。',{safe:9}),
    ],
    combos:[
      sequence('推岸',['lp','nearHp','wave'],'拳起手，贴身接掌推向边界。'),
      sequence('卷潮',['clk','chp','moon'],'先点踝再向后搓脚，用低扫收尾。'),
      sequence('重堤',['lk','wave','super'],'轻脚命中后向前搓拳，冲撞命中接超必杀。'),
      sequence('破堤',['clk','nearHp','wave','super'],'点踝破站防，松下接重拳，再分两次前搓拳。'),
    ],
  }),
  build({
    name:'弧弦',style:'远射 · 雷矢',color:'#e2e8ff',speed:5.9,fist:[0,1,-2],foot:[0,1,-1],
    uniques:[
      special('wave','霆矢','hp','shot',[9,1,19],98,160,0,'弹速快，中距离命中后可接雷阵。',{speed:29,bottom:137,top:213}),
      special('moon','掠地电','lk','shot',[12,1,21],105,134,-64,'退步放出下段电弧，可越过。',{level:'low',speed:20,bottom:17,top:77}),
      special('rise','弦月挑','rise','anti',[6,6,26],132,208,27,'挑空突进者，起手短暂无敌。',{top:407,safe:5}),
      special('super','天穹雷阵','hp','shot',[8,1,30],280,155,0,'高速雷阵能击穿一枚普通飞行道具。',{speed:39,bottom:55,top:310}),
    ],
    combos:[
      sequence('引弧',['clp','chp','wave'],'蹲姿两拳，命中后向前搓拳。'),
      sequence('回身',['lk','nearHk','moon'],'两次踢击接后搓脚，掠地电打完拉开距离。'),
      sequence('箭雨',['nearHp','wave','super'],'第一箭命中时立刻再搓拳，追击天穹雷阵。'),
      sequence('回雷',['clp','lk','nearHk','moon'],'伏拳后松下，轻脚接重脚，后搓脚拉开。'),
    ],
  }),
  build({
    name:'影镰',style:'疾袭 · 变线',color:'#d193ff',speed:7.6,fist:[-1,-1,-4],foot:[-1,-1,-5],
    uniques:[
      special('wave','逐影步','lp','rush',[7,4,16],93,226,185,'高速贴身追击，落空会暴露身后。'),
      special('moon','潜行刃','clk','sweep',[9,5,19],104,245,167,'低姿滑进，可从高位攻击下穿过。',{level:'low',bottom:14,top:78}),
      special('rise','旋月','spin','spin',[10,6,20],119,264,75,'突进迎击跳跃，命中可接超必杀。',{top:354}),
      special('super','无相之轮','spin','spin',[6,7,24],268,260,343,'短前摇突击，抓对手收招。'),
    ],
    combos:[
      sequence('追影',['lp','nearHp','wave'],'贴身两拳接前冲，继续保持压制。'),
      sequence('挑月',['clk','chp','rise'],'低踢起手接上旋，命中后可再超取消。'),
      sequence('残光',['nearHk','wave','super'],'近距离重踢取消接逐影步，再向前搓拳。'),
      sequence('落月',['jhk','clk','chp','rise'],'轻点上，下落重脚破蹲防，接蹲轻脚、蹲重拳、前下斜前下拳。'),
    ],
  }),
  build({
    name:'日蚀神王',style:'反击 · 蓄势',color:'#ffc867',speed:5.4,fist:[1,2,7],foot:[1,1,8],
    uniques:[
      special('wave','昼蚀','hp','shot',[13,1,17],124,140,0,'慢速光球，可随球接近。',{speed:12,bottom:75,top:224}),
      special('moon','弧光断','spin','spin',[13,5,20],131,250,38,'越过蹲防的劈踢。',{level:'high'}),
      special('rise','返照','guard','counter',[2,13,24],188,274,0,'架势中反制拳脚，不防投技或飞行道具。',{floor:true}),
      special('super','落日金轮','spin','rush',[9,5,28],321,271,219,'以强突进追击光球。'),
    ],
    combos:[
      sequence('暮色',['lp','nearHp','wave'],'贴近出拳接慢速光球。'),
      sequence('蚀影',['clk','chp','moon'],'下段起手接上段，踢开防守。'),
      sequence('日冕',['nearHp','wave','super'],'在光球命中停顿时输入第二段前搓拳。'),
      sequence('掩日',['clp','clk','chp','moon'],'按住下，轻拳、轻脚、重拳，松下再后搓脚收尾。'),
    ],
  }),
  build({
    name:'岚拳',style:'近战 · 连压',color:'#50e7c6',speed:6.7,fist:[-1,-2,4],foot:[0,1,-2],
    uniques:[
      special('wave','断竹拳','hp','rush',[6,4,14],103,247,64,'贴身短进，收招快。'),
      special('moon','折云脚','hk','spin',[10,4,17],117,254,75,'贴身上段踢，打蹲防。',{level:'high',bottom:159,top:304}),
      special('rise','穿林','rise','anti',[4,6,27],131,202,49,'抢先打断，收招长。',{safe:4,top:377}),
      special('super','千峰落','rise','rush',[7,6,26],286,213,158,'近距离贯穿防线，适合接拳。',{top:355}),
    ],
    combos:[
      sequence('寸劲',['lp','nearHk','rise'],'快速探拳，近身踢接穿林。'),
      sequence('踏云',['clk','chp','moon'],'点踝逼出低防，蹲拳接折云脚。'),
      sequence('千峰',['nearHp','wave','super'],'贴身抢攻，命中后快速追加超必杀。'),
      sequence('落峰',['jhk','lp','nearHp','wave'],'轻点上，下落重脚破蹲防，落地轻拳、重拳、前搓拳。'),
    ],
  }),
]

const tables=roster.map(({moves})=>Object.fromEntries(moves.map(m=>[m.id,m])))
export const getMove=(kind:number,id:string):Move=>tables[kind][id]

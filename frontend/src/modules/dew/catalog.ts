// Content uses zero-based chapter, level, lane and species IDs. Keep existing
// species in order: saved decks refer to these indexes.
export const boost = 15
export const chapters = [
  {name:'蜜光花圃', desc:'晴昼每 2.5 秒补充 10 点露水。留出后排种蜜铃兰。'},
  {name:'月影林地', desc:'月下自然补给减半。灯芯荷照亮相邻三行，能看穿隐身。'},
  {name:'潮汐浅湾', desc:'水道里的攻击间隔增加 25%，两种莲荷不受影响。沫鳍獭顺流加速。'},
  {name:'风鸣高原', desc:'每 8 秒强风换行。顺风的兽群移动加快 50%，用缓速与屏障牵制。'},
  {name:'霜晶圣林', desc:'冻土使种植冷却延长 25%。轮换不同种子应对分路突袭。'},
]

export interface Plant {
  name: string
  role: string
  color: string
  desc: string
  unlock: number
  cost: number
  cd: number
  hp: number
  damage: number
  interval: number
}
function seed(name:string, role:string, color:string, desc:string, unlock:number, cost:number,
              cd:number, hp:number, damage=0, interval=0): Plant {
  return {name,role,color,desc,unlock,cost,cd,hp,damage,interval}
}
export const plants = [
  seed('蜜铃兰','产露','#ffc44c','每 8 秒结出 20 点露水，手动采集多得 5 点。', 0,40,3,100,0,8),
  seed('绯羽草','单攻','#f05f49','向前射出绯红叶片，优先迎击本行最近的目标。', 0,50,1.5,115,27,1.15),
  seed('岩鳞果','守护','#ce9451','厚实的鳞壳可以长时间抵挡兽群，适合种在前列。', 0,50,4,620),
  seed('霜鬓菊','减速','#67dbec','寒露让本行目标减速 45%，持续 3 秒。', 1,65,3,110,20,1.4),
  seed('爆浆莓','群攻','#e65498','浆果落地爆开，击中目标周围 1.4 格内的兽群。', 2,95,4,105,51,2.4),
  seed('三弦兰','三路','#a28bee','同时向本行和上下两行发射花瓣。', 4,105,4,105,26,1.5),
  seed('抚心棉','治疗','#ffeeda','每 2 秒为相邻八格内所有受伤植物恢复 34 点生命。', 5,65,4,135,0,2),
  seed('灯芯荷','显隐','#ffe35e','照亮本行及上下两行。向前发射微光，水道不减速。', 6,60,2,140,19,1.3),
  seed('穹针松','破甲','#4fc192','松针破坏护甲的效率为普通攻击的三倍。', 8,85,3,135,43,1.35),
  seed('苔刺团','反伤','#95c73d','每次遭到啃咬时反弹 38 点伤害。', 10,75,5,470),
  seed('双子梨','追踪','#ff9839','双果追击任意方向最近的两个目标，只有一个时集中火力。', 11,120,5,125,31,1.65),
  seed('潮音莲','控场','#649dfc','涟漪缓速并伤害周围 1.6 格内的兽群，水道不减速。', 12,110,4,125,34,2),
  seed('烛冠花','灼烧','#fc7641','点燃目标 3 秒，每秒追加 18 点伤害，绕过护甲。', 14,95,3,130,39,1.35),
  seed('萤丝藤','连锁','#6fea92','荧光沿相距 2 格以内的目标跳跃，最多命中四只。', 16,130,5,115,49,1.65),
  seed('虹晶蕨','提速','#fb8bc2','相邻八格内植物的行动间隔缩短 30%，同类效果不叠加。', 19,90,6,165),
  seed('星轨葵','全场','#ffca52','每行各追击一个最靠近庭门的目标，射程覆盖全场。', 22,185,8,140,42,1.9),
]

function beast(name:string, color:string, desc:string, hp:number, speed:number, damage:number, armor=0, boss=false) {
  return {name,color,desc,hp,speed,damage,armor,boss}
}
export const beasts = [
  beast('灰绒','#9b91ab','步伐悠闲的小毛团，数量一多也能压垮薄弱的防线。', 100,.34,20),
  beast('赤尾','#f7865a','奔跑迅速，单独行动时容易被霜鬓菊牵制。', 87,.64,19),
  beast('角砾犰','#a87a54','背着矿石护甲的掘土客，要先打碎外壳。', 142,.29,31,115),
  beast('雾隐蛾','#ac75cd','靠近庭门 4 格内才显形，灯芯荷能提前照出它。', 110,.45,24),
  beast('沫鳍獭','#6caada','水道里游速翻倍，陆地上步伐较慢。', 130,.30,25),
  beast('霞光蝶','#ff97cf','每 3 秒为两格内的同伴各恢复 35 点生命。', 115,.32,21),
  beast('电鬃貂','#6ed7e1','每隔 5 秒发起短促冲刺，适合用屏障拦截。', 170,.45,28),
  beast('苔甲龟','#85b865','厚重的甲壳下还有顽强的生命力，偏爱漫步。', 205,.25,39,255),
  beast('孢子狸','#fca052','被击倒会分裂出两只灰绒。用群攻收拾它们。', 158,.38,27),
  beast('霜影狐','#8379df','迅捷的猎手，接近庭门 3 格内才显形。', 110,.49,29),
  beast('橡角王','#ba8057','首领。每次撞击对屏障造成双倍伤害，不能让它通过。', 800,.24,44,200,true),
  beast('幽月鸮','#9564c4','首领。隐于夜色，定期召来雾隐蛾助阵。', 1190,.25,48,0,true),
  beast('环潮鲸','#5387ce','首领。每 6 秒在两条水道召集沫鳍獭。', 1320,.24,47,230,true),
  beast('雷冠狮','#f9b84a','首领。生命降至一半时狂奔，受到的减速效果减半。', 1680,.22,55,270,true),
  beast('霜棘鹿','#89d6f2','首领。每 7 秒再生一层寒甲并召来霜影狐。', 1940,.24,62,300,true),
]

export interface Wave {
  at: number
  spawns: {id:number, row:number, delay:number}[]
}
export interface Level {
  name: string
  desc: string
  chapter: number
  energy: number
  rows: number[]
  water: number[]
  waves: Wave[]
  boss: number | null
  foes: number[]
  recommended: number[]
}

// Each line is one wave. Bars mark separate pushes within it. Digits are
// simultaneous lanes of a species, B is the chapter boss. Keep a break before
// each new push while preserving the teaching pace for short formations.
const kinds: Record<string,number> = { g:0, r:1, a:2, f:3, o:4, h:5, e:6, t:7, s:8, x:9 }
function stage(chapter:number, name:string, desc:string, energy:number, recommended:number[], gap:number,
               score:string[], water:number[]=[], rows=[0,1,2,3,4]): Level {
  const waves = score.map((line,i) => {
    const pushes = line.split(' | ')
    // The last wave closes in faster. No following wave needs a regroup window.
    const surge = i === score.length - 1 && pushes.length > 1
    const slot = gap * (surge ? .65 : 1) / pushes.length
    const spawns = pushes.flatMap((push,n) => {
      const groups = push.split(' ')
      const interval = Math.min(1.65,slot / groups.length)
      return groups.flatMap((token,group) =>
        [...token.slice(1)].map(lane => ({
          id: token[0] === 'B' ? 10 + chapter : kinds[token[0]], row: Number(lane),
          delay: n * slot + group * interval,
        })))
    })
    return {at:6 + i * gap,spawns}
  })
  const foes = Array.from(new Set(waves.flatMap(w => w.spawns.map(s => s.id))))
  return {chapter,name,desc,energy,recommended,water,rows,waves,foes,boss:foes.find(id => beasts[id].boss) ?? null}
}

export const levels: Level[] = [
  stage(0,'初露','从中路开始，在三行后排各种一株绯羽草。',160,[0,1,2],13,[
    'g2',
    'g1 g3',
    'g123 g13 g2',
  ],[],[1,2,3]),
  stage(0,'林间飞影','赤尾从两翼奔来，用霜鬓菊留住它。',160,[0,1,2,3],11,[
    'g13 g2',
    'r2 g13 | g2',
    'r13 g2 g2 | r13',
    'g123 r13 | g13 r2',
  ],[],[1,2,3]),
  stage(0,'花径五岔','外侧花径打开，优先照顾两翼。',200,[0,1,2,3,4],12,[
    'g04 g2',
    'g13 r04 | g2',
    'g24 g02 r1 | g13 r4',
    'g01234 r23 | g024 r13 g04',
  ]),
  stage(0,'砾石来客','角砾犰的石壳能挡住不少伤害，集中火力打穿中路。',210,[0,1,2,3,4],13,[
    'a2 g13',
    'g04 r13 | g02',
    'a13 g2 r04 | g04 r2',
    'a2 g13 r2 | g01234 r04 g13 g2',
  ]),
  stage(0,'橡树下的王','橡角王进攻中路，三弦兰可以跨行支援。',220,[0,1,2,3,4,5],13,[
    'g13 g2 | g13',
    'a04 r13 | g24 r0',
    'a2 g04 r2 | g13 r04',
    'g01234 a13 | g024 r13',
    'B2 g13 r04 | g01234 r13 g2 | g13 r04',
  ]),

  stage(1,'月下织网','夜间补给减少，让蜜铃兰提早结露。',220,[0,1,2,4,5,6],13,[
    'g2 g04 | g2',
    'a13 g2 | g04 g2',
    'r04 g13 a2 | g04 r13',
    'a04 g2 g2 | g13 r04 g13',
    'g01234 r24 a1 | g0134 a3 r02 g24',
  ]),
  stage(1,'林深有雾','两株灯芯荷分别种在第二与第四行，能照亮全场。',235,[0,1,2,4,5,7],13,[
    'f13 g2 | g13',
    'g04 f2 r13 | g04',
    'f04 a2 g13 | g02 f13',
    'a13 f2 r04 | g01234 f2',
    'f01234 g13 f2 | a04 g123 r04 f13',
  ]),
  stage(1,'晚霞信使','霞光蝶紧跟石甲而来，用爆浆莓一起击退。',235,[0,1,4,5,6,7],14,[
    'g02 g4 | g2',
    'a2 h2 r13 | g04 g2',
    'f04 g13 h13 | g2 r13',
    'a04 h04 f2 | g0134 f13',
    'a13 h13 f024 | g01234 r13 f04 g2',
  ]),
  stage(1,'沉眠石阵','用穹针松拆除成群的甲壳。',245,[0,1,2,5,7,8],13,[
    'a13 g2 | g13',
    'g04 f13 a2 | g04 r2',
    'a04 h2 g13 | g024 f13',
    'f13 a024 h24 | g0134 r2',
    'a01234 h13 r04 | f13 g024 a2 r13 g04',
  ]),
  stage(1,'掠月之翼','幽月鸮在北侧召来隐蛾，留好照明和穿甲火力。',250,[0,1,2,5,7,8],15,[
    'g04 f13 | g2',
    'a2 f04 r13 | g024',
    'a04 h04 f2 | g13 r2',
    'a13 f024 h13 | g01234 r13',
    'B1 f13 a24 h1 | g01234 f13 r04 g2',
  ]),

  stage(2,'入海口','中央开出水道，沫鳍獭顺流而下。',240,[0,1,4,5,7,9],13,[
    'o2 g04 | g2',
    'g13 o2 g04 | g13 o2',
    'a04 o2 h2 | g0134',
    'o123 g04 r13 | g024 o2 r13',
    'a13 o2 g04 h2 | g01234 o2 r04 g13 o2',
  ],[2]),
  stage(2,'分潮','双子梨可以回头追击漏过前排的小兽。',245,[0,1,5,8,9,10],14,[
    'g2 o13 | g2',
    'a04 o13 | g024',
    'o13 h13 r024 | g024 g2',
    'a2 o13 g04 h2 | g01234 o13',
    'a04 o13 r2 h13 | g01234 o13 a2 r04 g13',
  ],[1,3]),
  stage(2,'三汊浅滩','三条水道同时涨潮，找好潮音莲的落点。',250,[0,1,5,7,9,11],13,[
    'o2 g13 | g13',
    'o04 f13 g2 | g04 o2',
    'f13 o024 h2 | g024 f13',
    'a13 o04 f2 h13 | g01234 o04',
    'o024 a2 f13 o04 | g01234 f13 o024 g13',
  ],[0,2,4]),
  stage(2,'苔甲浮岛','苔甲龟慢慢靠岸，陆路需要更强的破甲火力。',255,[0,1,5,8,9,11],14,[
    'g13 o04 | g2',
    't2 r13 o04 | g13 g2',
    'a13 h13 o04 | g024 r13',
    't13 g2 o04 h2 | g01234 o04',
    'o04 t2 a13 h2 | g01234 o04 r13 g2 g04',
  ],[0,4]),
  stage(2,'潮汐的回音','环潮鲸从南侧出现。沫鳍獭会反复增援。',265,[0,1,5,9,11,12],14,[
    'o13 g2 | g13',
    'a04 o13 r2 | g04 o13',
    't2 o13 h2 g04 | g024 g13',
    't04 h04 o13 r2 | g01234 o13 g2',
    'B3 o13 a2 h3 r04 | g01234 o13 r04 g13 g2',
  ],[1,3]),

  stage(3,'越过风眼','留意顺风行，别让电鬃貂冲进庭门。',255,[0,1,3,5,9,12],13,[
    'e2 g13 | g2',
    'e04 r13 g2 | g13',
    'a13 e2 e04 | g01234 r13',
    'e13 h13 a04 g2 | g01234 e2 r04',
    'e024 e13 a2 h2 | g01234 e13 r024 g13 g04',
  ]),
  stage(3,'散落的孢子','孢子狸分裂成灰绒，萤丝藤适合清理密集兽群。',260,[0,1,4,5,9,13],14,[
    's2 g04 | g13',
    's13 e04 r2 | g04',
    's024 h13 g13 | g024 r13',
    'a04 s13 e2 h2 | g01234 s2 r04',
    's01234 e13 h13 | g01234 s2 e04 r13 g024',
  ]),
  stage(3,'背风坡','厚甲慢行，追风快跑。让两侧火力都能支援中路。',270,[0,1,5,8,11,13],14,[
    'g13 s2 | g04',
    't04 g2 e13 | g13',
    'e13 a04 s2 h2 | g0134 r2',
    's04 t2 h2 e13 | g01234 a13 e04',
    't13 a04 s2 e24 h13 | g01234 e13 s2 r04 g13',
  ]),
  stage(3,'风铃阵','两翼的雾隐蛾藏在顺风里。用灯芯荷为连锁攻击指路。',275,[0,1,5,7,9,13],14,[
    'f04 r2 | g13',
    's13 e2 f04 | g13',
    'a2 f13 e04 s2 | g04 r13',
    's04 f13 h13 e2 | r01234 f13',
    'e13 s024 f04 a13 | r04 f123 e2 r13',
    'f01234 e04 s13 | a24 h24 f013 e2 r04 g123',
  ]),
  stage(3,'雷鸣峰','雷冠狮沿中路下山。用虹晶蕨加强附近植物，再挡住狂奔。',280,[0,1,5,9,12,14],14,[
    'e13 g2 | g13',
    's04 a2 e13 | g024',
    't13 e2 s04 h2 | g024 r13',
    'a024 e13 h13 s2 | g01234 r13',
    's13 e04 t2 h2 r13 | g01234 e13 g2',
    'B2 e13 s04 h2 | a13 g024 r13 | e04 g123 r2 g04',
  ]),

  stage(4,'冰枝','冻土减慢播种。轮换种子，用灯芯荷照出霜影狐。',275,[0,1,5,7,9,13],14,[
    'g2 g04 | g13',
    's13 x04 r2 | g04',
    'a2 x13 e04 h2 | g01234 x2',
    's04 f13 x2 e13 | g01234 x04 r2',
    'x01234 s13 a2 h13 | g01234 e04 f13 r2 g13',
  ]),
  stage(4,'冰壳阵','霜影狐藏在厚重的苔甲间。穿甲和照明缺一不可。',280,[0,1,5,7,8,14],14,[
    'g13 g2 | g04',
    'a04 x13 g2 | g13 r2',
    't2 h2 x04 r13 | g024 r13',
    't13 f2 x04 h13 | g0134 x2',
    'a024 h2 x13 s04 | g01234 r04',
    't04 x13 a2 e04 h2 | g01234 x13 r024 g13',
  ]),
  stage(4,'星光长廊','五路同时亮起，星轨葵可以守住整片林地。',285,[0,1,5,7,13,15],13,[
    'x13 g2 | g13',
    's04 f13 e2 | g024 f13',
    's13 e04 x2 h13 | g01234 x04',
    'x04 a13 h13 s2 | g01234 e13 f2',
    's01234 x024 h13 | g01234 x13 e04 g2',
    'e01234 s13 x04 a2 | g01234 f13 | x024 s2 e13 g04',
  ]),
  stage(4,'倒悬林','甲壳、分裂与冲刺交替出现。尽快建立稳定的供给。',290,[0,1,8,11,13,15],13,[
    'e2 g04 | g2',
    'a13 s2 e04 | g01234',
    't04 s13 h2 e2 | g01234 a2',
    's024 a13 e04 h13 | g01234 e13 g2',
    't13 h13 e024 s2 | g01234 s04 e13 g2',
    't024 a13 h13 s04 | g01234 e13 | a04 s2 e024 g13',
  ]),
  stage(4,'千年霜冠','霜棘鹿沿中路前进，趁它再生寒甲前集中火力。',300,[0,1,7,8,13,15],14,[
    'x13 g2 | g13',
    'a04 x13 s2 | g01234',
    's04 e13 a2 h2 | g01234 x13',
    't13 s2 x04 e2 h13 | g01234 x13 g2',
    't04 a2 e13 h2 x04 | g01234 s13 e04 x2',
    'B2 x13 s04 h2 | a04 g123 e13 | x01234 s2 e04 g13 g04',
  ]),
  stage(4,'霜林围城','极限挑战。十二波兽群接连到来，两次霜棘鹿来袭。',320,[0,1,7,8,13,15],11,[
    'x13 g024 | g13',
    's04 e13 a2 | g024 x13',
    's13 e024 x04 h13 | g01234 x2',
    'a01234 x13 h2 e04 | g0134 s2',
    't04 s13 a2 x13 e2 | g01234 e13',
    'B1 e04 x13 h3 s2 | g0234 a24 x13',
    't13 h13 s024 x13 e04 | g0234 x23 e2',
    's01234 s13 e024 h13 x04 | g01234 x13 g2',
    'a01234 x13 s04 e13 h13 | g01234 e04 x13 g2',
    't024 s13 a04 h2 e13 x2 | g01234 s2 e13 x04',
    't13 x024 s13 e04 h13 s2 | g01234 a04 x13 e2 g04',
    'B3 t04 x13 e024 h3 s13 | g01234 a13 x04 g2 | s024 e13 x024 g13 g04 s2',
  ]),
]

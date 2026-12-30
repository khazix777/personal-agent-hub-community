import { portrait } from './portrait.ts'
import { runnerMotion } from './motion.ts'
import {
  Bone, BufferGeometry, Color, Float32BufferAttribute, Group, MeshPhongMaterial,
  Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3,
} from 'three'

type Point = [number, number, number]
type Section = [number, number, number, number, number?] // local x, y, z, radius, depth
type Paint = number | ((row: number, angle: number) => number)
const { sin, cos, PI } = Math
const blend = (a: number, b: number, w: number) => a + (b - a) * w
const clamp = (x: number) => Math.max(0, Math.min(1, x))
const ease = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x))

/** Original sections in metres. All the coloured panels of one character share one skin. */
export class Loft {
  light=false
  bones: Bone[] = []
  offsets: Vector3[] = []
  positions: number[] = []
  colors: number[] = []
  indices: number[] = []
  joints: number[] = []
  weights: number[] = []

  joint(parent: Bone | null, x: number, y: number, z: number) {
    const bone = new Bone()
    bone.position.set(x, y, z)
    const origin = bone.position.clone()
    if (parent) {
      parent.add(bone)
      origin.add(this.offsets[this.bones.indexOf(parent)])
    }
    this.offsets.push(origin)
    this.bones.push(bone)
    return bone
  }

  // Rings travel along the local Y axis, or parallel-transport along a curve for piping.
  loft(bone: Bone, paint: Paint, path: Section[], steps = 10, curve: boolean | 'wing' = false,
       binding?: (row: number) => [Bone, number]) {
    const base = this.positions.length / 3
    const joint = this.bones.indexOf(bone)
    const shade = new Color()
    const points = path.map(([x, y, z]) => new Vector3(x, y, z).add(this.offsets[joint]))
    const xAxis = new Vector3(1, 0, 0)
    const zAxis = new Vector3(0, 0, 1)
    points.forEach((center, i) => {
      if (curve === 'wing') {
        xAxis.set(0, 1, 0)
        zAxis.set(0, 0, Math.sign(points[0].x - points[1].x))
      } else if (curve) {
        const tangent = new Vector3().subVectors(points[Math.min(i + 1, path.length - 1)], points[Math.max(0, i - 1)]).normalize()
        if (Math.abs(tangent.dot(xAxis)) > .985) xAxis.set(0, 1, 0)
        zAxis.crossVectors(xAxis, tangent).normalize()
        xAxis.crossVectors(tangent, zAxis).normalize()
      }
      const [, , , rx, rz = rx] = path[i]
      const [secondary, weight] = binding ? binding(i) : [bone, 0]
      const other = this.bones.indexOf(secondary)
      for (let j = 0; j < steps; j++) {
        const angle = j * 2 * PI / steps
        const p = center.clone().addScaledVector(xAxis, rx * cos(angle)).addScaledVector(zAxis, rz * sin(angle))
        this.positions.push(p.x, p.y, p.z)
        shade.setHex(typeof paint === 'function' ? paint(i, angle) : paint)
        this.colors.push(shade.r, shade.g, shade.b)
        this.joints.push(joint, other, 0, 0)
        this.weights.push(1 - weight, weight, 0, 0)
        if (i === 0) continue
        const a = base + (i - 1) * steps + j
        const b = base + (i - 1) * steps + (j + 1) % steps
        this.indices.push(a, a + steps, b, b, a + steps, b + steps)
      }
    })
  }

  line(bone: Bone, color: number, r: number, ...points: Point[]) {
    this.loft(bone, color, points.map(([x, y, z]) => [x, y, z, r]), 5, true)
  }

  oval(bone: Bone, color: number, x: number, y: number, z: number, rx: number, ry: number, rz: number, n = 8) {
    this.loft(bone, color, [-1.57, -.85, 0, .85, 1.57].map(a =>
      [x, y + ry * sin(a), z, rx * cos(a), rz * cos(a)]), n)
  }

  ring(bone: Bone, color: number, center: Point, radius: number, size: number, steps = 24) {
    const [x, y, z] = center
    if(this.light) steps=16
    this.line(bone, color, size, ...Array.from({ length: steps + 1 }, (_, i): Point => {
      const a = i / steps * PI * 2
      return [x + radius * cos(a), y + radius * sin(a), z]
    }))
  }

  build(name: string) {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3))
    geometry.setAttribute('color', new Float32BufferAttribute(this.colors, 3))
    geometry.setAttribute('skinIndex', new Uint16BufferAttribute(this.joints, 4))
    geometry.setAttribute('skinWeight', new Float32BufferAttribute(this.weights, 4))
    geometry.setIndex(this.indices)
    geometry.computeVertexNormals()
    const material = new MeshPhongMaterial({ vertexColors: true, specular: 0x24211e, shininess: 24 })
    // Both rigs have at most two influences per vertex. Share one weighted
    // matrix between the normal and position paths, retaining Phong shading
    // and the original bind transforms. Fall back to Three's stock chunks
    // if a future shader layout or artist adds a third influence.
    if (!this.weights.some((w,i) => (i & 3) >= 2 && w !== 0)) {
      material.onBeforeCompile = shader => {
        const chunks = ['skinbase_vertex','skinnormal_vertex','skinning_vertex'].map(k => '#include <' + k + '>')
        if (!chunks.every(k => shader.vertexShader.includes(k))) return
        shader.vertexShader = shader.vertexShader
          .replace(chunks[0], `
            mat4 tideSkin = skinWeight.x * getBoneMatrix(skinIndex.x)
                          + skinWeight.y * getBoneMatrix(skinIndex.y);
            tideSkin = bindMatrixInverse * tideSkin * bindMatrix;`)
          .replace(chunks[1], 'objectNormal = mat3(tideSkin) * objectNormal;')
          .replace(chunks[2], 'transformed = (tideSkin * vec4(transformed, 1.)).xyz;')
      }
    }
    const skin = new SkinnedMesh(geometry, material)
    skin.name = name
    skin.add(this.bones[0])
    skin.bind(new Skeleton(this.bones))
    skin.castShadow = true
    // Both figures always live beside the camera. Avoid rebuilding a deformed bounding sphere.
    skin.frustumCulled = false
    geometry.addEventListener('dispose', () => skin.skeleton.dispose())
    const root = new Group()
    root.name = name
    root.add(skin)
    return root
  }
}

const palettes = [
  [0x15283e, 0x226578, 0xffeed1, 0xe82f18, 0xff7133, 0xffbf52, 0x74ffed],
  [0x103734, 0x1a7460, 0xffdf91, 0x009a88, 0x59e1ac, 0xf7ba43, 0xffefa5],
  [0x30274a, 0x644183, 0xefdafa, 0xf2eeff, 0xcea6ff, 0xffe1ac, 0xfb89fc],
]
const leather = 0x633324, sole = 0x341d21, brass = 0xb4692d, hair = 0x141832
const skin = 0xc47b51, warm = 0xf5ab76

// Left and right coat panels bend with the outer thigh below the sash.
// Vertex weights keep the waist closed while each leg can move freely.
function coatTail(m:Loft,hip:Bone,thigh:Bone,s:number,blue:number,ink:number,gold:number) {
  const rows=[0,.27,.59,.89,.945,1], n=m.light?8:16
  const first=m.positions.length/3
  const c=new Color(), a=m.bones.indexOf(hip), b=m.bones.indexOf(thigh)
  rows.forEach((v,j)=>{
    for(let i=0;i<=n;i++){
      const u=i/n, angle=(u-.5)*2.87
      const flare=v*.014 + .009*sin(5*angle+v*1.2)*v
      const width=.17-.063*v+flare
      const x=s*(.094*v+width*cos(angle))
      const z=(.13+.015*v+flare)*sin(angle)+.003
      const y=.053-(.185+.127*u+.024*sin(u*5))*v
      m.positions.push(x,y+m.offsets[a].y,z)
      c.setHex(j===4?gold:j===5||i===n||i===0||cos(angle*5)<-.45?ink:blue)
      m.colors.push(c.r,c.g,c.b)
      const w=ease(v*1.6)
      m.joints.push(a,b,0,0)
      m.weights.push(1-w,w,0,0)
      if(!i||!j) continue
      const k=first+j*(n+1)+i
      const back=k-n-1
      if(s>0)m.indices.push(back-1,back,k,k,k-1,back-1)
      else m.indices.push(back-1,k,back,k,back-1,k-1)
    }
  })
}

function sundial(m: Loft, body: Bone, gold: number, gem: number, ink: number) {
  const y = .304
  m.loft(body, (i) => [leather, brass, gold, gold, ink, ink][i], [
    [0, y, .071, .122], [0, y, .128, .171], [0, y, .162, .171],
    [0, y, .177, .158], [0, y, .178, .145], [0, y, .179, .0001],
  ], m.light?20:32, true)
  m.ring(body, gold, [0, y, .182], .124, .005)
  if(!m.light) m.ring(body, brass, [0, y, .184], .071, .008)
  for (let j = 0; j < 8; ++j) {
    const a = j * PI / 4
    const radius = j % 2 === 0 ? .144 : .109
    m.loft(body, gold, [
      [0, y, .193, .011], [.054 * cos(a), y + .054 * sin(a), .193, .022],
      [radius * cos(a), y + radius * sin(a), .191, .001],
    ], 5, true)
  }
  m.oval(body, gold, 0, y, .204, .048, .048, .017, 10)
  m.oval(body, gem, 0, y, .217, .031, .031, .014, 10)
}

export type Pose = 'idle' | 'run' | 'jump' | 'slide' | 'turn' | 'stumble' | 'caught'

export function createRunner(skinIndex = 0, lightModel=false) {
  const [ink, blue, ivory, red, light, gold, gem] = palettes[skinIndex] ?? palettes[0]
  const m = new Loft()
  m.light=lightModel
  const hip = m.joint(null, 0, .967, 0)
  const body = m.joint(hip, 0, 0, 0)
  const head = m.joint(body, 0, .537, -.012)
  // Crossed ivory collar over a fitted, indigo riding coat. Corrugations
  // follow the warp of each garment, not a uniform ring around the body.
  const tunic: Section[] = [
    [0,.018,.009,.147,.114],[0,.068,.001,.143,.108],[0,.13,-.001,.122,.089],
    [0,.154,-.002,.124,.091],[0,.173,0,.13,.098],[0,.184,.001,.126,.095],
    [0,.245,0,.136,.106],[0,.295,-.006,.153,.118],[0,.335,-.014,.165,.132],
    [0,.38,-.012,.17,.127],[0,.415,-.006,.178,.109],[0,.45,0,.186,.092],
    [0,.467,.003,.16,.085],[0,.485,0,.079,.068],[0,.545,0,.051,.051],
  ]
  m.loft(body,(i,a)=> {
    if(i>12) return skin
    const front=sin(a)<0
    const bias=Math.abs(cos(a)-.1)
    return !front ? (i>7?blue:ink) : bias>.89?ink : i>6 && bias<(i-6)*.152?ivory:blue
  },tunic,m.light?12:24)
  m.loft(hip, ink, [[0,-.086,0,.108,.075],[0,-.034,.007,.163,.119],
    [0,.028,.003,.167,.122],[0,.079,0,.146,.105]],14)
  // Gold piping traces the edges of the leather sash, with a cloth wrap
  // cinched above it instead of continuous metallic armour.
  m.loft(body,i=>[ink,brass,leather,leather,brass,gold,ink,blue][i],[
    [0,.026,0,.163,.125],[0,.033,0,.163,.126],[0,.038,0,.162,.126],
    [0,.083,0,.149,.116],[0,.086,0,.149,.116],[0,.092,0,.147,.115],
    [0,.106,0,.141,.11],[0,.13,0,.128,.099]
  ],m.light?12:20)
  m.oval(body,gold,0,.059,-.128,.035,.032,.011)
  m.oval(body,gem,0,.059,-.14,.019,.017,.008)
  for (const s of [-1,1]) {
    const binding: Point[]=[
      [s*.105,.105,.082],[s*.136,.344,.071],[s*.143,.438,.061],
      [s*.126,.477,-.01],[s*.118,.437,-.088],[s*.088,.387,-.129],
      [s*.058,.339,-.146],[s*.027,.296,-.13],[0,.262,-.114]]
    m.line(body,ink,.019,...binding)
    m.line(body,ivory,.012,...binding.map(([x,y,z],i):Point=>[x-.009*s,y,z+(i>3?-.011:.011)]))
    if(!m.light) {
      m.line(body,gold,.004,...binding.map(([x,y,z],i):Point=>[x+.008*s,y,z+(i>3?-.018:.018)]))
    }
  }
  m.oval(body,gold,0,.267,-.132,.016,.017,.008)
  sundial(m,body,gold,gem,ink)
  // Bias-cut collar and offset fastening. The scarf sits below the jaw.
  m.loft(body,i=>[red,red,light,red,red,light,red,red,red][i],[
    [-.024,.395,-.121,.009,.01],[-.014,.428,-.074,.092,.078],
    [-.013,.45,-.046,.14,.105],[0,.468,-.019,.169,.132],
    [0,.49,-.011,.149,.121],[.005,.503,-.008,.145,.112],
    [0,.521,-.011,.108,.103],[0,.548,-.012,.094,.089],[0,.558,-.012,.055,.056]
  ],m.light?12:22)
  m.line(body,red,.014,[-.124,.485,-.052],[-.088,.481,-.118],[-.048,.479,-.142],[.009,.481,-.145],[.073,.49,-.113],[.106,.496,-.062])
  m.oval(body,gold,-.115,.476,-.112,.025,.026,.011)
  m.oval(body,gem,-.116,.476,-.123,.015,.015,.008)
  portrait(m,head,gold,red,gem)

  const pony=m.joint(head,0,.237,.133)
  const tip=m.joint(pony,.017,-.069,.179)
  // A single continuous high tie with separately tapered, weighted locks.
  const locks:Section[]=[
    [0,0,0,.035],[.003,.029,.049,.057],[.01,.035,.091,.064],[.018,.019,.132,.064],
    [.025,-.032,.168,.061],[.021,-.083,.193,.055],[.011,-.141,.213,.048],
    [-.01,-.197,.229,.039],[-.036,-.238,.256,.028],[-.073,-.271,.292,.014],[-.1,-.283,.335,.0006]
  ]
  const lockWeight=(i:number):[Bone,number]=>[tip,ease((i-3)/4)]
  m.loft(pony,(_,a)=>cos(a*5)>.83?0x36304d:hair,locks,m.light?9:15,true,lockWeight)
  for(const s of [-1,1]) {
    m.loft(pony,(i,a)=>sin(a*2)>.56 && i<7?0x404264:0x201e36,
      locks.map(([x,y,z,r],i):Section=>[
        x+s*.55*r+.017*s*sin(.63*i)+.045*s*(i/10)**2,
        y+.019*sin(i*.6+s)+.039*(i/10)**3,z+r*.51+.01*s*i/4,Math.max(.0005,r*.53)
      ]),m.light?5:7,true,lockWeight)
  }
  m.loft(pony,i=>i===0||i===3?gold:red,[[0,0,-.018,.051],[0,.001,-.012,.052],
    [0,.009,.019,.051],[0,.014,.027,.054]],10,true)
  // Independent split silk tails, each with a narrow contrasting selvedge.
  // They sweep outside the sun disc and curve behind the moving elbows.
  const ribbons=[-1,1].map(s=>{
    const length=s<0?.79:.59
    const base=m.joint(body,s*.096,.49,.09)
    const end=m.joint(base,s*.166,.032,length*.49)
    const path:Section[]=[]
    for(let i=0;i<=12;i++){
      const u=i/12
      path.push([s*(.174*sin(u*2.06)+u*.162),.064*sin(u*6.8)-.111*u+.035*s*u,
        length*u, (.028+.022*sin(u*PI))*(i===12?.09:1),.006])
    }
    const weight=(i:number):[Bone,number]=>[end,ease((i-4)/5)]
    m.loft(base,(i,a)=>i===10?gold:Math.abs(cos(a))>.8?light:red,path,m.light?8:12,true,weight)
    return {base,end,s}
  })
  const sides = [-1, 1].map(s => {
    const thigh = m.joint(hip, s * .094, -.007, 0)
    const shin = m.joint(thigh, 0, -.443, 0)
    const boot = m.joint(shin, 0, -.419, 0)
    const count=m.light?8:12
    m.loft(thigh,(_,a)=>cos(a)*s>.8?blue:ink,[
      [0,-.492,0,.018],[0,-.46,0,.057,.06],[0,-.423,-.007,.062,.07],
      [0,-.383,-.009,.06,.072],[0,-.364,-.009,.064,.071],[0,-.337,-.015,.065,.073],
      [0,-.25,-.009,.076,.09],[0,-.141,-.003,.087,.104],
      [0,-.068,.002,.089,.113],[0,-.036,.006,.088,.114],[0,.031,.004,.061,.078]
    ],count)
    m.loft(thigh,i=>[brass,leather,leather,brass][i],[
      [0,-.253,-.011,.079,.092],[0,-.247,-.011,.081,.095],
      [0,-.22,-.011,.085,.099],[0,-.214,-.011,.084,.098]
    ],count)
    coatTail(m,hip,thigh,s,blue,ink,gold)
    // The front panel follows the tibia and the back swells with the calf.
    m.loft(shin,(i,a)=>i===8 || i===11?brass:sin(a)<-.58?leather:sole,[
      [0,-.437,0,.043,.051],[0,-.388,.004,.046,.052],
      [0,-.364,.008,.043,.052],[0,-.354,.008,.047,.058],
      [0,-.338,.008,.044,.055],[0,-.283,.013,.046,.06],
      [0,-.202,.019,.057,.069],[0,-.139,.017,.063,.072],
      [0,-.105,.01,.066,.075],[0,-.099,.009,.067,.076],
      [0,-.076,.006,.065,.071],[0,-.068,.003,.064,.068],
      [0,-.059,.003,.064,.068],[0,.009,0,.056,.06],[0,.048,0,.015]
    ],count)
    m.loft(shin,i=>i===0||i===4?brass:blue,[
      [0,-.115,-.067,.004],[0,-.082,-.065,.032,.009],
      [0,-.049,-.058,.044,.017],[0,-.006,-.052,.05,.016],[0,.024,-.044,.027,.012]
    ],m.light?6:9)
    if(!m.light) {
      m.line(shin,gold,.004,[.057*s,-.115,-.025],[.036*s,-.166,-.04],[0,-.209,-.055])
      m.line(shin,brass,.007,[-s*.045,-.332,-.014],[0,-.308,-.049],[s*.046,-.277,-.018])
    }
    m.loft(boot,i=>i<2?sole:i===2?brass:i===5?0x713825:leather,[
      [0,-.096,-.047,.001],[0,-.096,-.052,.054,.129],[0,-.079,-.055,.058,.135],
      [0,-.07,-.055,.058,.136],[0,-.052,-.059,.057,.133],
      [0,-.03,-.058,.055,.119],[0,-.019,-.037,.051,.096],
      [0,.005,-.012,.048,.069],[0,.042,.002,.046,.064],[0,.063,.004,.043,.052]
    ],count)
    m.loft(boot,i=>i===1?gold:sole,[[0,.012,-.011,.05,.073],[0,.024,-.006,.05,.071],[0,.033,0,.049,.067]],count)

    const upper=m.joint(body,s*.186,.435,0)
    const fore=m.joint(upper,0,-.293,0)
    // Loose sleeves gathered at the elbow. Narrow brass edging replaces
    // the old spherical shoulder pads, keeping the runner's arm line clear.
    m.loft(upper,(i,a)=>i<3?ink:i===3?gold:i===5||i===8?0xd1b893:ivory,[
      [0,-.315,0,.02],[0,-.286,0,.043],[0,-.254,0,.044],
      [0,-.243,0,.047],[0,-.234,.006,.055,.06],[0,-.219,.008,.05,.055],
      [0,-.208,.006,.055,.061],[0,-.199,.003,.053,.059],
      [0,-.169,0,.053,.056],[0,-.124,0,.061,.065],[0,-.061,0,.062,.071],
      [0,.004,0,.061,.062],[0,.041,0,.04],[0,.05,0,.011]
    ],count)
    m.loft(upper,(i,a)=>i===1?gold:i===2?ink:cos(a)*s>.33?blue:ink,[
      [0,-.086,0,.064,.074],[0,-.078,0,.068,.075],[0,-.069,0,.067,.074],
      [0,-.051,0,.068,.074],[0,-.029,0,.069,.074],
      [0,.008,0,.063,.068],[0,.036,0,.052,.054],[0,.055,0,.018]
    ],count)
    if(!m.light) m.oval(upper,gold,.067*s,-.032,0,.006,.024,.016,6)
    m.loft(fore,(i,a)=>i===2 || i===8?gold:i===6?brass:i>=10?ink:cos(a)*s>.2?blue:sole,[
      [0,-.269,0,.027],[0,-.245,0,.032,.036],[0,-.232,0,.035,.038],
      [0,-.224,0,.035,.039],[0,-.203,0,.036,.04],[0,-.181,0,.037,.043],
      [0,-.14,0,.041,.046],[0,-.132,0,.043,.048],[0,-.087,0,.05,.052],
      [0,-.078,0,.052,.054],[0,-.062,0,.051,.053],[0,-.018,0,.044,.047],
      [0,.013,0,.041,.042],[0,.038,0,.008]
    ],count)
    if(!m.light) m.line(fore,gold,.003,[s*.05,-.094,0],[s*.035,-.155,-.027],[s*.019,-.198,-.035])
    // Fingerless gloves and a relaxed thumb around the curled index finger.
    m.loft(fore,i=>i===0?leather:sole,[
      [-s*.006,-.352,.015,.016,.024],[0,-.338,.003,.028,.038],
      [s*.003,-.317,0,.031,.042],[0,-.288,-.002,.028,.039],
      [0,-.264,-.003,.029,.035],[0,-.246,0,.031,.034],
    ],m.light?7:10)
    if(m.light) m.oval(fore,warm,-s*.015,-.338,.001,.023,.026,.038,6)
    else for(let f=0;f<4;f++) {
      const z=-.026+.018*f
      const y=-.342+.004*Math.max(0,f-1)
      m.loft(fore,i=>i<2?leather:i===2?warm:skin,[
        [s*.021,y+.017,z,.009],[s*.014,y,z,.011],[-s*.004,y-.009,z,.010],
        [-s*.024,y-.003,z,.010],[-s*.03,y+.013,z,.009],[-s*.029,y+.019,z,.002]
      ],6,true)
    }
    m.loft(fore,i=>i<2?sole:warm,[[-s*.01,-.282,-.023,.013],[-s*.027,-.298,-.029,.014],
      [-s*.036,-.316,-.024,.012],[-s*.038,-.329,-.008,.01],[-s*.034,-.33,-.002,.002]],6,true)
    return { s, thigh, shin, boot, upper, fore }
  })
  const root = m.build('岚绡')

  for(const [name,b] of Object.entries({hip,body,head,pony,tip})) b.name=name
  for(const {base,end,s} of ribbons) {base.name='ribbon'+s; end.name='end'+s}
  for(const {s,thigh,shin,boot,upper,fore} of sides) {
    for(const [name,b] of Object.entries({thigh,shin,boot,upper,fore})) b.name=name+s
  }
  const pose=runnerMotion(hip,body,head,pony,tip,ribbons,sides)
  return { root, pose }
}

/** 噬潮 · a horned ray with hinged fins and a split rudder. Origin at its centre. */
export function createHunter() {
  const m = new Loft()
  const spine = m.joint(null, 0, 0, 0)
  const navy = 0x091629, cobalt = 0x1b4260, jade = 0x16a699
  const gold = 0xe9ab4a, enamel = 0xfff4cc, ember = 0xff6422
  m.loft(spine, (_, a) => sin(a) < -.5 ? 0x295668 : sin(a) > .74 ? cobalt : navy, [
    [0, -.072, -.78, .005], [0, -.057, -.685, .217, .091],
    [0, -.018, -.55, .348, .15], [0, .01, -.309, .408, .209],
    [0, 0, 0, .371, .238], [0, 0, .29, .277, .191],
    [0, .041, .54, .137, .095], [0, .065, .712, .039, .038],
  ], 20, true)
  // Bone crest following the spine. The fins hinge independently over a narrow flexible root.
  m.loft(spine, (i, a) => sin(a) > .69 ? gold : i < 3 ? jade : cobalt, [
    [0, .119, -.555, .009], [0, .182, -.336, .062, .064],
    [0, .241, -.175, .056, .137], [0, .292, -.031, .042, .193],
    [0, .193, .102, .046, .103], [0, .147, .346, .023, .047], [0, .092, .47, .002],
  ], 9, true)
  m.line(spine, gold, .024, [0, .107, -.56], [0, .11, -.615], [0, .034, -.711], [0, -.033, -.76])
  const tail = m.joint(spine, 0, .04, .46)
  const fins = [-1, 1].map(s => {
    const shoulder = m.joint(spine, .23 * s, 0, 0)
    const wing = m.joint(shoulder, .54 * s, .036, -.04)
    const rudder = m.joint(tail, .117 * s, .024, .53)
    const sections: Section[] = [
      [-.12 * s, .021, -.009, .166, .55], [.023 * s, .018, -.02, .152, .58],
      [.19 * s, .023, -.074, .106, .618], [.335 * s, .048, -.131, .084, .52],
      [.46 * s, .052, -.116, .068, .43], [.61 * s, .038, -.087, .051, .369],
      [.77 * s, .011, -.008, .042, .307], [.89 * s, -.014, .072, .032, .25],
      [1.036 * s, -.014, .202, .025, .189], [1.192 * s, .048, .332, .021, .126],
      [1.323 * s, .144, .487, .014, .073], [1.396 * s, .214, .618, .001, .001],
    ]
    const bind = (i: number): [Bone, number] => i < 2 ? [spine, i === 0 ? 1 : .53] : [wing, ease((i - 3) / 4)]
    m.loft(shoulder, (i, a) => {
      const front = s * sin(a)
      if (front > .97 || i >= 10) return enamel
      if (front > .81 || front < -.96) return gold
      if (front < -.88 || (i === 7 && front < -.35)) return jade
      if (cos(a) < -.1) return 0x294f68
      return i === 4 || i === 8 || Math.abs(front) > .54 ? navy : cobalt
    }, sections, 20, 'wing', bind)
    // Inlaid arcs trace the wing camber, using exactly the skin weights of the membrane.
    for (const f of [0, .26]) {
      m.loft(shoulder, f === 0 ? gold : jade, sections.map(([x, y, z, r, d = 0], i) => {
        const q = .45 * cos(PI * (i - 2) / 4) + f
        return [x, y + r * Math.sqrt(1 - q * q), z + d * q, i < 9 ? .012 : .003]
      }), 6, true, bind)
    }
    m.loft(spine, i => [navy, gold, brass, enamel, enamel, enamel, enamel][i], [
      [.241 * s, .024, -.378, .127], [.281 * s, .02, -.486, .122],
      [.32 * s, .028, -.559, .114], [.331 * s, .037, -.614, .101],
      [.338 * s, .096, -.739, .071], [.319 * s, .201, -.836, .041],
      [.264 * s, .341, -.888, .001],
    ], 12, true)
    m.oval(spine, navy, .16 * s, .028, -.633, .119, .069, .055)
    m.oval(spine, ember, .158 * s, .039, -.669, .079, .037, .035)
    m.oval(spine, 0xffdf71, .15 * s, .04, -.693, .039, .024, .019)
    m.oval(spine, navy, .148 * s, .037, -.709, .009, .022, .005)
    m.line(spine, gold, .019, [.056 * s, .046, -.702], [.175 * s, .104, -.657],
      [.275 * s, .122, -.544], [.21 * s, .192, -.188], [.104 * s, .204, .282])
    m.line(spine, enamel, .008, [0, -.076, -.777], [.116 * s, -.101, -.745], [.23 * s, -.083, -.675])
    m.loft(tail, (i, a) => i === 4 || i === 7 ? gold : sin(a) > .52 ? jade : navy, [
      [0, 0, .059, .063], [s * .03, .01, .201, .069], [s * .076, .019, .33, .041],
      [s * .123, .022, .524, .032], [s * .181, .009, .791, .027],
      [s * .279, .067, 1.02, .032], [s * .349, .14, 1.144, .064, .027],
      [s * .364, .226, 1.262, .058, .017], [s * .326, .341, 1.429, .001],
    ], 9, true, i => [rudder, ease((i - 2) / 3)])
    return { s, shoulder, wing, rudder }
  })
  const root = m.build('噬潮')
  function pose(t: number, lunge = 0) {
    const u = clamp(lunge)
    const p = t * 6.8
    spine.position.y = .072 * sin(p - 1.1) + .1 * u
    spine.rotation.set(.075 * sin(p) - .19 * u, .047 * sin(p * .53), .073 * sin(p * .48))
    tail.rotation.set(.17 * cos(p - .7), .23 * sin(p * .58), 0)
    for (const { s, shoulder, wing, rudder } of fins) {
      shoulder.rotation.z = s * (.38 * sin(p) - .15 * u)
      wing.rotation.z = s * (.41 * sin(p - 1.18) + .32 * u)
      rudder.rotation.set(.21 * sin(p), .23 * sin(p * .58 - 1) + s * .15 * sin(p), .53 * s)
    }
  }
  pose(0)
  return { root, pose }
}

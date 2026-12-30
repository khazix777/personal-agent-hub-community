// Head height is 40 in the rig. The drawing uses five units per rig pixel.
// Only constant paths are cached. Wind is applied to the local transform.
type Ctx = CanvasRenderingContext2D
type Paint = string | CanvasGradient
const shapes = new Map<string, Path2D>()
const gold = '#ffe9a4'
const ink = '#101726'
const brass = '#8b5433'

function brush(c:Ctx) {
  const path = (d:string, fill?:Paint, line?:Paint, size=1.5) => {
    let shape = shapes.get(d)
    if (!shape) shapes.set(d, shape = new Path2D(d))
    if (fill) { c.fillStyle = fill; c.fill(shape) }
    if (line) { c.lineWidth = size; c.strokeStyle = line; c.stroke(shape) }
  }
  const line = (d:string, color:Paint, size=1.5) => path(d,undefined,color,size)
  const fade = (x:number,y:number,a:number,b:number,...tones:string[]) => {
    const g = c.createLinearGradient(x,y,a,b)
    tones.forEach((tone,i) => g.addColorStop(i / (tones.length-1),tone))
    return g
  }
  const halo = (x:number,y:number,r:number,...tones:string[]) => {
    const g = c.createRadialGradient(x,y,0,x,y,r)
    tones.forEach((tone,i) => g.addColorStop(i / (tones.length-1),tone))
    return g
  }
  const dot = (x:number,y:number,r:number,color:Paint) => {
    c.beginPath()
    c.arc(x,y,r,0,Math.PI*2)
    c.fillStyle = color
    c.fill()
  }
  const metal = fade(-53,-2,32,100,brass,gold,'#b57439','#ffe9a4','#a36234','#ffd791')
  const steel = fade(-66,53,76,47,'#1a283f','#567689','#1b303f','#728c90','#e1d9ad','#284453')
  const amber = fade(-69,46,70,34,'#683331','#ae7645',gold,'#77412d','#db9c56',gold,brass)
  const jewel = (x:number,y:number,r:number) => {
    c.save()
    c.translate(x,y)
    c.scale(r,r)
    path('M0-14 9 0 0 14-9 0Z',amber,'#532c2a')
    path('M0-10 6 0 0 10-6 0Z','#093c4f',gold,1)
    path('M0-9 5 0 0 8Z','#34abac')
    dot(1,-3,2,'#bcffdc')
    c.restore()
  }
  return {c,path,line,fade,halo,dot,metal,steel,amber,jewel}
}
type Brush = ReturnType<typeof brush>

function face({c,path,line,fade,halo,dot,metal,jewel}:Brush,role:string) {
  const yan = role === 'yan', su = role === 'su'
  const light = su ? '#ffc283' : yan ? '#ffdaaa' : '#ffe5c2'
  const base = su ? '#b96b42' : yan ? '#cc875f' : '#df9776'
  const shadow = su ? '#592c33' : '#834539'
  const shade = su ? '#69232c' : '#a75247'
  const brow = yan ? '#433030' : su ? '#41222a' : '#271f29'
  const skin = halo(37,87,106,light,base,shadow)
  const jaw = su
    ? 'M-35 100Q-35 126-27 146C-21 163 2 179 22 192Q38 202 50 187L62 166Q73 146 68 119Q77 95 67 62C52 18-35 0-35 100Z'
    : yan
    ? 'M-35 100Q-36 113-30 134L-15 173Q-6 185 18 197Q42 204 51 192L59 173Q72 151 68 119Q77 95 67 62C52 18-35 0-35 100Z'
    : 'M-35 100Q-36 113-30 136Q-23 165 22 195Q35 201 45 193L62 171Q71 154 69 123Q76 92 67 62C52 18-35 0-35 100Z'
  path(jaw,skin,'#321f27',2)
  path('M-31 107Q-31 140-6 165L20 185Q32 193 45 189Q39 199 15 191L-16 163Z',
    fade(-23,132,22,187,shadow,shade+'aa',base+'55'))
  path('M-13 103Q-9 141 22 134Q9 141 13 156L-14 138Z',halo(1,133,19,shade+'78',shade+'00'))
  path('M-4 120Q1 138 27 123Q30 111 36 95L9 94Z',halo(15,124,15,light+'8f',light+'00'))
  path('M-30 123C-61 74-68 140-35 148L-24 141Z',fade(-48,111,-34,148,light,base,shadow),'#582b30',2)
  path('M-48 128Q-54 102-38 117L-32 134Q-42 141-42 127Z',shade)
  line('M-47 126Q-46 115-39 123L-40 130',light,1.2)
  line('M-36 139Q-35 147-42 144',metal,2)
  if (!yan) jewel(-37,154,su ? 1.1 : .8)
  // Eyes on different planes, with restrained irises and a dark upper lid.
  c.save()
  if (su) c.transform(.95,0,0,.98,2,.5)
  if (yan) c.transform(1.04,0,0,.92,-3,7)
  path('M-12 97Q6 77 34 101L40 110 29 106Q8 97-12 110Z',fade(0,88,0,109,shadow+'9a',shade+'22',shade+'88'))
  path('M52 99Q64 85 71 92L70 106Q61 98 52 112Z',shadow+'98')
  path(yan ? 'M-14 88Q1 82 23 89L39 98 34 100 8 90Z' :
    su ? 'M-12 92Q1 78 32 90L35 94Q5 83-12 92Z' : 'M-15 92Q-2 81 10 84L36 93 34 96Q4 83-15 92Z',brow)
  path(su ? 'M54 94Q64 84 73 87L72 90Q67 89 56 97Z' : 'M54 97Q65 84 71 87L72 91 55 99Z',brow)
  path('M-4 106Q13 98 33 111Q16 116-4 106ZM54 110Q62 99 70 105L68 111 55 112Z',
    fade(0,102,0,114,'#633b3b','#fff1cf','#dba57f'))
  for (const [x,y,r] of [[19,108,5],[64,107,4.3]]) {
    dot(x,y,r,ink)
    dot(x,y+.7,r-.9,su ? '#b67732' : '#297280')
    dot(x+.6,y,r*.55,'#0a121b')
    dot(x-1,y-1,r*.24,'white')
  }
  line('M-6 105Q10 98 32 110M55 110Q62 102 70 104',brow,yan ? 2.4 : 3.1)
  line('M-4 100Q8 94 27 103M55 105 64 99M8 114Q20 117 26 114',shade,1.1)
  if (!yan) path('M-12 99Q-5 104 6 102L-3 108ZM65 104 74 99 68 108Z',brow)
  c.restore()
  // Nose, philtrum and lips.
  c.save()
  if (!yan) c.transform(.88,0,0,.93,4,7)
  path('M51 99Q51 115 61 130L62 138 42 142 37 139Q46 137 47 125Z',
    fade(43,118,60,119,light+'77',base,shadow+'b0'))
  path('M51 111Q56 126 64 134Q64 137 56 139L46 137 50 126Z',
    fade(50,126,55,140,base,light,shade))
  line('M54 117Q56 125 63 134L61 137M40 140Q42 137 47 140M55 140 58 139',shadow,1.7)
  c.restore()
  line('M42 144 43 148M49 143 51 147',shade+'85',1.3)
  c.save()
  if (su) c.translate(-1,-3)
  const lip = yan ? '#934a3a' : su ? '#9c3130' : '#b84138'
  path(yan ? 'M25 157Q40 152 59 156L46 161 33 161Z' : 'M24 155Q36 154 42 151L47 153 52 151 60 154Q50 164 41 163 33 163 24 155Z',
    fade(43,152,42,164,lip,shade,yan ? base : '#dc7551'))
  line(su ? 'M23 153Q35 159 46 156L59 154' : 'M24 155Q39 157 46 156L59 154',shadow,1.55)
  line('M38 161 46 161',light+'9f',1.4)
  path('M31 168Q44 164 52 166L38 171Z',shadow+'55')
  c.restore()
  if (su) {
    for (const [x,y] of [[4,126],[14,122],[10,130],[22,127],[63,123]]) dot(x,y,1.2,shadow)
  } else if (yan) {
    line('M13 69 8 101M6 114 0 139','#884539',2)
    line('M15 68 10 101M8 114 2 137',light,1)
    c.save()
    c.globalAlpha *= .4
    for (let i=0;i<6;i++) {
      c.translate(5,1)
      line('M4 180 1 186M9 185 8 189',shadow,1.4)
    }
    c.restore()
  }
}

function heroes(b:Brush,role:string,back:boolean) {
  const {path,line,halo,fade,jewel,metal,amber,dot} = b
  const yan = role === 'yan', su = role === 'su'
  const shine = yan ? '#fff9e2' : su ? '#d48a57' : '#7295a3'
  const dark = yan ? '#3a495d' : su ? '#321925' : '#0d1220'
  const middle = yan ? '#bbcdca' : su ? '#8a4430' : '#354755'
  const locks = halo(15,30,118,shine,middle,dark)
  if (role === 'lin') {
    path('M-65 23C-116-28-52-77-15-42 8-36 15 12-7 22Z',halo(-52,-24,52,middle,dark),dark,3)
    line('M-77 9C-87-36-45-61-15-35M-74 2Q-64-42-17-35M-70 13Q-80-26-31-41M-69 8Q-41-41-8-13',shine+'aa',1.6)
    path('M-94 11Q-65 3-51-24L-3-5-12 22-82 36Z',amber,brass)
    path('M-93-32-71-22-50 4-13 17-14 24-58 10-79-7Z',metal,brass)
    line('M-88-26-62-2M-79 11-58-12',gold)
    path('M-47-14Q-25-17-6 4L-11 13Z','#c83a29')
  }
  path('M-45 155C-95 112-88 25-26 7Q34-13 66 35C90 63 71 110 67 130L56 113 8 142-28 173Z',locks,dark,2)
  if (!back) face(b,role)
  if (back) {
    path('M36 16Q84 28 68 116C61 146 47 162 35 181L39 155Q26 174-12 181C-84 174-93 80-59 47Z',locks)
    line('M-65 69Q-42 135 14 157M-27 14Q-14 79 42 123M-60 28Q-52 95 7 124M20 9Q64 47 56 132M34 28Q36 87 53 108',dark+'99',2.4)
    line('M-56 52Q-34 138 24 153M-37 17Q-23 87 40 143M-12 13Q-6 61 23 78M42 28Q61 52 61 94',shine+'aa',2)
  }
  if (back && su) {
    path('M-72 67Q-41-9 26 14 69 35 76 157L57 195Q-9 210-76 157Z',fade(-48,84,58,126,'#171f3c','#584a78','#322950','#68608a','#222341'),ink,2)
    line('M-49 77Q-27 115-61 167M-13 68Q22 132-11 195M46 68Q38 88 64 165',metal,2)
  }
  if (yan) {
    path('M-65 133C-70 78-101 75-110 29Q-84 47-64 32L-92 7C-24 33 15-37 65 22Q92 58 70 83L57 56Q52 71 26 84L32 62Q12 98-23 115L-14 92Q-38 103-25 150L-46 114Z',locks,dark,2)
    path('M-81 17C-22 29 7-26 59 18Q25 3-1 22L25 15Q-42 52-89 44L-52 36Z',shine)
    line('M-104 41C-48 89 12 23 53 24M-53 100Q-22 94 32 45M-92 19Q-64 47-31 32M-90 56Q-45 81 4 54M-70 90Q-31 88-2 63M-15 105Q13 91 25 62M34 74Q57 57 51 40M58 33Q79 54 71 71',dark+'bc',1.5)
    line('M-95 51Q-62 81 25 40M-43 77Q-9 62 34 36M-13 94Q15 72 22 57M44 38Q41 66 35 71M-71 106Q-48 119-36 160',shine,2)
    path('M-95 36-63 52-47 95-30 103-47 108-73 87-93 57-63 80Z',metal,brass)
    jewel(-51,97,.8)
    return
  }
  if (su) {
    path('M-66 137Q-83 38-15 16C26-2 87 17 77 83Q55 78 38 46L52 77Q28 65 14 45-8 103-28 99L-18 80Q-47 107-22 148L-43 122Q-71 156-55 168Z',locks,dark,2)
    line('M-55 85Q-56 57-7 36M-35 87Q-13 83 7 45M-26 88Q-15 83-1 59M22 29Q35 61 43 66M41 32Q56 66 71 71M-54 106Q-34 133-61 170',shine,1.4)
    path('M-85 157C-99 62-63 3-4-2Q64-12 84 73 40 5-19 61-58 81-65 170L-76 143Z',fade(-80,56,23,71,'#16213d','#635c90','#111832','#393d69'),amber,3)
    line('M-77 124C-75 39-13-12 42 19M-65 76Q-42 20 2 22','#c2baba',1.8)
    path('M-33 49-46 2-13 24 19-41 39 15 67 4 64 51Q24 27-33 49Z',metal,brass)
    path('M-27 39-38 14-14 33 19-24 37 25 61 15 57 39Z','#312d4a')
    jewel(17,16,1.6)
    line('M-31 60Q4 89 43 68L65 41M-32 65Q6 96 42 73L67 46',gold,1.7)
    jewel(43,70,.74)
    for (let i=0;i<6;i++) dot(-34-i*4,56+i*6,2.3,metal)
    return
  }
  path('M-49 152C-99 72-53-21 37 6 74 20 91 63 75 93L64 67 48 41C30 82-31 63-21 152L-37 111Q-56 132-43 174L-58 139Z',halo(-13,23,85,middle,dark),dark,2)
  path('M-67 94Q-55 3 39 12C-23 31-47 55-67 94M-45 100Q-31 49 36 34L-15 61Z',middle)
  line('M-60 119Q-90 19 14 6M-65 82Q-56 25 17 15M-58 94Q-37 30 35 20M-47 105Q-35 54 32 32M-23 90Q-17 73 31 55M50 23Q73 39 76 73',shine+'ac',1.5)
  line('M-71 93Q-79 14-3 5M-51 89Q-24 31 39 20M-31 121Q-40 91 20 64M47 42Q60 81 84 79',gold+'77',1.2)
  path('M-85 89Q-42 80-19 44-46 93-90 96L-58 78ZM-72 104-35 84-54 101Z',metal,brass)
  jewel(-65,89,.72)
}

function mask({path,line,halo,fade,amber,metal,steel,dot}:Brush,role:string,back:boolean) {
  const king = role === 'king', guard = role === 'guard', priest = role === 'priest'
  const alloy = king ? amber : steel
  const red = fade(-72,82,73,31,'#37182a','#99433a','#481928','#d44b30','#642533')
  const navy = halo(-19,7,125,'#526174','#1f253b','#090f1a')
  const shadow = '#171220'
  if (priest || role === 'raider') {
    // Salt-stained wool and a shrouded oracle.
    const cloth = priest ? fade(-81,95,70,29,'#1b162c','#594b74','#19182c','#8a7992','#352942') : red
    path(priest ? 'M-88 187Q-80 152-85 98C-89 48-42-30 34-40L64 28Q93 94 80 189L56 175-7 196Z' :
      'M-96 171Q-72 139-84 75C-92 12-8-13 44 17Q80 38 85 110L77 174Q-19 162-116 204Z',
      cloth,ink,3)
    line('M-82 148Q-76 57-17 28M-67 148Q-64 67-6 38M-63 123Q-74 45 8 22',shadow+'a0',3)
    if (back) {
      line('M-73 163Q-21 116 68 160M-63 118Q-24 61 56 32M-48 141Q17 85 63 94',metal,1.8)
      path('M-78 177Q-48 97 27 65L6 137Q21 112 69 75L65 133Q-10 109-78 177',shadow+'8a')
      return
    }
    path('M-41 141C-28 78 12 23 65 43Q92 86 69 166L40 201-15 174Z',shadow,ink,3)
    path('M-64 179Q-54 59 49 21L80 75 51 49Q-15 67-38 176Z',cloth,priest ? metal : '#d97b51',2)
    path('M-13 120Q-3 86 52 78L77 95 63 141Z',halo(40,102,49,'#a76a47','#221620'))
    line('M-2 102 29 112 12 113M55 109 72 102 67 109','#ff965b',3)
    if (priest) {
      path('M-18 102 27 128 74 109 62 168 28 210-6 166Z',amber,shadow,3)
      path('M-9 117 30 139 68 121 56 162 29 194 0 156Z',navy,shadow)
      line('M7 132 25 181 24 146M56 132 34 181 38 146',metal,3)
      path('M-47 81-38-28 3 10 37-55 62 20 84-6 74 77 54 44 33 60 15 44Z',metal,brass,2)
      path('M-35 47-33-8 5 22 34-37 50 26 72 16 70 51 49 35 28 45 7 33Z',navy)
      path('M29 4 42 37 29 94 17 37Z',metal,brass)
      path('M30 19 36 38 29 67 23 37Z','#942627')
      dot(30,39,4,'#ffd485')
      line('M-49 80-58 161M-61 99-74 180',gold,1.6)
      dot(-58,166,6,metal)
      dot(-74,183,5,metal)
    } else {
      path('M-33 136Q23 132 55 118L75 127 63 171 30 198-41 166Z',navy,ink,2)
      line('M-21 140 50 126 68 131M-21 155 53 137M-13 159 38 150','#949ea2',1.8)
      path('M-58 121-40 66-21 94-33 108-6 156-41 136Z',steel,metal,2)
      line('M-63 114Q-33 22 54 17','#ff9467',2)
      path('M-8 23 5-14 19 13 35-6 32 20 16 33Z',metal,shadow)
      dot(-37,108,5,amber)
    }
    return
  }
  // Black fleet, engraved sallet and the sea king's bell crown.
  if (guard) {
    path('M-62 34Q-30-43 20-45L47 7 35 39Z',red,ink,3)
    line('M-36 22-7-25M-17 9 12-33M10 10 20-37','#ffa463',2)
  }
  path('M-94 166C-59 113-103 57-41 17Q43-22 71 54L80 124 62 179 28 201-27 167Z',navy,shadow,3)
  path('M-88 102C-91-21 69-48 83 94L60 77-34 110-68 152Z',alloy,ink,3)
  path('M-98 169-73 96 3 86 10 165-42 193Z',alloy,ink,2)
  line('M-87 162-61 111-28 101M-88 158-29 175-12 168M-57 181-16 187',metal,2)
  if (king) {
    path('M-76 93-102-38-36 17-17-50 11 16 48-57 60 12 94-31 78 88Z',amber,brass,3)
    path('M-69 74-89-17-31 36-16-28 9 43 43-31 57 38 82-6 70 67Z',navy,brass,2)
    line('M-77-5-54 58M-17-22-21 56M42-18 26 56M71 22 64 54',gold,2)
    path('M-81 97-85 61 16 49 83 54 79 99Z',amber,brass)
  } else if (!guard) {
    path('M-94 100Q-31 39 52 49L102 95 48 79-54 114Z',steel,ink,3)
    path('M-41 63-121 1-99 46-72 56-90 62-43 82Z',alloy,metal,2)
    line('M-112 12-53 67M-93 14-39 49',gold,1.4)
  } else {
    path('M-20 71Q-13 6 23-9L52 4 31 81Z',alloy,ink,2)
    line('M-5 58 26 0 38 6M-74 76Q-41 18-10 14',metal,3)
  }
  if (back) {
    path('M-86 86Q-14 108 74 74L75 141 20 180-43 165Z',alloy,ink,2)
    line('M-65 106Q-8 127 67 96M-56 132Q4 145 69 114',ink,3)
    line('M-65 109Q-8 130 67 99M-56 135Q4 148 69 117',metal,2)
    return
  }
  path('M-35 83 47 63 80 80 76 132 32 141-3 132Z',ink)
  path('M-31 80 50 51 86 74 85 99 53 89 21 108-34 98Z',alloy,shadow,2)
  line('M-23 91 19 98 51 80 79 92',gold,2)
  path('M-14 108 32 116 15 120ZM57 114 78 104 68 116Z','#ff713c')
  line('M8 115 22 116M64 113 69 111','#ffeb9e',2)
  path('M-36 108 40 128 82 114 74 165 40 202-15 179Z',alloy,ink,3)
  path('M-21 120 34 140 34 188-9 171Z',navy,metal)
  for (let i=0;i<4;i++) {
    const x = 4 - i*8
    dot(x+18,142+i*3,2.6,amber)
    dot(x+18,155+i*3,2.4,amber)
  }
  path('M38 88 56 79 65 131 46 157 34 122Z',king ? red : steel,metal,2)
  line('M49 87 51 133 46 151M43 160 42 187',gold,2)
  if (king) {
    path('M21 49 46 6 63 48 44 97Z',metal,ink,2)
    path('M32 48 44 21 53 46 44 76Z','#972a25',brass)
    dot(42,43,6,'#ffb85f')
    path('M-46 103-27 124-30 194-66 165Z',amber,shadow,3)
    line('M-50 141-37 166-38 127',ink,3)
  } else if (!guard) {
    path('M-70 85-41 63-13 83-26 126-68 120Z',alloy,ink,2)
    dot(-39,96,19,metal)
    dot(-39,96,15,ink)
    dot(-39,96,11,red)
    dot(-34,92,4,gold)
  }
}

export function paintHead(c:Ctx, role:string, wind:number, back:boolean):void {
  c.save()
  c.scale(.2,.2)
  c.lineJoin = c.lineCap = 'round'
  const b = brush(c)
  if (['lin','yan','su'].includes(role)) heroes(b,role,back)
  else mask(b,role,back)
  if (role === 'lin' || role === 'yan' || role === 'su') {
    c.translate(-49,82)
    c.rotate(wind*.074)
    if (role === 'yan') {
      b.path('M-4 15C-38 40-19 73-48 103Q-16 75-9 41L0 24Z',b.fade(-34,34,2,49,'#e3e6dc','#617b8f','#f9f2cf'),ink,1.2)
      b.line('M-10 20Q-31 78-55 87M-8 35Q-9 69-31 78','#f1e4c9',1.6)
    } else if (role === 'lin') {
      b.path('M6 13Q-21 40-1 73C-5 68-9 43 6 13Z',ink)
      b.line('M-12 21Q-34 55-5 89M2 19Q-8 46 8 64','#212634',1.3)
      b.line('M-11 42Q-13 62-7 77','#cca36e',1)
    } else {
      b.path('M0 12C-19 61-3 65-8 88Q-11 96-19 85C-8 101 3 86-5 65L6 7Z','#492133')
      b.line('M1 18Q-17 45-8 78','#d38c59',1.3)
      b.line('M-14 4Q-28 62-13 101',gold,1.7)
      b.dot(-13,101,4.5,b.metal)
    }
  }
  c.restore()
}

export function paintLocks(c:Ctx, role:string, wind:number, back:boolean):void {
  if (role !== 'lin' && role !== 'yan' && role !== 'su' && role !== 'king') return
  c.save()
  c.scale(.2,.2)
  c.transform(1,0,wind*.072,1,back ? 4 : 0,0)
  const {path,line,fade,metal} = brush(c)
  if (role === 'yan') {
    path('M-39 39C-204 34-64 330-261 435Q-183 423-161 371C-191 517-277 515-293 554Q-172 519-135 442-159 530-225 591C-76 555-112 313 3 139Z',
      fade(-160,331,-72,370,'#465778','#c3d6d3','#fff0ce','#64818e','#2b3954'),ink,3)
    line('M-41 60C-162 92-53 499-251 533M-40 81C-153 196-64 501-194 562M-61 112C-127 216-82 348-212 420','#fff6d6',3)
    line('M-43 86C-129 179-80 454-243 524M-60 95C-128 162-84 364-176 406','#253b5a',2)
  } else if (role === 'su') {
    path('M-65 64C-85 185-153 142-151 287Q-162 403-266 449Q-210 453-151 413L-184 528Q-2 466 21 179L35 64Z',
      fade(-162,187,-19,230,'#20223b','#4a5980','#26244b','#141c30'),metal,3)
    line('M-70 112C-54 200-172 172-144 338Q-181 442-238 444M-123 260Q-57 436-162 506','#c1ab87',2)
  } else {
    path('M-54 8C-124 26-78 216-207 241Q-150 228-100 171C-123 264-165 285-257 302Q-134 316-92 233L-22 43Z',
      fade(-165,136,-50,173,'#721f26','#ee693f','#9f1f1f','#471a29'),ink,2)
    line('M-46 24C-80 40-51 297-221 302',metal,2)
  }
  c.restore()
}

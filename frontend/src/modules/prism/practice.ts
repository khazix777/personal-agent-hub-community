import { CORE_REACH, HEAVY, REACH, type Battle, type Input } from './battle.ts'

const empty: Input = {}
const approach: Input = {left:true}
const guardTest: Input = {core:true}
const dodgeTest: Input = {skill:true}

// The opening drill uses the regular opponent. Then the instructor demonstrates
// a blockable core and a breaker, repeating missed exercises at combat speed.
export class Practice {
  step=0
  private repeat=0
  private dodges=0
  private parries=0
  private lastHint=''
  get hint(){return this.lastHint}

  instruction(b: Battle): Input | undefined {
    if(this.step<4)return
    const foe=b.right[0], hero=b.left[0]
    const gap=foe.x-hero.x
    if(this.step>5 || foe.casting || this.repeat>0)return empty
    if(this.step===4)return gap>CORE_REACH ? approach : guardTest
    return gap>HEAVY[foe.kind] ? approach : dodgeTest
  }

  advance(b: Battle, input: Input) {
    const me=b.left[0], foe=b.right[0]
    me.hp=me.maxHp
    foe.hp=foe.maxHp
    if(b.time>80)b.time=0
    if(this.repeat>0)this.repeat--
    const before=this.step
    switch(this.step){
      case 0: if(input.right && foe.x-me.x<=REACH[me.kind])this.step++; break
      case 1:
        if(b.events.some(e=>!e.side && e.strike==='attack' && e.type==='hit'))this.step++
        break
      case 2:
        if(b.events.some(e=>!e.side && e.strike==='skill' && e.type==='hit')){
          // The required order is skill then core. An earlier stray core can
          // consume the first imprint. Let the player retry rather than lock up.
          if(foe.aura) this.step++
          else me.cd.skill=0
        }
        break
      case 3:
        if(b.events.some(e=>!e.side && e.strike==='core' && e.type==='combo'))this.step++
        else if(!foe.aura){
          me.cd.skill=0
          me.cd.core=0
          this.step=2
        }
        break
      case 4:
        if(b.stats.parries>this.parries || b.events.some(e=>e.side && e.type==='block' && e.strike==='core'))this.step++
        break
      case 5:
        if(b.stats.dodges>this.dodges && b.events.some(e=>e.side && e.type==='miss' && e.strike==='skill'))this.step++
        break
      case 6: if(b.events.some(e=>!e.side && e.type==='swap'))this.step++; break
    }
    this.dodges=b.stats.dodges
    this.parries=b.stats.parries
    if(this.step===4 || this.step===5){
      if(before!==this.step || b.events.some(e=>e.side && (e.type==='hit' || e.type==='miss'))){
        // Refresh only the two demonstration cooldowns. Training never pays out.
        this.repeat=48
        if(this.step===4)foe.cd.core=0
        else {foe.cd.skill=0;me.cd.dash=0}
      }
    }
    this.lastHint=''
    if(this.step===6 && b.left.length===2 && (me.dashTime || me.cd.swap)){
      this.lastHint='等待闪避结束和换人就绪。'
    }else if(this.step===5 && !(foe.casting==='skill' && foe.windup<=.32)){
      this.lastHint='等待对手蓄力，命中前再闪避。'
    }else if(this.step===2 && foe.x-me.x>HEAVY[me.kind]){
      this.lastHint='按 D 靠近后按住 K，重击必须命中。'
    }
    return this.step>before
  }
}

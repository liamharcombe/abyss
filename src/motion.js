import { clamp } from './config.js'
import { shine } from './decay.js'

export const mix = (a,b,t) => a+(b-a)*t
export function ease(t) {
  t = clamp(t)
  return t*t*(3-2*t)
}

// Only transferred energy warms a branch. Retain the old bud for one
// interpolated step if a contact breaks early, even if erosion renumbers it.
export function feedingFrame(c,previous,t) {
  const before=clamp((previous?.rate ?? 0)/.045)
  const after=clamp((c.feeding?.rate ?? 0)/.045)
  const strength=mix(before,after,t)
  if(strength<=0) return null
  const i=c.feeding?.i ?? c.nodes.indexOf(previous.bud)
  if(i<=0) return null
  return {i,strength}
}

// Keep just the previous step's visual properties. Node identity survives
// erosion even when surviving branches move to different array indices.
export class Motion {
  constructor(s) {
    this.nodes = new WeakMap()
    this.colonies = new WeakMap()
    this.fields = {}
    this.flights = []
    this.landings = new WeakSet()
    this.retired = []
    for (const spore of s.spores) {
      this.flights.push({spore,x:spore.x,y:spore.y,drifting:true})
    }
    this.capture(s)
  }

  capture(s) {
    for (const key of ['food','u','v']) {
      this.fields[key] ??= new Float64Array(s.field[key].length)
      this.fields[key].set(s.field[key])
    }
    for (const c of [...s.live,...s.reef]) {
      let colony = this.colonies.get(c)
      if (!colony) {
        colony = {}
        this.colonies.set(c,colony)
      }
      colony.light = c.deathLight ?? shine(c)
      colony.rate = c.feeding?.rate ?? 0
      colony.bud = c.feeding ? c.nodes[c.feeding.i] : null
      colony.fade = c.fade ?? 0
      colony.size = c.nodes.length
      for (let i=0;i<c.nodes.length;i++) {
        const n = c.nodes[i]
        let old = this.nodes.get(n)
        if (!old) {
          old = {pattern:i}
          this.nodes.set(n,old)
        }
        old.vitality = n.vitality
        old.mineral = n.mineral ?? 1
        old.radius = n.radius
        old.children = 0
        if (n.p>=0) this.nodes.get(c.nodes[n.p]).children++
      }
    }
  }

  advance(world) {
    const s = world.s
    this.capture(s)
    this.flights.length = 0
    this.landings = new WeakSet()
    const reef = s.reef
    world.step(flight=>{
      this.flights.push(flight)
      if (flight.seedling) this.landings.add(flight.seedling)
    })
    // An eviction at the skeleton limit can retire a still-visible colony.
    const remaining = new Set(s.reef)
    this.retired = reef.filter(c=>c.nodes.length && !remaining.has(c))
  }
}

export function sporeFrame(flight,t) {
  const {spore,x,y,drifting,released,seedling} = flight
  const travel = seedling ? Math.min(1,t/.75) : t
  const appear = released ? ease(t*3) : 1
  const fade = seedling ? ease((t-.75)*4) : ease(t)
  return {
    x:mix(x,spore.x,travel),
    y:mix(y,spore.y,travel),
    opacity:appear*(drifting ? 1 : 1-fade)
  }
}

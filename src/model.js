import { W, H, REEF_HEIGHT, CELL, clamp, edgeWeight, seabed, settings as cfg, random } from './config.js'
import { sample, transport, newField } from './field.js'
import { traits, capacity, seedling, genome, grow, Habitat } from './growth.js'
import { die, dieback, erode, senescence } from './decay.js'
import { feedingArea, upkeep } from './depth.js'
import { transfer, detach } from './predation.js'

export const version = 5
export const statsKeys = ['births','deaths','starved','broken','aged','released','rescues','eroded','limited']
export function metrics(s) {
  const n = Math.max(1,s.live.length)
  const spread = values => {
    const mean = values.reduce((a,b)=>a+b,0)/n
    return Math.sqrt(values.reduce((sum,x)=>sum+(x-mean)**2,0)/n)
  }
  const genes = Object.keys(traits)
  const genetic = genes.reduce((v,k)=>v+spread(s.live.map(c=>c.g[k])),0)/genes.length
  const form = [
    c=>c.height/(c.height+c.maxX-c.minX+1),
    c=>c.forks/c.living*2,
    c=>Math.log(c.living)/Math.log(s.deep ? cfg.segmentsPerColony : cfg.baseSegments)
  ].reduce((v,fn)=>v+spread(s.live.map(fn)),0)/3
  return {
    age:s.age, population:s.live.length, genetic, form,
    lines:new Set(s.live.map(c=>c.lineage)).size,
    generation:Math.max(0,...s.live.map(c=>c.generation)),
    mass:s.live.reduce((v,c)=>v+c.living,0),
    nutrition:s.field.food.reduce((a,b)=>a+b,0)/s.field.food.length,
    births:s.stats.births, deaths:s.stats.deaths
  }
}

function create(seed,deep) {
  const ceiling = H-REEF_HEIGHT
  const rows = Math.ceil(REEF_HEIGHT/CELL)
  return {version, seed, deep, rng:seed, age:0, seasonStart:0, nextId:1, barren:0, ceiling,
    live:[], reef:[], ghosts:[], spores:[], history:[], field:newField(rows),
    stats:Object.fromEntries(statsKeys.map(k=>[k,0]))}
}

export class World {
  constructor(source = 781649, deep = cfg.deepWater) {
    const fresh = typeof source==='number'
    const s = this.s = fresh ? create(source,deep) : source
    this.habitat = new Habitat(s)
    this.localTransfers = new Map()
    this.allocateBuffers()
    if (fresh) this.populate()
  }

  allocateBuffers() {
    const size = this.s.field.food.length
    this.demand = new Float64Array(size)
    this.obstruction = new Float64Array(size)
    this.buffer = new Float64Array(size)
  }

  add(c) {
    this.s.live.push(c)
    this.habitat.insert(c,0)
  }

  populate() {
    const s = this.s
    transport(s,this.obstruction,this.buffer,true)
    // Stagger founder ages in a resource-rich nursery. Only size opportunities
    // and positions are seeded. Every edge is grown by the ordinary tip rules.
    for (let i=0; i<39; i++) {
      const x = (i+.22+.56*random(s))*W/39
      const c = seedling(s,x,seabed(x))
      this.add(c)
      const rounds = i%9===4 ? 53 : i%4===1 ? 26+random(s)*11 : 3+random(s)**2*21
      for (let j=0; j<rounds; j++) grow(s,this.habitat,c,true)
      c.age = Math.floor(rounds*cfg.step*cfg.growthInterval)
      c.energy = capacity(c)*(.44+.39*random(s))
      c.buds = Math.floor(random(s)*cfg.growthInterval)
    }
    this.feed(true)
    s.history.push(metrics(s))
  }

  feed(initial = false) {
    const {s, obstruction, demand, buffer} = this
    obstruction.fill(0)
    demand.fill(0)
    for (const c of s.reef)
      for (const n of c.nodes) obstruction[n.site] += n.radius*n.mineral
    for (const c of s.live) {
      for (const n of c.nodes) {
        obstruction[n.site] += n.radius*(n.mineral ?? 1)
        if (n.mineral!=null) continue
        demand[n.site] += cfg.uptake*feedingArea(c.g,n.radius,s.deep)
      }
    }
    if (!initial) transport(s,obstruction,buffer)
    const {food,u,v} = s.field
    // All residents of a cell share one finite pool simultaneously.
    for (let i=0; i<food.length; i++) {
      buffer[i] = food[i]/(1+demand[i])
      food[i] = buffer[i]
    }
    for (const c of s.live) {
      const root = c.nodes[0]
      const leverage = s.deep ? 95+root.radius**2*26+Math.min(c.loops,12)*12 : 95
      let taken = 0, tissue = 0, stress = 0
      for (const n of c.nodes) {
        if (n.mineral!=null) continue
        const area = feedingArea(c.g,n.radius,s.deep)
        taken += area * buffer[n.site]
        tissue += upkeep(c.g,n.radius,s.deep)
        const exposure = (u[n.site]**2+v[n.site]**2) * (1+Math.abs(n.y-root.y)/leverage)
        stress += exposure / (.28+n.radius**2)
      }
      c.intake = taken*cfg.uptake*cfg.energyYield
      c.stress = stress/(c.living+c.loops*4)
      c.cost = tissue*cfg.maintenance*(.88+.24*c.g.reserve+.08*c.g.reach) + .03*stress
    }
    if (initial) return
    transfer(s,this.localTransfers)
    for (const c of s.live) {
      c.intake += c.gained-c.lost
      c.energy = Math.min(capacity(c),c.energy+c.intake-c.cost)
      c.damage = clamp(c.damage + cfg.fatigue*(c.stress-.35))
    }
  }

  release(c) {
    const s = this.s, g = c.g
    const charge = (24+g.dispersal*23) + capacity(c)*.075
    if (c.age<3600*cfg.maturityHours || c.living<6 || c.cooldown>0 ||
        c.energy<charge+capacity(c)*(.52-.37*g.fecundity) ||
        random(s)>.045+.1*g.fecundity || s.spores.length>=cfg.spores) return
    const tissue = c.nodes.length===c.living ? c.nodes : c.nodes.filter(n=>n.vitality>0)
    const n = tissue[Math.floor(random(s)*tissue.length)]
    const sign = random(s)<.5 ? -1 : 1
    const y = Math.max(Math.min(n.y,s.ceiling),n.y-4)
    s.spores.push({x:n.x, y, vx:sign*(1+random(s)*6)*g.dispersal,
      lift:4+g.dispersal*20, age:0, g:genome(s,g), parent:c.id, lineage:c.lineage,
      generation:c.generation+1})
    c.energy -= charge
    c.spent += charge
    c.cooldown = Math.floor(65+180*(1-g.fecundity))
    s.stats.released++
  }

  settle(p) {
    const {s,habitat} = this
    p.age++
    const x = p.x + sample(s.field.u,p.x,p.y)*17+p.vx+(random(s)-.5)*4
    p.vx *= .96
    const lifespan = s.deep ? 170+700*p.g.dispersal : 170
    if (x<3 || x>W-3 || p.age>lifespan) return false
    p.x = x
    const limit = Math.min(s.ceiling,p.y)
    p.y = Math.max(limit,p.y + sample(s.field.v,p.x,p.y)*17 + (p.age<=p.lift ? -4:6))
    const floor = seabed(p.x)
    if (p.age<=p.lift || p.y<floor) return true
    p.y = floor
    if (s.live.length>=cfg.population || habitat.count>=cfg.totalSegments) {
      s.stats.limited++
      return false
    }
    let viable = true
    // A little more room between roots on the exposed lip of the plateau.
    const clearance = 11+edgeWeight(Math.min(p.x,W-p.x),cfg.edgeWidth)
    habitat.near(p.x,p.y,clearance, ({i},d)=>{
      if (i===0 || d<32) viable=false
    })
    if (viable) {
      this.add(seedling(s,p.x,p.y,p))
      s.stats.births++
      const parent = s.live.find(c=>c.id===p.parent)
      if (parent) parent.offspring++
    }
    return false
  }

  step(onFlight) {
    const s = this.s
    s.age += cfg.step
    this.feed()
    const survivors = []
    for (const c of s.live) {
      c.age += cfg.step
      c.cooldown = Math.max(0,c.cooldown-1)
      c.spent = 0
      const late = senescence(c)
      const cause = c.energy<=0 ? 'starved' : c.damage>=1 ? 'broken'
        : late>0 && random(s)<late**2*cfg.step/6500 ? 'aged' : ''
      if (cause) {
        s.stats.deaths++
        s.stats[cause]++
        die(c,cause)
        s.reef.push(c)
        continue
      }
      dieback(c,s.field.food,s.deep,this.localTransfers)
      this.release(c)
      if (--c.buds<=0) {
        grow(s,this.habitat,c)
        c.buds = Math.max(1,Math.round(cfg.growthInterval*(.7+.62*c.g.fecundity)*(.8+random(s)*.4)))
      }
      survivors.push(c)
    }
    s.live = survivors
    detach(s)
    erode(s,this.habitat)
    s.spores = s.spores.filter(p=>{
      // Settlement mutates the spore and can remove it on this very step.
      const {x,y,age} = p
      const population = s.live.length
      const drifting = this.settle(p)
      onFlight?.({spore:p, x, y, released:age===0, drifting, seedling:s.live[population]})
      return drifting
    })
    s.barren = s.live.length || s.spores.length ? 0 : s.barren+cfg.step
    if (s.barren>=cfg.rescueHours*3600) {
      for (let i=0;i<10 && this.habitat.count<cfg.totalSegments;i++) {
        const x = (i+.1+random(s)*.8)*W/10
        this.add(seedling(s,x,seabed(x)))
      }
      s.stats.rescues++
      s.barren=0
    }
    if (s.age-s.history.at(-1).age>=cfg.sampleSeconds) {
      s.history.push(metrics(s))
      if (s.history.length>cfg.history) s.history.shift()
    }
  }
}

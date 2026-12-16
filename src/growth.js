import { W, clamp, colonyLimit, edgeWeight, random, seabed, settings as cfg } from './config.js'
import { cell, sample } from './field.js'
import { attach } from './predation.js'

export const traits = {
  branching: 'Branch initiation', angle: 'Fork angle', symmetry: 'Fork symmetry',
  curl: 'Curvature', persistence: 'Persistence', upright: 'Vertical bias',
  taxis: 'Nutrient response', flow: 'Current response', avoidance: 'Space seeking',
  fusion: 'Fusion affinity', dominance: 'Tip dominance', onset: 'Branch delay',
  girth: 'Structural investment', reach: 'Segment length', reserve: 'Storage',
  fecundity: 'Reproductive effort', dispersal: 'Dispersal', pigment: 'Pigment',
  predation: 'Branch predation'
}

export function genome(s, parent) {
  const g = {}
  for (const k in traits) {
    if (!parent) g[k] = random(s)
    else {
      let value = parent[k]
      if (random(s) < cfg.mutationChance)
        value += (random(s)+random(s)-1)*cfg.mutationSize * (random(s)<.06 ? 3 : 1)
      g[k] = clamp(value)
    }
  }
  return g
}

export function capacity(c) {
  return (32 + c.living*1.45) * (1 + c.g.reserve*1.5)
}

export function seedling(s, x, y, spore = null) {
  const id = s.nextId++, g = spore?.g ?? genome(s)
  return {
    id, g, anchor:0, anchorIndex:-1, living:1, parent: spore?.parent ?? 0, lineage: spore?.lineage ?? id,
    generation: spore?.generation ?? 0, offspring: 0, age: 0, energy: 19,
    damage: 0, intake: 0, cost: 0, stress: 0, spent: 0, gained:0, lost:0, buds: 0,
    cooldown: 0, height: 0, minX: x, maxX: x, forks: 0, loops: 0,
    nodes: [{ x, y, p: -1, depth: 0, radius: 1.5, site: cell(x,y,s.field?.food), vitality:1 }],
    tips: [{ i: 0, a: (random(s)-.5)*.82, bend: 0, rank: 0, rest: 0, since: 0 }]
  }
}

// Each segment is indexed by its distal point. Its maximum length (12)
// is below a bucket width. Look one bucket beyond the search radius.
const bucket = n => Math.floor(n.x/24) + 128*Math.floor(n.y/24)
export class Habitat {
  constructor(s) {
    this.grid = new Map()
    this.peakY = new WeakMap()
    this.count = 0
    for (const c of [...s.reef, ...s.live])
      c.nodes.forEach((n,i) => this.insert(c,i))
  }
  insert(c,i) {
    const n = c.nodes[i], key = bucket(n)
    // Cache the highest point on this path only. Parent-first insertion
    // reconstructs it from the tree on load and after erosion.
    this.peakY.set(n,n.p<0 ? n.y : Math.min(n.y,this.peakY.get(c.nodes[n.p])))
    if (!this.grid.has(key)) this.grid.set(key, [])
    this.grid.get(key).push({ c, n, i })
    this.count++
  }
  remove(c) {
    for (const key of new Set(c.nodes.map(bucket))) {
      const remaining = this.grid.get(key).filter(item=>item.c!==c)
      if (remaining.length) this.grid.set(key,remaining)
      else this.grid.delete(key)
    }
    this.count -= c.nodes.length
  }
  near(x,y,r,visit) {
    for (let j=Math.floor((y-r)/24); j<=Math.floor((y+r)/24); j++)
      for (let k=Math.floor((x-r)/24); k<=Math.floor((x+r)/24); k++) {
        const list = this.grid.get(j*128+k)
        if (list) for (const item of list) {
          const d2 = (x-item.n.x)**2 + (y-item.n.y)**2
          if (d2 < r*r) visit(item, d2)
        }
      }
  }
}

const side = (a,b,c) => (b.x-a.x)*(c.y-a.y) - (b.y-a.y)*(c.x-a.x)
function crosses(a,b,c,d) {
  return side(a,b,c)*side(a,b,d)<0 && side(c,d,a)*side(c,d,b)<0
}

function steer(s, habitat, c, tip, n) {
  const {g} = c, {food,u,v} = s.field
  // Dominant leaders start spreading nearer the surface. Descending
  // daughters keep the transition reached by their own ancestors.
  const start = cfg.crownDepth*(1.2-.4*g.dominance)
  const clearance = habitat.peakY.get(n)-s.ceiling
  const progress = clamp((start-clearance)/(.7*start))
  const crown = progress*progress*(3-2*progress)
  const dx = sample(food,n.x+25,n.y) - sample(food,n.x-25,n.y)
  const dy = sample(food,n.x,n.y+25) - sample(food,n.x,n.y-25)
  let crowd = 0
  const ax = Math.cos(tip.a), ay = Math.sin(tip.a)
  habitat.near(n.x,n.y,26+6*crown, ({n:b},d) => {
    if (d>0) crowd += ((n.x-b.x)*ax+(n.y-b.y)*ay) / (d+20)
  })
  const noise = (random(s)-.5)*(.49-.36*g.persistence)
  tip.bend = tip.bend*.68 + noise*.42 + (g.curl-.5)*.058
  const toward = g.taxis*(dx*ax + dy*ay)*.63
  const drift = (g.flow-.42)*.24*(u[n.site]*ax+v[n.site]*ay)
  const canopy = edgeWeight(n.y-s.ceiling,cfg.canopyDepth)
  const rim = edgeWeight(Math.min(n.x,W-n.x),cfg.edgeWidth)
  const upright = ay*(.035+.17*g.upright)*(tip.rank ? .78 : 1.3)*(1-crown*(1-.055*g.upright))
  let turn = tip.bend + toward + drift - upright + crowd*g.avoidance*(.68+.12*crown)
  if (rim || canopy) {
    // Turn towards the nearer tangent, letting the current break a head-on
    // approach. Combine the two normals at corners so they don't fight.
    const side = n.x<W/2 ? -1 : 1
    const across = canopy*(ay+.32*u[n.site])-rim*side*(ax+.12)
    const outward = Math.max(canopy*clamp(ax+.22),rim*clamp(side*ay+.08))
    turn += Math.sign(across || turn || 1)*outward*(.52+.21*g.avoidance)
  }
  return tip.a + clamp(turn,-.49,.49)
}

// One local developmental decision. A fusion is a terminal edge referencing
// another node, never a change to the parent tree used for load propagation.
function extend(s, habitat, c, tip, nursery) {
  const { g, nodes } = c, n = nodes[tip.i]
  const length = (6.6+4.6*g.reach)*(.88+random(s)*.18)
  const radius = .53 + .92*g.girth
  const a = steer(s, habitat, c, tip, n)
  const b = {x:n.x+length*Math.sin(a),y:n.y-length*Math.cos(a)}
  if (b.x<4 || b.x>W-4 || b.y<s.ceiling) {
    // Keep turning in place until a full segment fits, including buds
    // already touching the ceiling in an older save.
    tip.a = a
    return [tip]
  }
  let blocked = b.y>seabed(b.x)-2
  let target = null, closest = 31, prey = null, nearest = 49
  const hunting = !nursery && !c.feeding && tip.i>0 && g.predation>0
  habitat.near(b.x,b.y,25, (item,d) => {
    if (item.n===n) return
    if (hunting && d<nearest && item.c!==c && item.i>0 && item.c.living>=8 &&
        item.n.mineral==null && item.n.join==null &&
        (item.n.x-n.x)**2+(item.n.y-n.y)**2<=cfg.contactReach**2) {
      prey=item
      nearest=d
    }
    if (d<closest && item.c===c && item.n.y>=s.ceiling && item.n.vitality>0 && item.i!==n.p && !('join' in item.n)
        && Math.abs(item.n.depth-n.depth)>2) {
      target = item
      closest = d
    }
    if (d < (2.25+radius+item.n.radius*.6)**2) blocked = true
  })
  if (prey && attach(s,c,tip,prey)) return [tip]
  if (target && random(s)<g.fusion*.78) {
    b.x = target.n.x
    b.y = target.n.y
    b.join = target.i
    blocked = false
  }
  habitat.near(b.x,b.y,30, ({c:other,n:d},dist) => {
    if (d===n || d.p<0) return
    if (b.join!=null && other!==c && dist<20) blocked = true
    const start = other.nodes[d.p]
    if (start!==n && crosses(n,b,start,d)) blocked = true
  })
  if (blocked) {
    tip.a += (random(s)<.5 ? -1 : 1)*(.45+random(s)*.82)
    tip.rest = 2 + Math.floor(random(s)*5)
    return random(s)<.38 ? [] : [tip]
  }
  const price = cfg.extensionCost * (length/9) * (.63+radius**1.7*.62)
  if (!nursery && c.energy < price+1) { tip.rest=3; return [tip] }
  if (!nursery) {
    c.energy -= price
    c.spent += price
  }
  const i = nodes.length
  nodes.push({...b, p:tip.i, depth:n.depth+1, radius, site:cell(b.x,b.y,s.field.food), vitality:1})
  c.living++
  habitat.insert(c,i)
  c.height = Math.max(c.height, nodes[0].y-b.y)
  c.minX = Math.min(c.minX,b.x)
  c.maxX = Math.max(c.maxX,b.x)
  // Reinforce the load path, with a diminishing return at large radii.
  for (let j=tip.i; j>=0; j=nodes[j].p) {
    const old = nodes[j]
    if (old.radius>=5.5) continue
    const gain = (.019+.063*g.girth) / old.radius
    const cost = cfg.thickeningCost*gain*old.radius
    if (!nursery && c.energy < cost+1) break
    old.radius += gain
    if (!nursery) { c.energy -= cost; c.spent += cost }
  }
  if (b.join!=null) { c.loops++; return [] }
  const next = {i, a, bend:tip.bend, rank:tip.rank, since:tip.since+1, rest:0}
  let chance = (.062+.33*g.branching) * (1-.55*g.dominance*tip.rank/(tip.rank+1))
  if (s.deep && !nursery) {
    // Dominant leaders suppress side shoots until there is food for a crown.
    const dominance = clamp((g.dominance-.28)/.68)
    const surplus = clamp((s.field.food[n.site]-.76)/.46)
    chance *= (1-dominance*(1-surplus))**3
  }
  if (n.depth<1+g.onset*6 || tip.since<1 || random(s)>chance) return [next]
  const fork = (.44+g.angle*1.05)*(.8+random(s)*.42)*(random(s)<.5 ? -1:1)
  next.a -= fork*g.symmetry*.48
  next.since = 0
  c.forks++
  return [next, {...next, a:next.a+fork, rank:tip.rank+1, bend:-tip.bend*.5}]
}

export function grow(s, habitat, c, nursery = false) {
  const tips = []
  const limit = colonyLimit(s,c)
  const priority = s.deep && !nursery ? clamp((c.g.dominance-.28)/.68) : 0
  for (const tip of c.tips) {
    const n = c.nodes[tip.i]
    if (c.feeding?.i===tip.i || n.vitality<.65 || c.nodes.length>=limit || habitat.count>=cfg.totalSegments) {
      tips.push(tip)
      continue
    }
    if (tip.rest>0) { tip.rest--; tips.push(tip); continue }
    const local = s.field.food[n.site]
    let vigor = (nursery ? 1 : clamp(local*1.9,.08,1.2)) / (1+c.g.dominance*tip.rank*.33)
    if (priority>0) {
      if (tip.rank===0) vigor += priority*.48*clamp(c.energy/12)
      else vigor *= 1-priority*clamp((.85-local)/.45)
    }
    if ((!nursery && c.energy<2) || random(s)>vigor) {
      tip.rest = nursery ? 0 : Math.floor(random(s)*4)
      tips.push(tip)
      continue
    }
    tips.push(...extend(s,habitat,c,tip,nursery))
  }
  c.tips = tips
}

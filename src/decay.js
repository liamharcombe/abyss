import { clamp, settings as cfg } from './config.js'
import { capacity } from './growth.js'
import { feedingArea, upkeep } from './depth.js'

// Scratch space shared by successive colonies. Parents always precede children.
const strongest = new Float64Array(cfg.segmentsPerColony)
const branches = new Uint16Array(cfg.segmentsPerColony)
const remap = new Int32Array(cfg.segmentsPerColony)

// Age raises the risk of death gradually. There is no fixed lifespan.
export function senescence(c) {
  return Math.max(0,c.age/3600/cfg.senescenceHours-.55)
}

export function shine(c) {
  const reserves = c.energy/capacity(c)
  const health = clamp(.16 + .55*reserves + .24*c.intake/(.1+c.cost) - .45*c.damage,.13,1)
  // A colony burning through its reserves dims earlier than one that just
  // spent energy on growth. Keep a faint glow for the existing afterglow.
  const deficit = clamp(1-c.intake/Math.max(.001,c.cost))
  const depletion = 1-reserves/(.06+.24*deficit)
  const decline = clamp(Math.max(depletion,(c.damage-.4)/.6,senescence(c)/.8))
  const fade = decline*decline*(3-2*decline)
  return (.47 + .53*health)*(1-.72*fade)
}

// Recompute dimensions when the living outline or the skeleton shrinks.
function measure(c) {
  const root = c.nodes[0]
  c.height = c.loops = c.forks = 0
  c.minX = c.maxX = root.x
  branches.fill(0,0,c.nodes.length)
  for (const n of c.nodes) {
    if (n.p<0 || (c.living && !n.vitality)) continue
    if (++branches[n.p]===2) c.forks++
    if (n.join!=null && (!c.living || c.nodes[n.join].vitality)) c.loops++
    c.minX = Math.min(c.minX,n.x)
    c.maxX = Math.max(c.maxX,n.x)
    c.height = Math.max(c.height,root.y-n.y)
  }
}

export function dieback(c,food,deep=false,transfers) {
  const nodes = c.nodes
  const reserves = clamp(c.energy/capacity(c))
  const strain = clamp((.24-reserves)/.24) * clamp(1-c.intake/Math.max(.001,c.cost))
  const damage = clamp((c.damage-.5)*2)
  const loss = cfg.step/(60*cfg.diebackMinutes)
  const gain = cfg.step/(60*cfg.recoveryMinutes)
  strongest.fill(0,0,nodes.length)
  const exposed = []
  for (let i=nodes.length-1;i>=0;i--) {
    const n = nodes[i]
    if (n.mineral!=null) continue
    // A well-fed daughter can sustain its parent. The colony also shares
    // reserves, so a short dip in local food is reversible.
    const supply = food[n.site]*cfg.uptake*cfg.energyYield*feedingArea(c.g,n.radius,deep)
      + (transfers?.get(n) ?? 0)
    const need = cfg.maintenance*upkeep(c.g,deep ? n.radius : Math.min(2,n.radius),deep)
    const shortage = Math.max(1-supply/need-.3*reserves, strain, damage)
    const rate = shortage>0 ? -loss*shortage : gain
    const floor = Math.max(i===0 ? .12 : 0, strongest[i])
    n.vitality = clamp(n.vitality+rate,floor,1)
    if (!n.vitality) {
      n.mineral = 1
      c.living--
      exposed.push(n.p)
    } else if (n.p>=0) {
      strongest[n.p] = Math.max(strongest[n.p], Math.min(1,n.vitality+.085))
    }
  }
  if (!exposed.length) return
  c.tips = c.tips.filter(t=>nodes[t.i].vitality>0)
  measure(c)
  c.energy = Math.min(c.energy,capacity(c))
  // Give newly exposed living ends a dormant bud, including a bare root.
  const budding = new Set(c.tips.map(t=>t.i))
  for (const i of exposed) {
    const n = nodes[i]
    if (!n.vitality || branches[i] || budding.has(i) || n.join!=null) continue
    const p = nodes[n.p]
    const a = p ? Math.atan2(n.x-p.x,p.y-n.y) : 0
    c.tips.push({i,a,bend:0,rank:0,rest:3,since:0})
    budding.add(i)
  }
}

export function die(c,cause) {
  delete c.feeding
  c.deathLight = shine(c)
  c.fade = 0
  c.cause = cause
  c.originalSize = c.nodes.length
  c.tips = []
  c.living = 0
  let mass = 0
  for (const n of c.nodes) {
    n.mineral ??= 1
    mass += n.mineral
  }
  c.integrity = mass/c.originalSize
  measure(c)
}

// Copy only the outline. Traces never enter the habitat or nutrient budget.
function trace(s,c,n) {
  if (n.p<0 || cfg.ghostHours<=0) return
  const parent=c.nodes[n.p]
  s.ghosts.push({
    x:parent.x, y:parent.y, endX:n.x, endY:n.y,
    thickness:(parent.radius+n.radius)*.72, born:s.age
  })
}

// Remove all vanished edges in a single pass. Update every reference, including
// the physical point used by a colony rooted on this skeleton.
function compact(s,c,occupants,habitat) {
  habitat.remove(c)
  const kept = []
  for (const [i,n] of c.nodes.entries()) {
    remap[i] = n.mineral===0 ? -1 : kept.length
    if (n.mineral===0) {
      trace(s,c,n)
      continue
    }
    if (n.p>=0) n.p = remap[n.p]
    if (n.join!=null) {
      if (remap[n.join]<0) delete n.join
      else n.join = remap[n.join]
    }
    kept.push(n)
  }
  c.nodes = kept
  for (const t of c.tips) t.i = remap[t.i]
  if (c.feeding) c.feeding.i = remap[c.feeding.i]
  for (const other of s.live) {
    if (other.feeding?.host===c.id) other.feeding.j=remap[other.feeding.j]
  }
  for (const child of occupants) child.anchorIndex = remap[child.anchorIndex]
  if (kept.length) measure(c)
  kept.forEach((n,i)=>habitat.insert(c,i))
}

function weather(s,c,occupants,habitat) {
  if (c.living===c.nodes.length) return
  const food = s.field.food
  const nodes = c.nodes
  strongest.fill(0,0,nodes.length)
  // Only older saves can have a colony supported by another skeleton.
  for (const child of occupants) strongest[child.anchorIndex] = .28
  const loss = cfg.step/(3600*cfg.erosionHours)
  let mass = 0, pruned = false
  for (let i=nodes.length-1;i>=0;i--) {
    const n = nodes[i]
    if (n.mineral==null) continue
    const durability = clamp(.035 + (n.radius/5.5)**2)
    const before = n.mineral
    // A parent thins behind its children and can vanish only after them.
    const retained = Math.min(before,strongest[i])
    n.mineral = Math.max(retained,before-loss/durability)
    if (n.p>=0) strongest[n.p] = Math.max(strongest[n.p],Math.min(.28,before))
    // Return only material actually lost. The next transport step carries
    // this local release to neighbouring cells before the next feeding round.
    const recycled = (before-n.mineral)*n.radius**2*cfg.nutrientReturn
    food[n.site] = Math.min(3,food[n.site]+recycled)
    mass += n.mineral
    if (n.mineral===0) pruned = true
  }
  if (!c.living) {
    c.fade = Math.min(1,c.fade+cfg.step/(60*cfg.afterglowMinutes))
    c.integrity = mass/c.originalSize
  }
  if (pruned) compact(s,c,occupants,habitat)
}

export function erode(s,habitat) {
  // Weather dependents first so the last one releases its path immediately.
  for (const c of s.live) weather(s,c,[],habitat)
  for (const c of s.reef) {
    if (c.anchor) weather(s,c,[],habitat)
  }
  const occupants = new Map()
  for (const c of [...s.live,...s.reef]) {
    if (!c.anchor || !c.nodes.length) continue
    if (!occupants.has(c.anchor)) occupants.set(c.anchor,[])
    occupants.get(c.anchor).push(c)
  }
  for (const c of s.reef) {
    if (!c.anchor) weather(s,c,occupants.get(c.id) ?? [],habitat)
  }
  const before = s.reef.length
  s.reef = s.reef.filter(c=>c.nodes.length)
  // At the node ceiling growth waits for gaps. Only the separate skeleton
  // count limit can force retirement of a whole unoccupied foundation.
  while (s.reef.length>cfg.skeletons) {
    const i = s.reef.findIndex(c=>!occupants.has(c.id))
    if (i<0) break
    const [removed] = s.reef.splice(i,1)
    for (const n of removed.nodes) trace(s,removed,n)
    habitat.remove(removed)
    s.stats.limited++
  }
  s.stats.eroded += before-s.reef.length

  // Traces are chronological, so only an expired prefix needs checking.
  const cutoff = s.age-cfg.ghostHours*3600
  let expired = Math.max(0,s.ghosts.length-cfg.ghostSegments)
  while (expired<s.ghosts.length && s.ghosts[expired].born<=cutoff) expired++
  if (expired) s.ghosts.splice(0,expired)
}

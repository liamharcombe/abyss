import { clamp, random, settings as cfg } from './config.js'
import { feedingArea } from './depth.js'

// The feeding filament holds a growing bud in place temporarily. It never
// becomes a structural parent, so either colony can outlive the other.
export function attach(s,c,tip,prey) {
  if (random(s)>=.55*c.g.predation**3) return false
  let count=0
  for (const other of s.live) {
    const f=other.feeding
    if (f?.host!==prey.c.id) continue
    if (f.j===prey.i || ++count>=cfg.hostLimit) return false
  }
  c.feeding={i:tip.i,host:prey.c.id,j:prey.i,born:s.age,rate:0}
  return true
}

// Transfer only newly absorbed energy. All amounts use the unmodified
// intake for this step, so a chain of contacts cannot recycle energy.
export function transfer(s,local) {
  local.clear()
  let colonies
  for (const c of s.live) {
    c.gained=c.lost=0
  }
  for (const c of s.live) {
    const f=c.feeding
    if (!f) continue
    colonies ??= new Map(s.live.map(other=>[other.id,other]))
    const host=colonies.get(f.host), n=host.nodes[f.j]
    const age=s.age-f.born
    const ramp=clamp(Math.min(age,cfg.contactMinutes*60-age)/180)
    const supply=s.field.food[n.site]*cfg.uptake*cfg.energyYield*feedingArea(host.g,n.radius,s.deep)
    f.rate=Math.min(host.intake*.06,supply*cfg.drainFraction*c.g.predation)*ramp
    host.lost+=f.rate
    c.gained=f.rate*cfg.transferEfficiency
    c.cost+=cfg.contactUpkeep
    local.set(n,(local.get(n) ?? 0)-f.rate)
    const bud=c.nodes[f.i]
    local.set(bud,(local.get(bud) ?? 0)+c.gained)
  }
}

export function detach(s) {
  let colonies
  for (const c of s.live) {
    const f=c.feeding
    if (!f) continue
    colonies ??= new Map(s.live.map(other=>[other.id,other]))
    const target=colonies.get(f.host)?.nodes[f.j]
    if (target?.vitality>0 && c.nodes[f.i].vitality>0 && s.age-f.born<cfg.contactMinutes*60) continue
    for (const tip of c.tips) if (tip.i===f.i) tip.rest=4
    delete c.feeding
  }
}

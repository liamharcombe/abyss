import assert from 'node:assert/strict'
import { World, metrics } from '../src/model.js'
import { capacity, grow, Habitat, seedling } from '../src/growth.js'
import { die, dieback, erode, shine } from '../src/decay.js'
import { cell, fieldTop, newField, transport } from '../src/field.js'
import { season, layers, vents, plumeAt, feedingArea } from '../src/depth.js'
import { ecosystem, individual } from '../src/inspect.js'
import { validate } from '../src/storage.js'
import { W, H, REEF_HEIGHT, seabed, settings as cfg } from '../src/config.js'
import { viewport } from '../src/render.js'
import { Motion, feedingFrame } from '../src/motion.js'

// A tip at the surface must stay there through both directions of a resize.
const narrow={clientWidth:420,clientHeight:880}
const wide={clientWidth:1500,clientHeight:720}
const roof=H-REEF_HEIGHT
const reef=new World(123,true).s
assert.equal(reef.ceiling,roof)
assert.equal(fieldTop(reef.field.food),roof)
const tip=reef.live[0].nodes.at(-1)
tip.y=roof
tip.site=cell(tip.x,tip.y,reef.field.food)
const saved=JSON.stringify(reef)
for(const canvas of [narrow,wide,{clientWidth:360,clientHeight:880},narrow]) {
  const view=viewport(canvas,reef)
  assert.equal(view.top,tip.y)
  assert(view.left<=0 && view.left+view.width>=W && view.top+view.height>=840)
}
assert.equal(JSON.stringify(reef),saved)
const restored=new World(validate(JSON.parse(saved)))
assert.equal(restored.s.ceiling,roof)
assert.equal(viewport(wide,restored.s).top,roof)
const large=viewport({clientWidth:4096,clientHeight:2160},reef)
assert(large.pw*large.ph<5410000)
console.log('Fixed reef size, resize, pixel budget and restore passed.')

// Isolate a few buds in still water, including one already at the old roof.
const edge={rng:123,nextId:1,deep:true,ceiling:0,field:newField(),live:[],reef:[]}
edge.field.food.fill(1)
function edgeShoot(x,y,a) {
  const c=seedling(edge,x,y)
  Object.assign(c.g,{persistence:1,curl:.5,avoidance:.5,onset:1})
  c.tips[0].a=a
  const space=new Habitat({live:[c],reef:[]})
  for(let i=0;i<7;i++) grow(edge,space,c,true)
  assert(c.nodes.length>1)
  assert(c.nodes.every(n=>n.x>=4 && n.x<=W-4 && n.y>=edge.ceiling))
  return c.nodes.at(-1)
}
assert(edgeShoot(22,300,-Math.PI/2).y<290)
assert(edgeShoot(W-22,300,Math.PI/2).y<290)
assert(Math.abs(edgeShoot(W/2,0,0).x-W/2)>6)
console.log('Side shoots and resting canopy buds can turn within the habitat.')

// Two tips at the same depth and angle. Only the first descends from a crown.
// Leave out intermediate segments to isolate the steering decision.
const tree=seedling(edge,W/2,400)
Object.assign(tree.g,{upright:1,persistence:1,curl:.5,avoidance:0,onset:1})
for(const [x,y,p] of [[800,30,0],[760,260,1],[1160,260,0]]) {
  tree.nodes.push({x,y,p,depth:tree.nodes[p].depth+1,radius:1,site:cell(x,y),vitality:1})
}
tree.living=tree.nodes.length
tree.tips=[2,3].map(i=>({...tree.tips[0],i,a:2.1}))
const branchState=JSON.parse(JSON.stringify({...edge,live:[tree]}))
const branches=branchState.live[0]
const space=new Habitat(branchState)
for(let i=0;i<4;i++) grow(branchState,space,branches,true)
const [hanging,lower]=branches.tips
assert(branches.nodes[hanging.i].y>260 && hanging.a>Math.PI/2)
assert(lower.a<Math.PI/2)
console.log('Crown descendants keep their new heading while lower siblings turn upward.')

// Check the plume geometry independently of the expensive population loop.
const [vent]=vents(reef.seed,0,.16,0)
const base=plumeAt(vent,vent.y)
const high=plumeAt(vent,vent.y-1300)
assert(Math.abs(base.x-vent.x)<1e-8 && high.width>base.width)
assert(plumeAt({...vent,lean:-.16},vent.y-1300).x<high.x)
assert.notEqual(vents(reef.seed,12*3600,.16,0)[0].x,vent.x)
assert(layers(780-cfg.upperLayer-500,0).food>layers(0,0).food)
console.log('Wandering sources, current shear and upper enrichment passed.')

// Sample the forcing directly, without simulating weeks of growth.
if (cfg.seasons) {
  const day=86400
  const old=JSON.parse(saved)
  delete old.seasonStart
  old.age=3*day
  validate(old)
  assert.equal(old.seasonStart,old.age)
  assert.deepEqual(season(old),{supply:1,drift:.16})
  const after=days=>season(old,old.seasonStart+days*day)
  const food=after(1.5*cfg.nutrientDays)
  const flow=after(1.5*cfg.currentDays)
  assert((food.supply-1)*(after(2.5*cfg.nutrientDays).supply-1)<0)
  assert(flow.drift*after(2.5*cfg.currentDays).drift<0)
  old.age+=1.5*cfg.nutrientDays*day
  const resumed=validate(JSON.parse(JSON.stringify(old)))
  assert.deepEqual(season(resumed),food)
  assert.deepEqual(season({...resumed,deep:false}),{supply:1,drift:.16})
  const panel=ecosystem(resumed,0)
  assert(panel.includes('Ocean seasons') && !/NaN|Infinity/.test(panel))
  const grid=newField(), empty=new Float64Array(grid.food.length)
  const water={...resumed,field:grid}
  transport(water,empty,empty.slice(),true)
  const base=newField()
  transport({...water,field:base,seasonStart:water.age},empty,empty.slice(),true)
  assert((grid.food[0]-base.food[0])*(food.supply-1)>0)
  assert.notDeepEqual(grid.u,base.u)
  assert.equal(water.rng,old.rng)
  console.log('Seasonal supply, current reversal, legacy saves and observatory passed.')
}

const world = new World(), {s}=world
const before=metrics(s)
console.log('Founders',before,'heights',s.live.map(c=>Math.round(c.height)))
assert(before.population>0 && before.mass>before.population)
world.step()
assert(metrics(s).mass>before.mass)
const copy=new World(validate(JSON.parse(JSON.stringify(s))))
world.step()
copy.step()
assert.deepEqual(copy.s,s)
assert.throws(()=>validate({...s,version:-1}))

// Place a growing bud beside a living neighbour. A separate dead twig
// erodes on the first step, changing the victim's node index.
{
  const state={...JSON.parse(saved),live:[],reef:[],rng:0}
  const hunter=seedling(state,600,410), host=seedling(state,609,550)
  const twig=(c,x,y,p)=>c.nodes.push({x,y,p,depth:c.nodes[p].depth+1,
    radius:1,site:cell(x,y,state.field.food),vitality:1})
  twig(hunter,600,400,0)
  twig(host,619,550,0)
  Object.assign(host.nodes[1],{vitality:0,mineral:.00001})
  for(let i=1;i<=15;i++) twig(host,609,550-i*10,i===1 ? 0 : i)
  const victim=host.nodes.at(-1)
  Object.assign(hunter.g,{predation:1,avoidance:0,persistence:1,curl:.5,reach:.6,upright:0})
  host.g.predation=0
  assert(feedingArea(hunter.g,1,true)<feedingArea(host.g,1,true))
  hunter.living=2
  host.living=16
  hunter.buds=host.buds=10
  Object.assign(hunter.tips[0],{i:1,a:Math.PI/2})
  host.tips[0].i=16
  state.live=[hunter,host]
  state.field.food.fill(1)
  state.field.u.fill(0)
  state.field.v.fill(0)
  state.rng=0
  const pair=new World(state)
  const motion=new Motion(state)
  const previous=motion.colonies.get(hunter)
  assert.equal(feedingFrame(hunter,previous,1),null)
  grow(state,pair.habitat,hunter)
  assert.equal(hunter.feeding.host,host.id)
  assert.equal(feedingFrame(hunter,previous,1),null)
  state.field.food.fill(.3)
  state.age+=180
  pair.step()
  assert.equal(host.nodes[hunter.feeding.j],victim)
  assert(host.lost>0 && hunter.gained===host.lost*cfg.transferEfficiency)
  const active=feedingFrame(hunter,previous,1)
  assert(active.i===hunter.feeding.i && active.strength>0)
  assert.equal(feedingFrame(host,motion.colonies.get(host),1),null)
  assert(victim.vitality<1)
  assert(individual(state,host.id).includes('Drained by'))
  const snapshot=JSON.stringify(state)
  const resumed=new World(validate(JSON.parse(snapshot)))
  pair.step()
  resumed.step()
  assert.deepEqual(resumed.s,state)
  const damaged=victim.vitality
  state.age=hunter.feeding.born+cfg.contactMinutes*60-cfg.step
  state.field.food.fill(1)
  motion.advance(pair)
  assert(!hunter.feeding && host.lost===0 && victim.vitality>damaged)
  const fading=feedingFrame(hunter,previous,.5)
  assert(fading.i===active.i && fading.strength>0 && fading.strength<previous.rate/.045)
  assert.equal(feedingFrame(hunter,previous,1),null)
  resumed.s.live[1].energy=-1000
  resumed.step()
  assert(!resumed.s.live[0].feeding)
  const old=JSON.parse(snapshot)
  old.version=4
  for(const c of old.live) delete c.g.predation
  const rng=old.rng
  validate(old)
  assert(old.live.every(c=>Number.isFinite(c.g.predation) && !c.feeding))
  assert.equal(old.rng,rng)
  console.log('Branch predation, transfer, erosion, recovery and save migration passed.')
}

// Test the reproductive path without running to maturity.
const parent=s.live.find(c=>c.nodes.length>25)
parent.age=cfg.maturityHours*3600
parent.energy=capacity(parent)
for(let i=0;i<100 && !s.spores.length;i++) world.release(parent)
assert.equal(s.spores.length,1)
const spore=s.spores.pop()
assert.notEqual(spore.g,parent.g)
spore.age=40
spore.x=4
spore.vx=0
spore.y=seabed(4)
world.settle(spore)
assert.equal(s.stats.births,1)
assert.equal(s.live.at(-1).parent,parent.id)
assert.equal(s.live.at(-1).nodes[0].y,seabed(spore.x))
assert.equal(s.live.at(-1).anchor,0)
parent.energy=-1000
world.step()
assert(s.reef.includes(parent))
assert.doesNotThrow(()=>validate(s))
console.log('Growth, snapshot continuity, reproduction and mortality passed.')

// Small fork beside a grid boundary. Only the left tip loses its food.
const fork=seedling(s,40,300)
for(const x of [34,46]) {
  fork.nodes.push({x,y:294,p:0,site:cell(x,294,s.field.food),radius:1,depth:1,vitality:1})
}
fork.living=3
fork.intake=fork.cost=1
// Dimming follows current conditions. A recovery restores the original glow.
const healthy=shine(fork)
const hungry={...fork,intake:0,energy:.15*capacity(fork)}
const faint=shine({...hungry,energy:0})
assert(healthy>shine(hungry) && shine(hungry)>faint && faint>0)
assert(shine({...fork,damage:.95})<healthy*.5)
assert(shine({...fork,age:cfg.senescenceHours*3600})<healthy)
assert.equal(shine({...hungry,energy:fork.energy,intake:fork.intake}),healthy)
fork.tips=[{...fork.tips[0],i:2}]
const left=fork.nodes[1], right=fork.nodes[2]
const food=s.field.food.fill(1)
food[left.site]=0
dieback(fork,food)
assert(left.vitality<1 && right.vitality===1)
food[left.site]=1
dieback(fork,food)
assert.equal(left.vitality,1)
food[left.site]=0
left.vitality=.001
dieback(fork,food)
assert.equal(fork.living,2)
assert.equal(left.mineral,1)
const lastGlow=shine(fork)
die(fork,'aged')
assert.equal(fork.deathLight,lastGlow)
s.live=[]
s.reef=[fork]
s.field.u.fill(0)
s.field.v.fill(0)
const above=new World(s)
const passing={...spore,x:right.x,y:right.y-6,vx:0}
assert.equal(above.settle(passing),true)
assert.equal(s.live.length,0)

// Preserve an existing attachment from an older snapshot until it erodes.
const child=seedling(s,right.x,right.y)
child.anchor=fork.id
child.anchorIndex=2
s.live=[child]
const legacy=JSON.parse(JSON.stringify(s))
legacy.version=1
delete legacy.ghosts
delete legacy.live[0].anchorIndex
assert.equal(validate(legacy).live[0].anchorIndex,2)
assert.deepEqual(legacy.ghosts,[])
const habitat=new Habitat(s)
left.mineral=.00001
right.mineral=fork.nodes[0].mineral=.28
let occupied=false
habitat.near(left.x,left.y,2,({n})=>{ occupied=n===left })
assert(occupied)
const beforeRelease=food[left.site]
erode(s,habitat)
assert.equal(habitat.count,3)
assert.equal(child.anchorIndex,1)
assert.equal(fork.nodes[child.anchorIndex],right)
assert(fork.nodes.every(n=>n.mineral===.28))
assert.equal(food[left.site]-beforeRelease,.00001*cfg.nutrientReturn)
habitat.near(left.x,left.y,2,()=>assert.fail('Eroded branch still blocks growth'))
assert(s.ghosts.some(edge=>edge.endX===left.x && edge.endY===left.y))
assert.doesNotThrow(()=>validate(JSON.parse(JSON.stringify(s))))
die(child,'aged')
s.live=[]
s.reef.push(child)
for(const c of s.reef) for(const n of c.nodes) n.mineral=.00001
erode(s,habitat)
assert.equal(fork.nodes.length,1)
erode(s,habitat)
assert.equal(s.reef.length,0)
assert.equal(habitat.count,0)
assert.deepEqual(validate(JSON.parse(JSON.stringify(s))).ghosts,s.ghosts)
const recycled=food.slice()
s.age+=cfg.ghostHours*3600
erode(s,habitat)
assert.equal(s.ghosts.length,0)
assert.deepEqual(food,recycled)
console.log('Seabed settlement, nutrient return, legacy support, erosion and trace expiry passed.')

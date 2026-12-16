import { W,H,NX,NY,random,settings as cfg } from './config.js'
import { version,statsKeys } from './model.js'
import { traits } from './growth.js'
import { cell, fieldTop, maxRows } from './field.js'

let database
function connect() {
  return database ??= new Promise((resolve,reject)=>{
    const request=indexedDB.open('the-abyss',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('worlds')
    request.onerror=()=>reject(request.error)
    request.onsuccess=()=>resolve(request.result)
  })
}

// Each mode owns its saves. Earlier builds' keys are read-only starting points.
function slot(deep,manual) {
  return (deep ? 'deep-' : 'classic-')+(manual ? 'checkpoint' : 'auto')
}

export async function save(s,manual=false) {
  const db=await connect()
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('worlds','readwrite')
    tx.oncomplete=resolve
    tx.onabort=()=>reject(tx.error)
    tx.objectStore('worlds').put(s,slot(s.deep,manual))
  })
}
async function read(key) {
  const db=await connect()
  return new Promise((resolve,reject)=>{
    const request=db.transaction('worlds').objectStore('worlds').get(key)
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
  })
}

export async function load(deep,manual=false) {
  const saved=await read(slot(deep,manual)) ?? await read(manual ? 'checkpoint' : 'auto')
  if(!saved) return
  const snapshot=validate(saved,deep)
  check(snapshot.deep===deep)
  return snapshot
}

function check(ok) {
  if(!ok) throw Error('Invalid snapshot data')
}
const inRange=(v,max=Number.MAX_SAFE_INTEGER,min=0)=>Number.isFinite(v)&&v>=min&&v<=max
const numeric=(o,keys)=>keys.every(k=>inRange(o[k],1e16,-1e16))
const list=(a,max)=>Array.isArray(a)&&a.length<=max
const isGenome=g=>Object.keys(traits).every(k=>inRange(g[k],1))

// Legacy roots were placed at the precise coordinates of a skeleton node.
// Recover that link before the first round of branch-level erosion.
function upgrade(s) {
  const hosts=new Map(s.reef.map(c=>[c.id,c]))
  for(const c of [...s.live,...s.reef]) {
    const dead=c.integrity!=null
    c.living=dead ? 0 : c.nodes.length
    c.anchorIndex=-1
    if(c.anchor) {
      const root=c.nodes[0]
      c.anchorIndex=hosts.get(c.anchor).nodes.findIndex(n=>n.x===root.x && n.y===root.y)
    }
    if(dead) {
      c.fade=1
      c.deathLight=0
      c.originalSize=c.nodes.length
    }
    for(const n of c.nodes) {
      n.vitality=dead ? 0 : 1
      if(dead) n.mineral=c.integrity
    }
  }
}

export function validate(s,legacyMode=false) {
  if(![1,2,3,4,version].includes(s.version)) throw Error('Incompatible snapshot version')
  check(numeric(s,['seed','rng','age','barren','nextId']) && numeric(s.stats,statsKeys))
  check(list(s.live,cfg.population)&&list(s.reef,cfg.skeletons)
    && list(s.spores,cfg.spores)&&list(s.history,cfg.history)&&s.history.length)
  if(s.version===1) upgrade(s)
  if(s.version<3) s.ceiling=0
  if(s.version<4) s.deep=legacyMode
  if(s.version<5) {
    // Give existing relatives the same trait without advancing the saved RNG.
    for(const c of [...s.live,...s.reef,...s.spores]) {
      c.g.predation=random({rng:s.seed ^ Math.imul(c.lineage,0x9e3779b9)})
    }
    for(const c of [...s.live,...s.reef]) {
      c.gained=c.lost=0
      delete c.feeding
    }
    s.version=version
  }
  check(typeof s.deep==='boolean')
  // Begin at the existing conditions on first opening a pre-season reef.
  s.seasonStart ??= s.age
  check(inRange(s.seasonStart,s.age))
  const limit=s.deep ? cfg.segmentsPerColony : cfg.baseSegments
  const size=s.field.food.length
  check(size%NX===0 && inRange(size,NX*maxRows,NX*NY))
  const top=fieldTop(s.field.food)
  check(inRange(s.ceiling,H,top))
  // Older views could leave part of a reef above the saved boundary.
  // Include that existing material once, without adding any headroom.
  let ceiling=s.ceiling
  const position=n=>inRange(n.x,W)&&inRange(n.y,H,top)
  // Earlier snapshots predate visual traces.
  s.ghosts ??= []
  check(list(s.ghosts,cfg.ghostSegments))
  let lastBorn=0
  for(const edge of s.ghosts) {
    check(position(edge)&&inRange(edge.endX,W)&&inRange(edge.endY,H,top)
      &&inRange(edge.thickness,12,.01)&&inRange(edge.born,s.age,lastBorn))
    ceiling=Math.min(ceiling,edge.y,edge.endY)
    lastBorn=edge.born
  }
  for (const k of ['food','u','v']) {
    const f=s.field[k]
    check(Array.isArray(f)&&f.length===size&&f.every(x=>inRange(x,3,k==='food'?0:-1)))
  }
  for(const p of s.spores) {
    check(position(p)&&isGenome(p.g)&&numeric(p,['vx','age','lift','generation','parent','lineage']))
    ceiling=Math.min(ceiling,p.y)
  }
  for(const row of s.history) check(numeric(row,['age','population','mass','genetic','form','lines','generation','nutrition','births','deaths']))
  let total=0
  const ids=new Set()
  const foundations=new Map(s.reef.filter(c=>!c.anchor).map(c=>[c.id,c]))
  for(const c of [...s.live,...s.reef]) {
    check(isGenome(c.g)&&numeric(c,['id','age','energy','damage','intake','cost','stress','spent','buds',
      'cooldown','height','minX','maxX','forks','loops','parent','generation','anchor','lineage','offspring','gained','lost']))
    check(c.id>0&&c.id<s.nextId&&!ids.has(c.id)&&(!c.anchor||foundations.has(c.anchor)))
    ids.add(c.id)
    const dead=s.reef.includes(c)
    if(dead) check(!c.feeding&&inRange(c.integrity,1)&&['starved','aged','broken'].includes(c.cause)
      &&inRange(c.fade,1)&&inRange(c.deathLight,1)&&inRange(c.originalSize,limit,c.nodes.length))
    else check(c.integrity===undefined)
    check(list(c.nodes,limit)&&c.nodes.length&&list(c.tips,c.nodes.length))
    if(c.anchor) {
      const host=foundations.get(c.anchor).nodes[c.anchorIndex]
      check(Number.isInteger(c.anchorIndex)&&host && host.x===c.nodes[0].x && host.y===c.nodes[0].y)
    } else check(c.anchorIndex===-1)
    total+=c.nodes.length
    check(total<=cfg.totalSegments)
    let living=0
    c.nodes.forEach((n,i)=>{
      check(position(n)&&Number.isInteger(n.p)&&(i===0?n.p===-1:inRange(n.p,i-1))&&
        inRange(n.radius,8,.01)&&n.site===cell(n.x,n.y,s.field.food)&&inRange(n.depth,c.nodes.length))
      check(inRange(n.vitality,1))
      ceiling=Math.min(ceiling,n.y)
      if(n.join!=null) check(Number.isInteger(n.join)&&inRange(n.join,i-1))
      if(n.mineral==null) {
        check(!dead && n.vitality>0 && (!i || c.nodes[n.p].mineral==null))
        living++
      } else check(inRange(n.mineral,1)&&n.mineral>0&&(dead||n.vitality===0))
    })
    check(c.living===living && (dead ? !c.tips.length : living>0))
    for(const t of c.tips) check(numeric(t,['i','a','bend','rank','since','rest'])&&
      Number.isInteger(t.i)&&inRange(t.i,c.nodes.length-1)&&t.rank>=0&&c.nodes[t.i].mineral==null)
  }
  const live=new Map(s.live.map(c=>[c.id,c]))
  const sites=new Map()
  for(const c of s.live) {
    const f=c.feeding
    if(f==null) continue
    const host=live.get(f.host)
    check(host && host!==c && Number.isInteger(f.i) && f.i>0 && Number.isInteger(f.j) && f.j>0 &&
      c.tips.some(t=>t.i===f.i) && inRange(f.born,s.age) && inRange(f.rate,1))
    const bud=c.nodes[f.i], target=host.nodes[f.j]
    check(target?.vitality>0 && target.join==null &&
      (target.x-bud.x)**2+(target.y-bud.y)**2<=cfg.contactReach**2)
    if(!sites.has(host)) sites.set(host,new Set())
    const used=sites.get(host)
    check(!used.has(target) && used.size<cfg.hostLimit)
    used.add(target)
  }
  s.ceiling=ceiling
  return s
}

export function download(s) {
  const url=URL.createObjectURL(new Blob([JSON.stringify(s)],{type:'application/json'}))
  const a=document.createElement('a')
  a.href=url
  a.download='abyss-'+(s.deep?'deep-':'classic-')+s.seed+'-'+s.age+'.json'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),10000)
}

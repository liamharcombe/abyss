import { W, H, NX, CELL, clamp, random, seabed, settings as cfg } from './config.js'
import { fieldTop, sample } from './field.js'
import { shine } from './decay.js'
import { ease, feedingFrame, mix, sporeFrame } from './motion.js'
import { layer, mist, mistBrush, terrain, oceanFloor, waterPath } from './scenery.js'
import { feedingArea, layers } from './depth.js'

// Inherited pigment maps continuously through a predominantly cold spectrum.
const colors = [[72,193,255],[83,247,255],[77,238,206],[123,251,227],
  [147,204,255],[147,136,255],[212,163,255],[159,238,255],[248,218,175],[255,170,95]]
export function pigment(g) {
  const k = g.pigment**1.35*(colors.length-1.001), i=Math.floor(k)
  return colors[i].map((v,j)=>Math.round(v+(colors[i+1][j]-v)*(k-i)))
}
const dot = (ctx,x,y,r)=>{
  ctx.beginPath()
  ctx.arc(x,y,r,0,Math.PI*2)
  ctx.fill()
}
function line(ctx,x,y,b,d) {
  ctx.beginPath()
  ctx.moveTo(x,y)
  ctx.lineTo(b,d)
  ctx.stroke()
}

const skeletonColor='#7397ab'
const feedingSegments=5
const fringe=10 // display-only fade into the open ocean, in grid cells

function fadeEdges(pixels,rows) {
  const stride=NX+2*fringe
  for(let row=0;row<rows;row++) {
    const start=row*stride+fringe, end=start+NX-1
    for(let d=1;d<=fringe;d++) {
      const alpha=1-ease(d/fringe)
      for(let channel=0;channel<4;channel++) {
        const factor=channel===3 ? alpha : 1
        pixels[(start-d)*4+channel]=pixels[start*4+channel]*factor
        pixels[(end+d)*4+channel]=pixels[end*4+channel]*factor
      }
    }
  }
}

function traceWidth(thickness,scale) {
  return Math.min(thickness*.76,Math.max(.5/scale,thickness*.32))
}

function drawTraces(ctx,s,view,t) {
  if(!s.ghosts.length || cfg.ghostHours<=0) return
  const now=s.age-cfg.step*(1-t)
  ctx.strokeStyle=skeletonColor
  for(const edge of s.ghosts) {
    if(edge.y<view.top && edge.endY<view.top) continue
    const elapsed=now-edge.born
    ctx.globalAlpha=cfg.ghostOpacity*(1-ease(elapsed/(cfg.ghostHours*3600)))
    ctx.lineWidth=traceWidth(edge.thickness,view.scale)
    line(ctx,edge.x,edge.y,edge.endX,edge.endY)
  }
  ctx.globalAlpha=1
}

function material(c) {
  const rgb=pigment(c.g)
  const glow=layer(64,64)
  mist(glow,32,32,32,32,'rgba('+rgb+',.38)')
  mist(glow,32,32,13,13,'rgba('+rgb+',.51)')
  return {glow:glow.canvas, rgb:'rgb('+rgb+')', pearl:'rgb('+rgb.map(v=>Math.round(v*.34+168))+')',
    capacity:0, tipRadius:2.05+c.g.girth*1.2}
}

// Topology and the two endpoint currents are constant between simulation
// steps. Sampling the grid is linear, so interpolate those samples per frame.
function prepareColony(m,c,motion,s) {
  const size=c.nodes.length
  if(size>m.capacity) {
    m.capacity=Math.max(16,2**Math.ceil(Math.log2(size)))
    m.children=new Uint16Array(m.capacity)
    m.radii=new Float32Array(m.capacity)
    m.points=new Float32Array(m.capacity*2)
    m.flowBefore=new Float32Array(m.capacity)
    m.flowAfter=new Float32Array(m.capacity)
    m.spans=new Float32Array(m.capacity)
  }
  m.children.fill(0,0,size)
  for(let i=1;i<size;i++) {
    const n=c.nodes[i]
    m.children[n.p]++
    m.flowBefore[i]=sample(motion.fields.u,n.x,n.y)
    m.flowAfter[i]=sample(s.field.u,n.x,n.y)
    const pattern=motion.nodes.get(n)?.pattern ?? i
    m.spans[i]=(1.5+c.g.taxis*3)*(1+.26*Math.sin(pattern*32))
  }
  m.age=s.age
}

function vesicle(ctx,m,x,y,angle,tip,detail,pulse,light,core,opacity) {
  if(opacity<=0) return
  const r=(tip ? m.tipRadius : 1.12)*(.91+.26*pulse)
  const size=r*(tip?10:8)
  ctx.globalAlpha=opacity*(tip ? light : light*.58)
  ctx.drawImage(m.glow,x-size*.5,y-size*.5,size,size)
  ctx.globalAlpha=opacity*(tip ? core : light)
  ctx.fillStyle=m.pearl
  dot(ctx,x,y,r*.85)
  ctx.fillStyle=m.rgb
  if(tip && detail) {
    ctx.globalAlpha=opacity*.48*light*detail
    ctx.lineWidth=.7
    ctx.beginPath()
    ctx.ellipse(x,y,r*1.55,r*2.1,angle,0,Math.PI*2)
    ctx.stroke()
  }
}

const frameWidth=W+128, bedBottom=840, bedFraction=.88

export function viewport(canvas,{ceiling}) {
  const w=Math.max(1,canvas.clientWidth), h=Math.max(1,canvas.clientHeight)
  const dpr=Math.min(globalThis.devicePixelRatio || 1,3,Math.sqrt(5400000/(w*h)))
  const pw=Math.max(1,Math.round(w*dpr)), ph=Math.max(1,Math.round(h*dpr))
  // Pin the ceiling to the top edge. Extra space falls beside or below
  // the plateau, so even a tip at the ceiling stays at the same boundary.
  const requiredHeight=Math.max(900,(bedBottom-ceiling)/bedFraction)
  const scale=Math.min(pw/frameWidth,ph/requiredHeight)
  const width=pw/scale, height=ph/scale
  const left=(W-width)/2
  return {pw,ph,scale,width,height,left,top:ceiling}
}

export class Renderer {
  constructor(canvas) {
    this.canvas=canvas
    this.ctx=canvas.getContext('2d',{alpha:false})
    this.cache=new WeakMap()
    this.time=0
    this.pulses=new WeakMap()
    this.drained=new Map()
    const amber=layer(64,64)
    mist(amber,32,32,32,32,'#ff69245c')
    mist(amber,32,32,14,14,'#ffb448b0')
    this.amber=amber.canvas
  }

  resize(s,view) {
    const {pw,ph,scale,left,top,width,height}=view
    const previous=this.view
    this.view=view
    this.canvas.width=pw
    this.canvas.height=ph
    const size=s.field.food.length
    if(this.food?.length!==size) {
      this.map=layer(NX+fringe*2,size/NX)
      this.pixels=this.map.createImageData(this.map.canvas.width,size/NX)
      this.u=new Float32Array(size)
      this.v=new Float32Array(size)
      this.food=new Float32Array(size)
    }
    this.food.set(s.field.food)
    this.v.set(s.field.v)
    this.back=layer(pw,ph)
    this.back.setTransform(scale,0,0,scale,-left*scale,-top*scale)
    this.inkAge=-1
    this.inkTop=-1
    this.waterClip=waterPath(view)
    terrain(this.back,this.view,s.seed,s.deep)
    const reefPixels=this.canvas.clientWidth*W/width
    this.moteScale=clamp((s.deep ? 940 : 620)/Math.max(1,reefPixels),1,3)
    if(this.scene===s) {
      for(const p of this.dust) {
        if(p.clustered) continue
        p.x=left+(p.x-previous.left)*width/previous.width
        p.y=top+(p.y-previous.top)*height/previous.height
      }
      return
    }
    this.scene=s
    this.rng=s.seed
    if(s.deep) this.brushes ??= Array.from({length:4},(_,i)=>mistBrush(173+i*29))
    this.clouds=Array.from({length:s.deep ? 32 : 0},()=>{
      const p=this.cloud()
      p.age=random(this)*p.lifetime
      return p
    })
    this.dust=Array.from({length:cfg.particles},()=>{
      const p=this.mote()
      p.age=2+random(this)*(p.lifetime-4)
      return p
    })
  }

  // Only the inhabited part of the water needs the three branch/glow
  // passes. Keep the origin on whole pixels and grow in coarse bands so
  // the buffers don't churn or shimmer as new branches reach upwards.
  fitInk(s,motion) {
    const {pw,ph,scale,left,top}=this.view
    let highest=H
    for(const c of [...s.live,...s.reef,...motion.retired]) {
      for(const n of c.nodes) highest=Math.min(highest,n.y)
    }
    for(const e of s.ghosts) highest=Math.min(highest,e.y,e.endY)
    for(const f of motion.flights) highest=Math.min(highest,f.y,f.spore.y)
    const sway=(H-highest)*.0023
    const pad=50
    const above=(highest-sway-30-top)*scale-pad
    const offset=Math.max(0,Math.floor(above/100)*100)
    this.inkAge=s.age
    // Keep one spare band when a spore drifts back and forth over a boundary.
    if(this.inkTop>=0 && offset>=this.inkTop && offset<this.inkTop+200) return
    this.inkTop=offset
    this.inset=Math.max(0,Math.floor((pw-frameWidth*scale)/2)-pad)
    const iw=pw-2*this.inset, ih=Math.min(ph,Math.ceil((H-top)*scale)+pad)-offset
    this.ink=layer(iw,ih)
    this.ink.setTransform(scale,0,0,scale,-left*scale-this.inset,-top*scale-offset)
    this.ink.lineCap='round'
    this.ink.lineJoin='round'
    this.halo=layer(iw/5,ih/5)
    this.soft=layer(iw/5,ih/5)
    this.soft.filter='blur(3px)'
  }

  // Pick rising, food-rich patches from the water itself. Each small cloud
  // disperses independently while the underlying upwelling drifts slowly.
  cloud() {
    const top=Math.max(this.view.top,780-cfg.upperLayer*1.5)
    let x,y,best=-1
    for(let i=0;i<10;i++) {
      const a=random(this)*W, b=top+random(this)*(seabed(a)-top)
      const score=sample(this.food,a,b)*Math.max(0,-sample(this.v,a,b))
      if(score>best) { x=a; y=b; best=score }
    }
    return {x,y,age:0,lifetime:36+random(this)*54,size:65+random(this)*65,
      phase:random(this)*6.28,brush:this.brushes[Math.floor(random(this)*this.brushes.length)]}
  }

  driftClouds(ctx,dt,overlay) {
    ctx.save()
    ctx.globalCompositeOperation='lighter'
    for(let i=0;i<this.clouds.length;i++) {
      const p=this.clouds[i]
      p.age+=dt
      if(p.age>=p.lifetime) {
        this.clouds[i]=this.cloud()
        continue
      }
      const u=sample(this.u,p.x,p.y), v=sample(this.v,p.x,p.y)
      p.x+=dt*19*u
      p.y+=dt*19*v
      if(overlay) continue
      const drift=p.age/p.lifetime
      const fade=Math.sin(Math.PI*drift)**2
      const density=clamp(sample(this.food,p.x,p.y))*clamp(.22-3.7*v)
      const edge=clamp(Math.min(p.x,W-p.x)/90)
      const r=p.size*(.65+drift+clamp((780-p.y)/2200)*.6)
      const curl=Math.sin(p.phase+p.age*.12)
      const shear=sample(this.u,p.x,p.y+r*.5)-sample(this.u,p.x,p.y-r*.5)
      ctx.save()
      ctx.globalAlpha=.15*fade*density*edge
      ctx.transform(1,.15*curl,clamp(2*shear,-.7,.7)-.16*curl,1,p.x,p.y)
      ctx.drawImage(p.brush,-r,-r*.86,r*2,r*1.72)
      ctx.restore()
    }
    ctx.restore()
  }

  mote() {
    const {left,top,width,height}=this.view
    let x,y
    const clustered=this.clouds.length>0 && random(this)<.18
    if(clustered) {
      const p=this.clouds[Math.floor(random(this)*this.clouds.length)]
      x=p.x+(random(this)-random(this))*p.size
      y=p.y+(random(this)-random(this))*p.size*.75
    } else {
      for(let attempt=0;attempt<5;attempt++) {
        x=left+random(this)*width
        y=top+random(this)*height
        if(y<oceanFloor(x) && random(this)<sample(this.food,x,y)) break
      }
    }
    return {x,y,clustered,age:0,lifetime:25+random(this)*45,threshold:random(this),
      z:random(this),phase:random(this)*6.28}
  }

  // Illustrate uptake already accounted for by the resource grid.
  capture(p,habitat,dt) {
    let hit, nearest=64
    habitat.near(p.x,p.y,8,(item,d)=>{
      if(item.n.mineral==null && d<nearest) {
        nearest=d
        hit=item
      }
    })
    if(!hit) return
    const {c,n}=hit
    const uptake=this.food[n.site]*feedingArea(c.g,n.radius,this.scene.deep)
    if(random(this)>dt*uptake) return
    p.lifetime=p.age+1.4
    let node=n
    for(let j=0;node && j<9;j++) {
      this.pulses.set(node,this.time+.19*j)
      node=c.nodes[node.p]
    }
  }

  pick(s,x,y) {
    const {left,top,width,height}=this.view
    x=left+x*width/this.canvas.clientWidth
    y=top+y*height/this.canvas.clientHeight
    let id=0, best=(18*width/this.canvas.clientWidth)**2
    for(const c of [...s.live,...s.reef]) {
      const points=this.cache.get(c)?.points
      if(!points) continue
      c.nodes.forEach((n,i)=>{
        const dist=(points[2*i]-x)**2+(points[2*i+1]-y)**2
        if(dist<best) { best=dist; id=c.id }
      })
    }
    return id
  }

  water(s,dt,overlay,habitat,previous,t) {
    const ctx=this.ctx, {left,top,width,height}=this.view
    const {food,u,v}=this
    const rows=food.length/NX
    const pixels=this.pixels
    const origin=fieldTop(food)
    const seconds=Math.max(0,s.age-cfg.step*(1-t))
    let stream=0
    for(let i=0;i<food.length;i++) {
      if(s.deep && i%NX===0) stream=layers(origin+(i/NX+.5)*CELL,seconds/3600).light
      food[i]=mix(previous.food[i],s.field.food[i],t)
      u[i]=mix(previous.u[i],s.field.u[i],t)
      v[i]=mix(previous.v[i],s.field.v[i],t)
      const f=clamp(food[i]/1.25)
      const k=(i+fringe+2*fringe*Math.floor(i/NX))*4
      pixels.data[k]=overlay ? f**4*255 : 10+stream*58
      pixels.data[k+1]=overlay ? 50+f*205 : 125-stream*20
      pixels.data[k+2]=overlay ? 155+Math.sin(f*5)*88 : 154+stream*70
      pixels.data[k+3]=overlay ? 143 : f**2*44+stream*f*22
    }
    if(!overlay) fadeEdges(pixels.data,rows)
    this.map.putImageData(pixels,0,0)
    ctx.save()
    ctx.clip(this.waterClip)
    if(s.deep) this.driftClouds(ctx,dt,overlay)
    if(overlay) ctx.drawImage(this.map.canvas,fringe,0,NX,rows,0,origin,W,H-origin)
    else ctx.drawImage(this.map.canvas,-fringe*CELL,origin,W+fringe*2*CELL,H-origin)
    if(top<origin) ctx.drawImage(this.map.canvas,fringe,0,NX,1,0,top,W,origin-top)
    ctx.restore()
    ctx.fillStyle='#b1f8ff'
    for(let i=0;i<this.dust.length;i++) {
      const p=this.dust[i]
      p.age+=dt
      if(p.age>=p.lifetime) {
        this.dust[i]=this.mote()
        continue
      }
      const offshore=ease(Math.max(-p.x,p.x-W)/(fringe*CELL))
      let drift=sample(u,p.x,p.y), lift=sample(v,p.x,p.y)
      if(offshore) {
        // Surface detail beyond the simulated grid follows a slower swell.
        const phase=p.x*.002+p.y*.004+this.time*.08
        drift=mix(drift,.24*Math.sin(phase),offshore)
        lift=mix(lift,.11*Math.cos(phase),offshore)
      }
      if(p.clustered) {
        // Let a group stretch in the local flow and leave the frame together.
        const speed=16+6*p.z
        p.x+=dt*speed*drift
        p.y+=dt*speed*lift
      } else {
        p.x+=dt*((4+12*p.z)*drift+.48*Math.sin(this.time*.31+p.phase))
        p.y+=dt*((5+10*p.z)*lift+.39+p.z*.27)
        if(p.x>left+width) p.x-=width
        if(p.x<left) p.x+=width
        if(p.y>top+height) p.y=top
        if(p.y<top) p.y+=height
      }
      if(p.y>oceanFloor(p.x)) continue
      const f=mix(sample(food,p.x,p.y),.48+.14*Math.cos(p.x*.003+p.y*.005),offshore)
      const density=clamp((f-p.threshold*.88+.08)*4)
      if(!density) continue
      if(dt && !offshore && p.z>.54 && p.lifetime-p.age>1.4) this.capture(p,habitat,dt)
      const fade=clamp(Math.min(p.age,p.lifetime-p.age)/1.4)
      const brightness=clamp((.31+.75*f)*(.13+p.z**4*.78)*(.83+.17*Math.sin(p.phase+this.time*.48)))*density*fade
      const r=(.45+p.z**5*1.05)*this.moteScale
      ctx.globalAlpha=brightness
      dot(ctx,p.x,p.y,r)
      if(p.z>.9) {
        ctx.globalAlpha=brightness*.11
        dot(ctx,p.x,p.y,r*2.3)
        ctx.globalAlpha=brightness*.032
        dot(ctx,p.x,p.y,r*5.5)
      }
    }
    ctx.globalAlpha=1
  }

  colony(c,motion,t,selected,retired=false) {
    const ctx=this.ink, {g,nodes}=c
    if(!this.cache.has(c)) this.cache.set(c,material(c))
    const m=this.cache.get(c)
    if(m.age!==this.scene.age) prepareColony(m,c,motion,this.scene)
    const {children,points,radii,rgb,pearl,glow}=m
    const root=nodes[0]
    const previous=motion.colonies.get(c)
    const growth=ease(t)
    const fade=mix(previous?.fade ?? 0,c.fade ?? 0,t)
    const visibility=retired ? 1-growth : 1
    const phase=this.time*(.53+g.persistence*.23)+c.id*5.1
    const ripples = Math.sin(root.x*.011+this.time*.53)
    const size=mix(previous?.size ?? nodes.length,nodes.length,t)
    const detail=this.view.scale>.63 ? 1 : clamp((470-size)/40)
    const pixel=1/this.view.scale
    const target=c.deathLight ?? shine(c)
    const luminosity=mix(previous?.light ?? target,target,t)
    const sway=(1-fade)*(1.14-.69*g.girth)
    ctx.strokeStyle=sway ? rgb : skeletonColor
    ctx.fillStyle=rgb
    for(let i=0;i<nodes.length;i++) {
      const n=nodes[i]
      const old=motion.nodes.get(n)
      const radius=radii[i]=mix(old?.radius ?? n.radius,n.radius,growth)
      if(n.p<0) {
        points[0]=n.x
        points[1]=n.y
        continue
      }
      const a=points[n.p*2], b=points[n.p*2+1]
      const extension=old ? 1 : growth
      let x=n.x, y=n.y
      // Once the afterglow ends only mineral thickness and opacity change.
      if(sway) {
        const h=Math.max(0,root.y-n.y)
        const wave=Math.sin(this.time*.66-n.y*.012+root.x*.008)
        const flow=mix(m.flowBefore[i],m.flowAfter[i],t)
        const drift=sway*h*.033*(flow*(1+.46*wave)+.17*ripples)
        const room=Math.min(n.x,W-n.x)+42
        const bob=Math.min(sway*h*.002,(n.y-this.view.top)*.5)
        // Grow from the parent's swaying position so the stem stays attached.
        x=mix(a,n.x+room*Math.tanh(drift/room),extension)
        y=mix(b,n.y+bob*wave,extension)
      }
      points[2*i]=x
      points[2*i+1]=y
      const vitality=mix(old?.vitality ?? n.vitality,n.vitality,t)
      const life=vitality*clamp(1-fade*(1+n.depth*.035))
      const thickness=(radius+radii[n.p])*.72
      if(life<1) {
        const mineral=mix(old?.mineral ?? 1,n.mineral ?? 1,t)
        if(sway) ctx.strokeStyle=skeletonColor
        const strength=Math.sqrt(mineral)
        const traceAlpha=cfg.ghostHours>0 ? cfg.ghostOpacity : 0
        ctx.globalAlpha=visibility*(1-life)*mix(traceAlpha,.38,strength)
        ctx.lineWidth=mix(traceWidth(thickness,this.view.scale),thickness*.76,strength)
        line(ctx,a,b,x,y)
        if(sway) ctx.strokeStyle=rgb
        if(!life) continue
      }
      const emerging=old ? 1 : ease(t*3)
      const emission=life*emerging*visibility*(1-.32*(this.drained.get(n) ?? 0))
      const pattern=old?.pattern ?? i
      const arrival=this.pulses.get(n)
      const feeding=arrival==null ? 0 : luminosity*clamp(1-Math.abs(this.time-arrival-.55)/.55)
      const pulse=(.5+.5*Math.cos(phase-n.depth*.29))**3
      const light=clamp(luminosity*(.68+.32*pulse)+.26*feeding)*emission
      if(feeding && emission) {
        ctx.globalAlpha=feeding*emission*.58
        ctx.drawImage(glow,x-12,y-12,24,24)
      }
      ctx.globalAlpha=light*.84
      // Keep a readable coloured edge and a fine, clear core when zoomed out.
      ctx.lineWidth=Math.max(thickness,.68*pixel)
      line(ctx,a,b,x,y)
      ctx.globalAlpha=light*.68
      ctx.strokeStyle=pearl
      ctx.lineWidth=Math.max(.47,thickness*.22,.36*pixel)
      line(ctx,a,b,x,y)
      ctx.strokeStyle=rgb
      // Small feeding filaments and vesicles along the exposed surface.
      if(detail && radius<2.25) {
        const dx=(x-a)*.14, dy=(y-b)*.14
        const span=m.spans[i]
        ctx.lineWidth=.62
        ctx.globalAlpha=light*.55*extension*detail*clamp((2.25-radius)*4)
        const mx=(x+a)*.5, my=(y+b)*.5
        const tx=mx+dx*1.5, ty=my+dy*1.5
        const sx=dy*span, sy=dx*span, r=.52+g.girth*.36
        ctx.beginPath()
        ctx.moveTo(tx-sx,ty+sy)
        ctx.lineTo(mx,my)
        ctx.lineTo(tx+sx,ty-sy)
        ctx.stroke()
        ctx.beginPath()
        ctx.arc(tx-sx,ty+sy,r,0,Math.PI*2)
        ctx.moveTo(tx+sx+r,ty-sy)
        ctx.arc(tx+sx,ty-sy,r,0,Math.PI*2)
        ctx.fill()
      }
      // Transfer the old tip's light to its advancing daughters.
      const before=old?.children ?? children[i]
      const after=children[i]
      const accent=pattern%5===0
      if(before===1 && after===1 && !accent) continue
      const angle=Math.atan2(y-b,x-a)+Math.PI/2
      const transfer=before===after ? 1 : ease(t*3)
      const core=luminosity*emission
      if(transfer<1 && (before!==1 || accent)) {
        vesicle(ctx,m,x,y,angle,before===0,detail,pulse,light,core,1-transfer)
      }
      if(after!==1 || accent) {
        vesicle(ctx,m,x,y,angle,after===0,detail,pulse,light,core,transfer)
      }
    }
    const oldRoot=motion.nodes.get(root)
    const vitality=mix(oldRoot?.vitality ?? root.vitality,root.vitality,t)
    const sprout=motion.landings.has(c) ? ease((t-.75)*4) : growth
    const rootLight=luminosity*vitality*(1-fade)*visibility*(previous ? 1 : sprout)
    if(rootLight) {
      ctx.globalAlpha=.65*rootLight
      ctx.drawImage(glow,root.x-26,root.y-17,52,34)
      ctx.globalAlpha=rootLight
      dot(ctx,root.x,root.y,2.5)
    }
    if(selected) {
      ctx.globalAlpha=.86
      ctx.strokeStyle='#edffff'
      ctx.lineWidth=1.3
      ctx.beginPath()
      ctx.arc(root.x,root.y,11+Math.sin(this.time),0,Math.PI*2)
      ctx.stroke()
    }
    ctx.globalAlpha=1
  }

  drawContact(c,host,{i:bud,strength}) {
    const ctx=this.ink, pixel=1/this.view.scale
    const {points,radii,tipRadius}=this.cache.get(c)
    const bx=points[2*bud], by=points[2*bud+1]
    const warmth=Math.sqrt(strength)
    // Tint the existing ink without increasing its opacity. Follow parents,
    // never neighbouring branches or other daughters of the same fork.
    ctx.save()
    ctx.globalCompositeOperation='source-atop'
    ctx.strokeStyle='#ff8043'
    let count=0
    for(let i=bud;i>0 && count<feedingSegments;i=c.nodes[i].p) {
      const p=c.nodes[i].p
      ctx.globalAlpha=warmth*.9*(1-count/feedingSegments)
      ctx.lineWidth=Math.max((radii[i]+radii[p])*.84,1.15*pixel)
      line(ctx,points[2*i],points[2*i+1],points[2*p],points[2*p+1])
      count++
    }
    ctx.globalAlpha=warmth*.92
    ctx.fillStyle='#ffb552'
    dot(ctx,bx,by,tipRadius*1.1)
    ctx.restore()
    if(!host) return

    const from=this.cache.get(host).points, j=c.feeding.j
    const x=from[2*j], y=from[2*j+1]
    ctx.strokeStyle='#ffb96a'
    ctx.lineWidth=Math.max(.8,.55*pixel)
    ctx.globalAlpha=.52*warmth
    line(ctx,x,y,bx,by)
    ctx.globalAlpha=.42*warmth
    ctx.drawImage(this.amber,bx-13,by-13,26,26)
    // A slow beat crosses the filament, then recedes along the same path.
    const cycle=(this.time+c.id*2.37)%(9+c.id%5)
    if(cycle<4) {
      const position=cycle/4*(count+1)
      let i=bud, a=x, b=y
      for(let j=0;j<Math.floor(position);j++) {
        a=points[2*i]
        b=points[2*i+1]
        i=c.nodes[i].p
      }
      const px=mix(a,points[2*i],position%1), py=mix(b,points[2*i+1],position%1)
      ctx.globalAlpha=warmth*Math.sin(Math.PI*cycle/4)*.9
      ctx.drawImage(this.amber,px-16,py-16,32,32)
      ctx.fillStyle='#ffda89'
      dot(ctx,px,py,Math.max(2,.6*pixel))
    }
    ctx.globalAlpha=1
  }

  draw(world,dt,ui,motion,t) {
    const {s,habitat}=world
    if(this.inkAge!==s.age) this.fitInk(s,motion)
    this.time+=dt
    const {ctx,ink,halo,soft}=this
    const {left,top,width,height,scale}=this.view
    const {width:w,height:h}=ink.canvas
    ctx.drawImage(this.back.canvas,0,0)
    ctx.save()
    ctx.setTransform(scale,0,0,scale,-left*scale,-top*scale)
    this.water(s,dt,ui.nutrients,habitat,motion.fields,t)
    ctx.restore()
    ink.clearRect(left,top,width,height)
    drawTraces(ink,s,this.view,t)
    this.drained.clear()
    const contacts=[]
    for(const c of [...s.live,...s.reef]) {
      const previous=motion.colonies.get(c)
      if(!c.feeding && !previous?.bud) continue
      const frame=feedingFrame(c,previous,t)
      if(!frame) continue
      const host=c.feeding && s.live.find(other=>other.id===c.feeding.host)
      if(host) this.drained.set(host.nodes[c.feeding.j],frame.strength)
      contacts.push({c,host,frame})
    }
    for(const c of motion.retired) this.colony(c,motion,t,false,true)
    for(const c of s.reef) this.colony(c,motion,t,c.id===ui.selected)
    for(const c of s.live) this.colony(c,motion,t,c.id===ui.selected)
    for(const {c,host,frame} of contacts) this.drawContact(c,host,frame)
    ink.fillStyle='#fff3c9'
    for(const flight of motion.flights) {
      const {x,y,opacity}=sporeFrame(flight,t)
      ink.globalAlpha=opacity
      dot(ink,x,y,2.8)
    }
    ink.globalAlpha=1
    const hw=halo.canvas.width, hh=halo.canvas.height
    halo.clearRect(0,0,hw,hh)
    halo.drawImage(ink.canvas,0,0,hw,hh)
    soft.clearRect(0,0,hw,hh)
    soft.drawImage(halo.canvas,0,0)
    ctx.save()
    ctx.globalCompositeOperation='lighter'
    ctx.globalAlpha=.65
    ctx.drawImage(soft.canvas,this.inset,this.inkTop,w,h)
    ctx.globalAlpha=.32
    ctx.drawImage(halo.canvas,this.inset,this.inkTop,w,h)
    ctx.globalAlpha=1
    ctx.drawImage(ink.canvas,this.inset,this.inkTop)
    ctx.restore()
    if(ui.currents) {
      ctx.save()
      ctx.setTransform(scale,0,0,scale,-left*scale,-top*scale)
      ctx.lineWidth=1.35
      ctx.strokeStyle='#d8ffff98'
      const first=40+Math.ceil((top-40)/73)*73
      for(let y=first;y<840;y+=73) for(let x=30;x<W;x+=75) {
        if(y>seabed(x)) continue
        const u=sample(this.u,x,y), v=sample(this.v,x,y)
        ctx.save()
        ctx.translate(x,y)
        ctx.rotate(Math.atan2(v,u))
        const len=4+Math.hypot(u,v)*67
        line(ctx,0,0,len,0)
        line(ctx,len-5,-3,len,0)
        line(ctx,len-5,3,len,0)
        ctx.restore()
      }
      ctx.restore()
    }
  }
}

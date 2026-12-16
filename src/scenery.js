import { W, clamp, random, seabed, settings as cfg } from './config.js'

export function layer(w,h) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(w)
  canvas.height = Math.ceil(h)
  return canvas.getContext('2d')
}

export function mist(ctx,x,y,rx,ry,color) {
  ctx.save()
  ctx.translate(x,y)
  ctx.scale(rx,ry)
  const wash = ctx.createRadialGradient(0,0,0,0,0,1)
  wash.addColorStop(0,color)
  wash.addColorStop(1,'transparent')
  ctx.fillStyle = wash
  ctx.fillRect(-1,-1,2,2)
  ctx.restore()
}

// Only the central plateau is part of the model. Beyond its lip the rock
// slopes down into deeper water, with a different profile on either side.
export function oceanFloor(x) {
  if (x>=0 && x<=W) return seabed(x)
  const distance=x<0 ? -x : x-W
  const phase=x<0 ? 1.7 : 4.4
  const ledges=29*Math.sin(distance/56+phase)+12*Math.sin(x/14)
    + 5*Math.cos(x/4)+2*Math.sin(.74*x)
  return seabed(x<0 ? 0 : W)+distance*.87+clamp(distance/60)*ledges
}

function floorPath({left,top,width,height,scale},edge) {
  const path=new Path2D()
  const reach=Math.min(-left,Math.max(0,(top+height-600)*1.4))
  path.moveTo(left,edge)
  path.lineTo(left,top+height)
  // Bound the number of samples by the pixel width when zoomed out.
  const step=Math.max(1,.8/scale)
  for(let x=-reach;x<W+reach;x+=step) path.lineTo(x,oceanFloor(x))
  path.lineTo(W+reach,oceanFloor(W+reach))
  path.lineTo(left+width,top+height)
  path.lineTo(left+width,edge)
  path.closePath()
  return path
}

export function waterPath(view) {
  return floorPath(view,view.top)
}

function rockNoise(x,key) {
  const i=Math.floor(x)
  const value=k=>{
    const n=Math.sin(k*127.1+key*31.7)*43758.5453
    return n-Math.floor(n)-.5
  }
  return value(i)*(1-(x-i))+value(i+1)*(x-i)
}

// Distant ridges are anchored in world space so the same landmarks return
// when the window widens. Larger, more distant peaks frame the outer water.
function ridges(ctx,view,seed) {
  const {left,width,top,height,scale}=view
  const step=Math.max(2,1/scale)
  const colors=['#0c21367d','#08182bb5','#051124d9','#030b19f0']
  colors.forEach((color,row)=>{
    const key=seed%997+row*83
    ctx.beginPath()
    ctx.moveTo(left,top+height)
    for(let x=left;x<=left+width+step;x+=step) {
      const distance=Math.abs(x-W/2)
      const lip=Math.min(1,distance/(W/2))
      const beyond=Math.max(0,distance-W/2)
      const shelf=640+row*51-147*lip**3+Math.min(285,beyond*.68)
      const scaleOfRock=Math.min(3400,beyond*.36)
      const peak=Math.abs(rockNoise(x/880,key))+.5*Math.abs(rockNoise(x/190,key))
      const relief=scaleOfRock*(1-row*.23)*(.24+peak*1.65)
      const rough=96*rockNoise(x/184,key)+41*rockNoise(x/52,key)
        +23*rockNoise(x/12,key)+8*rockNoise(x/4,key)
      ctx.lineTo(x,shelf-relief+rough)
    }
    ctx.lineTo(left+width,top+height)
    ctx.fillStyle=color
    ctx.fill()
  })
}

export function terrain(ctx, view, seed, deep) {
  const state = {rng:seed}
  const rand = ()=>random(state)
  const {left,top,width,height} = view
  const bottom = top+height
  const water = deep ? ctx.createLinearGradient(0,780-cfg.upperLayer*1.45,0,840)
    : ctx.createLinearGradient(0,top,0,bottom)
  if (deep) {
    water.addColorStop(0,'#07162c')
    water.addColorStop(.32,'#071328')
    water.addColorStop(.64,'#020917')
    water.addColorStop(.92,'#041523')
    water.addColorStop(1,'#01040b')
  } else {
    water.addColorStop(0,'#051523')
    water.addColorStop(.6,'#020b18')
    water.addColorStop(1,'#01040b')
  }
  ctx.fillStyle = water
  ctx.fillRect(left,top,width,height)
  const span=Math.max(1,width/W)
  mist(ctx,805,top-120,1120*span,height*.92,'#1462849c')
  mist(ctx,1430,635,880,440,'#143d602f')
  mist(ctx,420,680,710,340,'#07455b40')
  // Overlapping shafts of diffuse surface light, cached between resizes.
  ctx.save()
  ctx.transform(1,0,-.36,1,top*.36,0)
  for (let j=0;j<115;j++) {
    const x = 980+(rand()+rand()-1)*870*span
    mist(ctx,x,top-160,(8+rand()**3*113)*span,(.44+rand()*.58)*height+160,'#3f9bb608')
  }
  ctx.restore()
  ridges(ctx,view,seed)
  for (const x of [-248,W+310]) {
    const y=oceanFloor(x)
    mist(ctx,x,y-98,104,320,'#23728530')
    mist(ctx,x,y,76,44,'#5ad1c846')
  }
  const floor = ctx.createLinearGradient(0,713,0,905)
  floor.addColorStop(0,'#0a2231')
  floor.addColorStop(.6,'#061422')
  floor.addColorStop(1,'#01040a')
  ctx.fillStyle=floor
  const rock=floorPath(view,bottom)
  ctx.fill(rock)
  ctx.save()
  ctx.clip(rock)
  for (let j=0;j<17000;j++) {
    const x=rand()*(W+640)-320, y=oceanFloor(x)+rand()**2*96
    const r=rand()**3*2
    ctx.fillStyle = rand()>.5 ? '#4e92a438':'#000715ab'
    ctx.fillRect(x,y,r*1.7,r)
  }
  for (let j=0;j<2400;j++) {
    const x=rand()*(W+640)-320, depth=rand()**1.5, y=oceanFloor(x)+depth*164
    const r= (3+rand()**3*32)*(.3+depth)
    ctx.beginPath()
    ctx.moveTo(x-r,y)
    ctx.lineTo(x-r*.52,y-r*.54)
    ctx.lineTo(x+r*.13,y-r*.72)
    ctx.lineTo(x+r*.84,y-r*.31)
    ctx.lineTo(x+r,y+r*.21)
    ctx.lineTo(x-r*.68,y+r*.31)
    ctx.closePath()
    ctx.fillStyle=rand()<.5?'#020711db':'#040f1bde'
    ctx.fill()
    ctx.strokeStyle='#30709021'
    ctx.lineWidth=.8
    ctx.stroke()
  }
  const fade = ctx.createLinearGradient(0,0,0,148)
  fade.addColorStop(0,'#01030a00')
  fade.addColorStop(1,'#01030afc')
  for (let x=Math.max(-320,left);x<Math.min(W+320,left+width)+1;x++) {
    ctx.save()
    ctx.translate(x,oceanFloor(x))
    ctx.fillStyle=fade
    ctx.fillRect(0,0,1.2,320)
    ctx.restore()
  }
  ctx.restore()
  const shade=deep ? ctx.createLinearGradient(left,0,left+width,0)
    : ctx.createRadialGradient(W*.5,420,470*span,W*.5,420,1230*span)
  if (deep) {
    shade.addColorStop(0,'#00020a91')
    shade.addColorStop(.35,'#00041100')
    shade.addColorStop(.65,'#00041100')
    shade.addColorStop(1,'#00020a91')
  } else {
    shade.addColorStop(0,'#00041100')
    shade.addColorStop(1,'#00020acc')
  }
  ctx.fillStyle=shade
  ctx.fillRect(left,top,width,height)
  // Fine dither breaks up the gradients on dark monitors.
  const grain=layer(180,180)
  const pixels=grain.createImageData(180,180)
  for(let i=0;i<pixels.data.length;i+=4) {
    pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=rand()<.5?0:155
    pixels.data[i+3]=rand()*6
  }
  grain.putImageData(pixels,0,0)
  ctx.save()
  // At narrow widths, downsampling a repeating noise tile produces a grid.
  if (deep) ctx.resetTransform()
  ctx.fillStyle=ctx.createPattern(grain.canvas,'repeat')
  if (deep) ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height)
  else ctx.fillRect(left,top,width,height)
  ctx.restore()
}

// Cache soft, irregular flecks of mist. The renderer carries these through
// the measured flow rather than drawing an outline around a nutrient source.
export function mistBrush(seed) {
  const ctx=layer(128,128), state={rng:seed}
  const rand=()=>random(state)
  mist(ctx,64,64,60,54,'#358ab14c')
  for(let i=0;i<18;i++) {
    const x=32+rand()*64
    const y=63+14*Math.sin(x*.09+seed)+20*(rand()-.5)
    mist(ctx,x,y,12+rand()*20,5+rand()*20,'#55d8cb30')
  }
  return ctx.canvas
}

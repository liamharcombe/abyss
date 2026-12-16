import { W, clamp, random, seabed, settings as cfg } from './config.js'

// Each interval has one extreme at a seeded time in its middle half.
// Look up only the two surrounding extremes, even years into a save.
// These local streams never consume randomness belonging to the colonies.
function swell(seed, time, initial, mean, swing) {
  const sign = random({rng:seed}) < .5 ? -1 : 1
  function peak(i) {
    if (i<0) return {at:0,value:initial}
    const stream = {rng:seed ^ Math.imul(i+1,0x9e3779b9)}
    const at = i+.25+.5*random(stream)
    const amplitude = swing*(.6+.4*random(stream))
    return {at,value:mean+(i%2 ? -sign : sign)*amplitude}
  }
  const i = Math.floor(time)
  const p = peak(i)
  const [a,b] = time<p.at ? [peak(i-1),p] : [p,peak(i+1)]
  const t = (time-a.at)/(b.at-a.at)
  return a.value+(b.value-a.value)*(.5-.5*Math.cos(Math.PI*t))
}

export function season(s, age=s.age) {
  if (!s.deep || !cfg.seasons) return {supply:1,drift:.16}
  const days = Math.max(0,age-s.seasonStart)/86400
  return {
    supply:swell(s.seed ^ 0x469b37e1,days/cfg.nutrientDays,1,1,cfg.nutrientSwing),
    drift:swell(s.seed ^ 0x2b731dc5,days/cfg.currentDays,.16,.04,cfg.currentSwing)
  }
}

// All positions are measured from the reef, including the parts off screen.
export function layers(y,hours) {
  const height = 780-y
  const bed = clamp(1-height/650)
  const upper = clamp((height-cfg.upperLayer+450)/900)
  const stream = .5+.5*Math.cos((height-cfg.upperLayer)/126 + 1.2*Math.sin(hours*.16))
  return {
    flow: .87-.23*bed+.25*upper,
    food: .55+.47*bed+upper*(cfg.upperSupply+.50*stream**3),
    light: upper*stream**3
  }
}

export function vents(seed,seconds,drift,tide) {
  const hours = seconds/3600
  const spacing = W/cfg.vents
  return Array.from({length:cfg.vents},(_,i)=>{
    const phase = (seed%997)*.013+i*2.4
    const wander = .68*Math.sin(hours*(.076+.009*i)+phase)+.32*Math.sin(hours*.247+phase*1.7)
    const x = spacing*(i+.5+cfg.ventWander*wander)
    const bend = phase-hours*.42, curl = phase*1.7-hours*1.13
    return {
      x, y:seabed(x), bend, curl, lean:drift+.16*tide,
      anchor:94*Math.sin(bend)+22*Math.sin(curl),
      strength:.72+.27*Math.cos(phase*1.7+hours*.23),
      pulse:phase-hours*18, surge:phase*2-hours*6.8
    }
  })
}

// A rising parcel bends with the tide and spreads into the upper water.
// Two pulses travel upwards at different rates through the slower meander.
export function plumeAt(vent,y) {
  const h = Math.max(0,vent.y-y)
  const a = h/260+vent.bend, b = h/100+vent.curl
  const spread = 1-Math.exp(-h/1100)
  const pulse = .82+.34*Math.sin(h/76+vent.pulse)+.24*Math.sin(h/145+vent.surge)
  return {
    x:vent.x+1100*spread*vent.lean+94*Math.sin(a)+22*Math.sin(b)-vent.anchor,
    slope:vent.lean*(1-spread)+94/260*Math.cos(a)+.22*Math.cos(b),
    width:104+288*spread+20*Math.sin(b),
    strength:clamp(vent.strength*pulse)*Math.exp(-h/1320)
  }
}

// Thickened older tissue can specialise in support at the expense of feeding.
export function support(g,radius) {
  return clamp((radius-1.25)/1.8)*(.38+.62*g.dominance)
}

export function feedingArea(g,radius,deep) {
  const area = Math.sqrt(radius)*(1-cfg.predationCost*g.predation**3)
  return deep ? area*(1-.63*support(g,radius)) : area
}

export function upkeep(g,radius,deep) {
  const cost = .65+.35*radius*radius
  return deep ? cost*(1-.93*support(g,radius)) : cost
}

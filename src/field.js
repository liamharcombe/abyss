import { NX, NY, CELL, settings as cfg, clamp, edgeWeight } from './config.js'
import { vents, plumeAt, layers, season } from './depth.js'

// Water grows upward in whole rows. Keep world coordinates fixed to the bed.
// Two tiers of growth at up to 12 units per segment, plus spore drift.
export const maxRows = NY + Math.ceil((2*cfg.segmentsPerColony*12+240)/CELL)
export const fieldTop = values => (NY-values.length/NX)*CELL
const rim = Array.from({length:NX},(_,x)=>
  edgeWeight((Math.min(x,NX-1-x)+.5)*CELL,cfg.edgeWidth))

export function cell(x,y,values) {
  const rows = values ? values.length/NX : NY
  const row = Math.floor(y/CELL)+rows-NY
  return clamp(Math.floor(x/CELL),0,NX-1) + NX*clamp(row,0,rows-1)
}

export function sample(field, x, y) {
  x = clamp(x / CELL - .5, 0, NX-1.001)
  const rows = field.length/NX
  y = clamp(y / CELL - .5 + (rows-NY), 0, rows-1.001)
  const i = Math.floor(x) + NX * Math.floor(y)
  x %= 1
  y %= 1
  return (field[i] * (1-x) + field[i+1] * x) * (1-y)
    + (field[i+NX] * (1-x) + field[i+NX+1] * x) * y
}

export function newField(rows=NY) {
  const grid = () => Array(NX*rows).fill(0)
  return { food: grid(), u: grid(), v: grid() }
}

// Semi-Lagrangian backtrace in cells per step. The flow slows inside
// living canopies and in the lee of mineral skeletons.
export function transport(s, obstruction, next, initial = false) {
  const { food, u, v } = s.field
  const t = s.age / 3600, phase = (s.seed % 673) / 107
  const tide = Math.sin(t * .81 + phase)
  const {supply,drift} = season(s)
  const sources = s.deep ? vents(s.seed,s.age,drift,tide) : []
  const first = NY-food.length/NX
  for (let y = first; y < NY; y++) {
    const jet = drift + .17 * Math.sin(y * .43 + t * .28)
    const level = (y+.5)*CELL
    const canopy = edgeWeight(level-s.ceiling,cfg.canopyDepth)
    const strata = s.deep && layers(level,t)
    const plumes = sources.map(vent=>plumeAt(vent,level))
    for (let x = 0; x < NX; x++) {
      const i = (y-first)*NX+x
      const left = x ? i-1 : i, right = x<NX-1 ? i+1 : i
      const above = y>first ? i-NX : i, below = y<NY-1 ? i+NX : i
      let wind = .26*tide + jet + .18*Math.sin(x*.22+y*.19+t*.6)
      let rise = 0, bend = 0
      if (s.deep) {
        wind *= strata.flow
        for (const p of plumes) {
          const distance = ((x+.5)*CELL-p.x)/p.width
          if (Math.abs(distance)>=1) continue
          const influence = p.strength*(1-distance*distance)**2
          rise += influence
          bend += influence*p.slope
        }
        // Overlapping plumes share one flow, with a weighted mean heading.
        wind += (cfg.upwelling*bend-.68*wind*rise)/Math.max(1,rise)
        rise = Math.min(1,rise)
      }
      // A little more exposed at the sides. Near the roof the same tide
      // runs across the canopy and the vertical flow subsides.
      if (rim[x]) wind += rim[x]*(.06*wind+.045*Math.sin(y*.71+t*1.3+phase+x))
      wind = clamp(wind*(1+.09*canopy),-1,1)
      const shelter = 1 / (1 + .024 * (obstruction[i] + .5*obstruction[wind>0 ? left : right]))
      u[i] = wind * shelter
      v[i] = (.088*Math.cos(x*.32 + t*.38) + .048*Math.sin(y*.52 - t) - cfg.upwelling*rise) * shelter*(1-.65*canopy)
      const plume = .5 + .5*Math.sin(x*.39 + 1.8*Math.sin(t*.29+phase) + Math.sin(y*.53+t*.18))
      const layer = .5 + .5*Math.cos(.54*y + Math.sin(t*.21 + x*.26) + phase)
      let source = .22 + .65*plume**2 + .43*layer**2 + .14*Math.cos(.17*x-t*.09)
      // Only incoming ocean water varies seasonally. Local vents still
      // supply nutrients during a lean spell. Keep the saved grid bounded.
      if (s.deep) source = Math.min(3,source*strata.food*supply + cfg.plumeSupply*rise)
      source *= 1-.08*rim[x]
      if (initial) {
        next[i] = source
        continue
      }
      const advected = sample(food, CELL*(x+.5-u[i]), CELL*(y+.5-v[i]))
      const mixed = advected*(1-4*cfg.mixing) + cfg.mixing*(food[left]+food[right]+food[above]+food[below])
      next[i] = mixed + cfg.supply*(source-mixed)
    }
  }
  for (let i=0; i<food.length; i++) food[i] = next[i]
}

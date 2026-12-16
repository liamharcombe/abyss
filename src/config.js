// H is the bottom coordinate shared with older saves. Taller grids extend upwards.
export const W = 1920, H = 960, CELL = 40, NX = W / CELL, NY = H / CELL
export const REEF_HEIGHT = 2880
export const settings = {
  step: 15,
  speeds: [1, 10, 100, 1000],
  frameBudgetMs: 9,
  saveSeconds: 60,
  sampleSeconds: 900,
  history: 384,
  population: 110,
  deepWater: true, // default for browsers without a saved preference
  seasons: true, // Deep Water only
  nutrientDays: 6.5, // mean interval between rich and lean peaks
  currentDays: 4.5, // mean interval between opposing currents
  nutrientSwing: .30, // fraction of background supply
  currentSwing: .20, // grid cells per step about a weak rightward drift
  vents: 3,
  ventWander: .39, // maximum excursion as a fraction of vent spacing
  plumeSupply: .72,
  upwelling: .29,
  upperLayer: 1550, // height above the average bed in world units
  upperSupply: .46, // background enrichment above the lean middle layer
  edgeWidth: 76, // side influence fades out within 4% of the reef width
  canopyDepth: 110, // local current and boundary effects below the ceiling
  crownDepth: 170, // mean distance where tips start to lose their upward bias
  baseSegments: 600,
  segmentsPerColony: 1800,
  totalSegments: 26000, // includes dead material
  skeletons: 135,
  spores: 220,
  particles: 1450,
  supply: .037,
  mixing: .055,
  uptake: .0036,
  energyYield: 65,
  predationCost: .045, // loss of ordinary feeding area at full specialisation
  contactReach: 13, // world units from the feeding bud
  contactMinutes: 45,
  contactUpkeep: .006, // energy per step
  drainFraction: .75, // maximum share of one branch's uptake
  transferEfficiency: .55,
  hostLimit: 3, // separate feeding sites on a large colony
  maintenance: .048,
  extensionCost: 1.65,
  thickeningCost: .19,
  growthInterval: 6, // in steps, before inherited and local modifiers
  fatigue: .012,
  maturityHours: 1.8,
  senescenceHours: 24,
  diebackMinutes: 12, // exposed tip under sustained severe shortage
  recoveryMinutes: 7,
  afterglowMinutes: 8,
  erosionHours: 8, // thickest trunks
  ghostHours: 3,
  ghostOpacity: .085,
  ghostSegments: 6000,
  nutrientReturn: .14, // food released per unit of decomposed cross-sectional area
  mutationChance: .18,
  mutationSize: .115,
  rescueHours: 2
}

export const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x))
export const edgeWeight = (distance,range) => clamp(1-distance/range)**2

export function colonyLimit(s,c) {
  const extra = s.deep ? Math.floor(Math.max(0,c.height-400)*.8) : 0
  return Math.min(settings.segmentsPerColony,settings.baseSegments+extra)
}
export function seabed(x) {
  const edge = Math.min(1.4,Math.abs(x / W * 2 - 1))
  return 804 - 102 * Math.pow(edge, 3)
    + 24 * Math.sin(.009 * x + .4) + 11 * Math.sin(.023 * x)
    + 5 * Math.cos(.071 * x) + 2.5 * Math.sin(.18 * x) + 1.4 * Math.sin(.49 * x)
}

// A serializable stream for biology. Display effects never advance it.
export function random(state) {
  state.rng = (state.rng + 0x6D2B79F5) >>> 0
  let z = state.rng
  z = Math.imul(z ^ (z >>> 15), z | 1)
  z ^= z + Math.imul(z ^ (z >>> 7), z | 61)
  return ((z ^ (z >>> 14)) >>> 0) / 4294967296
}

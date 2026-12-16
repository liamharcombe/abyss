import { metrics } from './model.js'
import { traits, capacity } from './growth.js'
import { colonyLimit, settings as cfg } from './config.js'
import { pigment } from './render.js'
import { season } from './depth.js'

export function clock(seconds) {
  return [3600,60,1].map(x=>String(Math.floor(seconds/x)%(x===3600?24:60)).padStart(2,'0')).join(':')
}
export const duration=t=>Math.floor(t/86400)+'d '+clock(t)
const row=(k,v)=>'<div class="row"><span>'+k+'</span><strong>'+v+'</strong></div>'
const heading=t=>'<h3>'+t+'</h3>'
const note=t=>'<p>'+t+'</p>'
const pct=x=>Math.round(x*100)+'%'
const causes={starved:'Starvation',broken:'Flow damage',aged:'Senescence'}

function sparkline(data,color,midline=false) {
  const points=data.map((y,i)=>(i/(data.length-1)*300).toFixed(2)+','+y.toFixed(2)).join(' ')
  return '<svg class="chart" viewBox="0 0 300 50" preserveAspectRatio="none" aria-hidden="true">'+
    (midline ? '<path d="M0 25H300" stroke="#a3bdca66" stroke-width="1" stroke-dasharray="3 5"/>' : '')+
    '<polyline stroke="'+color+'" points="'+points+'"/></svg>'
}

function chart(name,key,s,m,color,digits=0) {
  const data=[...s.history,m].map(p=>p[key])
  const high=Math.max(.001,...data)*1.12
  return row(name,m[key].toFixed(digits))+sparkline(data.map(x=>48-x/high*47),color)
}

function seasons(s) {
  if (!s.deep || !cfg.seasons) return ''
  // Reconstruct the past on demand without keeping another history in saves.
  const span=Math.min(14*86400,s.age-s.seasonStart)
  const steps=Math.max(1,Math.ceil(span/(4*3600)))
  const past=Array.from({length:steps+1},(_,i)=>season(s,s.age-span*(1-i/steps)))
  const {supply,drift}=past.at(-1)
  const direction=Math.abs(drift)<.015 ? 'Slack' : drift<0 ? '← Leftward' : 'Rightward →'
  const foodScale=Math.max(.01,cfg.nutrientSwing)
  const flowScale=Math.max(.16,.04+cfg.currentSwing)
  return heading('Ocean seasons')+
    note('Last '+duration(span)+' · dashed lines mark normal supply and zero drift.')+
    row('Incoming nutrients',pct(supply)+' of normal')+
    sparkline(past.map(p=>25-22*(p.supply-1)/foodScale),'#92efe3',true)+
    row('Prevailing current',direction)+
    sparkline(past.map(p=>25-22*p.drift/flowScale),'#80c3ff',true)+
    note('Above the line the current runs right, below it runs left. Tides and vents can reverse the local flow.')
}

export function ecosystem(s, count) {
  const m=metrics(s), t=s.stats
  return row('Elapsed',duration(s.age))+
    row('Established births / deaths',t.births+' / '+t.deaths)+
    row('Spores drifting / released',s.spores.length+' / '+t.released)+
    row('Founder lines',m.lines)+row('Highest living generation',m.generation)+
    row('Living nodes',m.mass)+row('Skeletons',s.reef.length)+
    row('Predatory contacts',s.live.filter(c=>c.feeding).length)+
    row('Tallest living colony',Math.round(Math.max(0,...s.live.map(c=>c.height))))+
    seasons(s)+
    heading('Trends')+note('Last '+duration(s.age-s.history[0].age)+' · sampled every '+cfg.sampleSeconds/60+' min')+
    chart('Living colonies','population',s,m,'#92efe3')+
    chart('Genetic diversity','genetic',s,m,'#bba1fb',3)+
    chart('Form diversity','form',s,m,'#f6cd9e',3)+
    note('Mean spread of inherited traits and of measured shape, branching and size. Higher values indicate more variation.')+
    chart('Mean nutrients','nutrition',s,m,'#80c3ff',3)+
    heading('Losses')+Object.entries(causes).map(([k,v])=>row(v,t[k])).join('')+
    heading('World')+row('Environment',s.deep?'Deep Water':'Classic')+row('Seed',s.seed)+row('Population limit',cfg.population)+
    row('Physical nodes',count+' / '+cfg.totalSegments)+
    row('At growth limit',s.live.filter(c=>c.nodes.length>=colonyLimit(s,c)).length)+
    row('Capacity interventions',t.limited)+row('Extinction recoveries',t.rescues)+
    row('Eroded skeletons',t.eroded)+note('Select a branch in the water to inspect its colony.')
}

export function individual(s,id) {
  const c=s.live.find(c=>c.id===id)??s.reef.find(c=>c.id===id)
  if(!c) return note('Select a living branch or a skeleton in the water to see its history, physiology and genome.')
  const net=c.intake-c.cost
  const attackers=s.live.filter(other=>other.feeding?.host===c.id)
  const state=c.integrity!=null ? (c.fade<1 ? 'Fading' : 'Skeleton') : c.damage>.5 ? 'Damaged' : net<0 ? 'Drawing reserves' :
    c.energy/capacity(c)<.2 ? 'Low reserves' : 'Feeding'
  return heading('<span style="color:rgb('+pigment(c.g)+')">●</span> Colony '+c.id+' · '+state)+
    row('Generation',c.generation)+row('Founder / parent','#'+c.lineage+' / '+(c.parent?'#'+c.parent:'Founder'))+
    row('Age',duration(c.age))+row('Attached to',c.anchor?'Skeleton #'+c.anchor:'Seabed')+
    row('Offspring settled in lifetime',c.offspring)+
    (c.integrity!=null ? row('Cause of death',causes[c.cause])+row('Remaining skeleton',pct(c.integrity)) :
      heading('Physiology')+row('Energy',c.energy.toFixed(1)+' / '+capacity(c).toFixed(1))+
      (c.feeding ? row('Feeding on','#'+c.feeding.host+' · +'+c.gained.toFixed(3)) : '')+
      (attackers.length ? row('Drained by',attackers.map(a=>'#'+a.id).join(', ')+' · −'+c.lost.toFixed(3)) : '')+
      row('Net uptake / upkeep',c.intake.toFixed(2)+' / '+c.cost.toFixed(2))+row('Growth and spores',c.spent.toFixed(2))+
      row('Net before investment',(net>0?'+':'')+net.toFixed(2))+
      note('Energy rates per '+cfg.step+' simulated seconds. Excess beyond capacity is lost.')+
      row('Flow stress',c.stress.toFixed(3))+row('Damage',pct(c.damage))+
      row('Dimming tissue',c.nodes.filter(n=>n.vitality>0 && n.vitality<.95).length+' nodes')+
      row('Dead branches',c.nodes.length-c.living+' segments')+
      row('Active / resting tips',tipCounts(c)))+
    heading('Architecture')+row('Height × span',Math.round(c.height)+' × '+Math.round(c.maxX-c.minX))+
    row('Segments',c.nodes.length-1)+row('Forks / fusions',c.forks+' / '+c.loops)+
    heading('Inherited traits')+Object.entries(traits).map(([k,name])=>
      row(name,'<span class="bar"><i style="width:'+pct(c.g[k])+'"></i></span>'+c.g[k].toFixed(2))).join('')
}

function tipCounts(c) {
  const resting=c.tips.filter(t=>t.rest || c.feeding?.i===t.i || c.nodes[t.i].vitality<.65).length
  return (c.tips.length-resting)+' / '+resting
}

import { settings as cfg } from './config.js'
import { World } from './model.js'
import { Renderer, viewport } from './render.js'
import { Motion } from './motion.js'
import { clock, ecosystem, individual } from './inspect.js'
import { download, load, save, validate } from './storage.js'

const el=id=>document.getElementById(id)
const canvas=el('sea'), renderer=new Renderer(canvas), hud=el('hud')
const ui={selected:0, nutrients:false, currents:false}
const artwork={selected:0, nutrients:false, currents:false}
const menus=[...document.querySelectorAll('[data-menu]')]
let world, motion, panel='', colonyTab=false, paused=false, speed=1, pending=0
let last=0, lastDraw=0, lastUI=0, toastTimer, canSave=true
let resizing=false, switching=false, frameId=null
const powerSaver=el('powerSaver')
const powerKey='abyss-power-saver'
const modeKey='abyss-deep-water'
const pauseIcon=el('pause').innerHTML
const playIcon='<svg class="solid" viewBox="0 0 24 24"><path d="M6 3 21 12 6 21Z"/></svg>'

function announce(text) {
  el('message').textContent=text
  el('message').hidden=false
  clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>el('message').hidden=true,3600)
}

function refresh() {
  if(hud.hidden) return
  const s=world.s
  const elapsed=s.age+Math.min(pending,cfg.step)
  el('age').textContent=(paused?'Paused · ':'')+'Day '+(1+Math.floor(elapsed/86400))+' · '+clock(elapsed)
  el('count').textContent=s.live.length+(s.live.length===1?' colony':' colonies')
  if(panel==='inspect') {
    el('overview').classList.toggle('active',!colonyTab)
    el('individual').classList.toggle('active',colonyTab)
    el('details').innerHTML=colonyTab ? individual(s,ui.selected) : ecosystem(s,world.habitat.count)
  }
}

function schedule() {
  if(frameId===null && !document.hidden) frameId=requestAnimationFrame(frame)
}

// A paused reef only needs a new frame after an explicit view change.
function redraw() {
  lastDraw=0
  schedule()
}

function openMenu(name='') {
  panel=name
  for(const btn of menus) {
    const active=btn.dataset.menu===name
    btn.classList.toggle('active',active)
    btn.setAttribute('aria-expanded',active)
    el(btn.dataset.menu).hidden=!active
  }
  if(name!=='inspect') ui.selected=0
  document.body.classList.toggle('menu-open',!!name)
  refresh()
  redraw()
}
function toggle(name) {
  if(name==='inspect') colonyTab=false
  openMenu(panel===name?'':name)
}

function pause() {
  paused=!paused
  el('pause').innerHTML=paused?playIcon:pauseIcon
  el('pause').setAttribute('aria-label',paused?'Resume':'Pause')
  el('pause').dataset.tip=(paused?'Resume':'Pause')+' · Space'
  el('signal').classList.toggle('paused',paused)
  refresh()
  last=0
  redraw()
}

async function fullscreen() {
  try {
    if(document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  } catch { announce('Fullscreen is unavailable in this browser.') }
}

function confirmChange(title,description,action) {
  if(hud.hidden) return
  const modal=el('confirm')
  el('confirmTitle').textContent=title
  el('prompt').textContent=description
  modal.returnValue='cancel'
  modal.onclose=()=>{
    last=0
    redraw()
    if(modal.returnValue==='ok') action()
  }
  modal.showModal()
}

function resize() {
  resizing=false
  renderer.resize(world.s,viewport(canvas,world.s))
  lastDraw=0
}

function openWorld(source,deep) {
  world=new World(source,deep)
  motion=new Motion(world.s)
  resize()
}

function replace(source,deep=world.s.deep) {
  openWorld(source,deep)
  canSave=true
  el('deep').checked=world.s.deep
  pending=0
  openMenu()
  persist()
}

async function checkCheckpoint() {
  const current=world
  el('restore').disabled=true
  try {
    const checkpoint=await load(current.s.deep,true)
    if(world===current) el('restore').disabled=!checkpoint
  } catch { /* An unreadable checkpoint cannot be restored. */ }
}

async function switchMode() {
  const deep=el('deep').checked
  switching=true
  el('deep').disabled=true
  try {
    if(!canSave) throw Error('Storage unavailable')
    await save(world.s)
    const source=await load(deep)
    localStorage.setItem(modeKey,String(deep))
    replace(source,deep)
    announce(deep ? 'Deep Water' : 'Classic reef')
    await checkCheckpoint()
  } catch {
    el('deep').checked=world.s.deep
    announce('Could not switch reefs. Check local storage.')
  } finally {
    el('deep').disabled=false
    switching=false
    last=0
    redraw()
  }
}

async function persist(manual=false) {
  if(!canSave && !manual) return
  try {
    await save(world.s,manual)
    if(manual) {
      el('restore').disabled=false
      announce('Checkpoint saved')
    } else el('saveStatus').textContent='Autosaved at '+new Date().toLocaleTimeString()
  } catch {
    el('saveStatus').textContent='Storage unavailable. Export a snapshot to keep your world.'
    if(canSave || manual) announce('Local save failed. Export a snapshot to keep this world.')
    canSave=false
  }
}

function controls() {
  try { powerSaver.checked=localStorage.getItem(powerKey)==='true' } catch { /* Session only. */ }
  powerSaver.onchange=()=>{
    try { localStorage.setItem(powerKey,String(powerSaver.checked)) } catch { /* Session only. */ }
  }
  el('deep').checked=world.s.deep
  el('deep').onchange=switchMode
  for(const btn of menus) btn.onclick=()=>toggle(btn.dataset.menu)
  for(const value of cfg.speeds) {
    const btn=document.createElement('button')
    btn.textContent=value+'×'
    btn.classList.toggle('active',value===speed)
    btn.onclick=()=>{
      speed=value
      el('rate').textContent=btn.textContent
      for(const b of el('choices').children) b.classList.toggle('active',btn===b)
      openMenu()
    }
    el('choices').append(btn)
  }
  for(const key of ['nutrients','currents']) {
    el(key).checked=false
    el(key).onchange=()=>{ui[key]=el(key).checked; redraw()}
  }
  el('pause').onclick=pause
  el('fullscreen').onclick=fullscreen
  el('overview').onclick=()=>{colonyTab=false; ui.selected=0; redraw(); refresh()}
  el('individual').onclick=()=>{colonyTab=true;refresh()}
  el('close').onclick=()=>openMenu()
  el('reset').onclick=()=>confirmChange('Reset this world?',
    'A new seed will replace the living reef and its autosave. Your manual checkpoint will remain.',
    ()=>replace(crypto.getRandomValues(new Uint32Array(1))[0]))
  el('save').onclick=()=>{
    if(el('restore').disabled) persist(true)
    else confirmChange('Replace checkpoint?','The current reef will overwrite your previous checkpoint.',()=>persist(true))
  }
  el('restore').onclick=()=>confirmChange('Restore checkpoint?','This will replace your current world and autosave.',async()=>{
    try { const snapshot=await load(world.s.deep,true); if(snapshot) replace(snapshot) }
    catch { announce('Could not restore this checkpoint.') }
  })
  el('export').onclick=()=>download(world.s)
  el('import').onclick=()=>el('file').click()
  el('file').onchange=async e=>{
    const file=e.target.files[0]
    if(!file) return
    e.target.value=''
    if(file.size>16*1024*1024) return announce('Snapshot exceeds 16 MiB.')
    try {
      const snapshot=validate(JSON.parse(await file.text()),world.s.deep)
      if(snapshot.deep!==world.s.deep) {
        return announce('Switch to '+(snapshot.deep?'Deep Water':'Classic')+' to import this snapshot.')
      }
      confirmChange('Import snapshot?','This will replace your current world and autosave.',()=>replace(snapshot))
    } catch { announce('Invalid or incompatible snapshot.') }
  }
  canvas.onclick=e=>{
    if(hud.hidden) return
    const id=renderer.pick(world.s,e.clientX,e.clientY)
    if(id) {
      ui.selected=id
      colonyTab=true
      openMenu('inspect')
    } else openMenu()
  }
  window.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.metaKey||e.altKey||e.repeat) return
    if(e.key.toLowerCase()==='u') {
      if(el('confirm').open) el('confirm').close('cancel')
      hud.hidden=!hud.hidden
      openMenu()
      return
    }
    if(el('confirm').open) return
    if(e.key==='Escape') openMenu()
    if(!hud.hidden && e.key.toLowerCase()==='i') toggle('inspect')
    if(e.key.toLowerCase()==='f') fullscreen()
    if(e.code==='Space' && !(e.target.matches('button:focus-visible,input'))) {
      e.preventDefault()
      pause()
    }
  })
  window.addEventListener('resize',()=>{resizing=true; schedule()})
  document.addEventListener('visibilitychange',()=>{
    last=0
    if(document.hidden) {
      if(frameId!==null) cancelAnimationFrame(frameId)
      frameId=null
      persist()
    } else redraw()
  })
  window.addEventListener('pagehide',()=>persist())
  setInterval(()=>{if(!document.hidden && !paused) persist()},cfg.saveSeconds*1000)
}

// Fixed steps at every speed. Bound the debt and yield after the CPU budget
// even if that means running slower than the requested accelerated rate.
function frame(now) {
  frameId=null
  if(document.hidden) return
  if(resizing) resize()
  const frozen=paused || switching || el('confirm').open
  const dt=last ? Math.min((now-last)/1000,.25) : 0
  last=now
  if(!frozen) {
    schedule()
    pending=Math.min(2*speed+cfg.step,pending+dt*speed)
    if(pending>=cfg.step) {
      const start=performance.now()
      do {
        motion.advance(world)
        pending-=cfg.step
      } while(pending>=cfg.step && performance.now()-start<cfg.frameBudgetMs)
    }
  }
  const fps=speed>=1000 ? 10 : speed>=100 ? 18 : powerSaver.checked ? 20 : 30
  if(!lastDraw || (!frozen && now-lastDraw>=1000/fps-1)) {
    const elapsed=frozen||!lastDraw ? 0 : Math.min(.2,(now-lastDraw)/1000)
    const progress=Math.min(1,pending/cfg.step)
    renderer.draw(world,elapsed,hud.hidden ? artwork : ui,motion,progress)
    lastDraw=now
  }
  if(now-lastUI>=500) { refresh(); lastUI=now }
}

async function start() {
  let source, deep=cfg.deepWater
  try {
    const stored=localStorage.getItem(modeKey)
    if(stored!==null) deep=stored==='true'
    source=await load(deep)
  }
  catch {
    canSave=false
    el('saveStatus').textContent='Autosave unavailable. Export snapshots to keep your reef.'
    announce('Could not open the autosave. Running a temporary reef.')
  }
  openWorld(source,deep)
  controls()
  openMenu()
  await checkCheckpoint()
}
start()

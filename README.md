# The Abyss

A fixed, living cross-section of an alien seabed. The site uses native JavaScript modules, Canvas 2D and IndexedDB. It needs no build, server-side logic, external assets or runtime packages.

## Run and publish

From this directory run `python3 -m http.server 8123 --bind 127.0.0.1` and open [the local reef](http://127.0.0.1:8123/). Serve over HTTP so browser module loading and storage work consistently.

For GitHub Pages, push the project to a GitHub repository with `index.html` at its root. In **Settings → Pages**, choose **Deploy from a branch**, select your branch and **/(root)**, then save. All asset paths are relative. Export a snapshot to move a local world to the hosted site.

## Observe

Press **U** to show or hide the interface. It starts hidden. **Space** pauses or resumes and **F** toggles fullscreen in either view. With the controls visible, **I** opens the observatory and **Esc** closes panels. Click a colony or skeleton to inspect it. The speed menu offers 1×, 10×, 100× and 1,000×. The wave button toggles nutrients and currents. Hiding the interface also hides these overlays until you show it again.

For long viewing sessions, **Speed → Power saver** caps animation at 20 frames per second instead of the default 30 at 1× and 10×. The browser remembers this choice. Resolution, visual detail and the simulation clock stay the same. Higher simulation speeds already use lower frame limits. Pausing stops the animation loop until a control or resize requires a redraw.

New reefs in both modes use a fixed 1,920 × 2,880 world, including the rock below the seabed. Existing saves retain their original dimensions. The ceiling stays at the top of the screen. Resizing scales the whole reef uniformly, revealing more of the slopes to the sides or rock below the seabed. Particles beyond the plateau are scenery.

In both modes, tips approaching the sides tend to turn along the edge or back into open water. The effect fades rapidly over the outer 76 units on each side. Nutrient input drops by about 4% in the outermost grid column, currents vary a little more and roots need at most one extra unit of clearance. The full seabed remains open to settlement. Within 110 units of the ceiling, currents run more horizontally. Adjust `edgeWidth` and `canopyDepth` in **src/config.js**.

Branches begin forming a crown between 136 and 204 units below the ceiling. Stronger tip dominance delays the transition. Each branch gradually loses most of its upward bias and becomes a little more sensitive to crowding. Its descendants retain that change even when they grow down into deeper water. Other branches keep their own growth behaviour. The simulation reconstructs this history from the highest point along each path when loading a save. Adjust `crownDepth` in **src/config.js** to change where the transition begins.

The storage menu offers a separate manual checkpoint, JSON export/import and reset with a fresh seed. The versioned autosave updates every minute and on hiding the tab or leaving the page. The world rests while hidden or closed and resumes at 1× when reopened. Browser storage belongs to the current origin and profile. Use one tab per world and export periodically for an independent backup. A forced quit can lose the last unsaved interval.

## Deep Water and rollback

Deep Water is enabled on first visit. Use **Environment → Deep Water** to switch between two independently saved reefs. Switching saves the outgoing reef, then opens the other one. Each mode starts from your earlier local autosave and checkpoint where available, or from the default seed. The original storage slots are preserved for older builds. The browser remembers your selection. Reset and checkpoint operations affect the selected mode only.

For a full code rollback, extract `abyss-before-plumes.zip` into a separate folder and serve that folder at the same origin, including the port. The previous build reads its original saves. Use this build for version 4 and 5 exports.

In Deep Water, three sources wander along the seabed over hours and days. Pulses of nutrients rise through the lean middle layer, spread out and bend with the tides and prevailing current. Overlapping flows combine. The upper water has its own richer background supply, so tall colonies can keep feeding when an upwelling moves away. Local competition and seasons still affect survival.

Watch for small groups of particles and wisps of mist moving together over seconds and minutes. The renderer samples food and flow to place them, then lets them drift apart. The nutrient overlay shows the underlying grid. In **src/config.js**, tune `ventWander` for lateral travel, `plumeSupply` and `upwelling` for nutrient input and lift, and `upperLayer` and `upperSupply` for the height and enrichment of the upper water.

Strong inherited tip dominance directs growth toward a main stem in lean water. Rich patches allow side branches to develop. Thick trunks trade feeding area for lower maintenance, while reinforced bases and fusions reduce current stress. Long-distance spores survive longer in the water. The observatory tracks the tallest living colony. Conditions and inherited traits determine whether any colony reaches the upper currents.

## Ocean seasons

In Deep Water, incoming nutrients rise and fall by up to 30%. Rich and lean peaks are about 6½ simulated days apart on average. Independent shifts in the prevailing current bring alternating leftward and rightward flows, with opposing peaks about 4½ days apart. The reef seed varies the timing and strength of each peak. At 1×, one day takes 24 hours of active simulation. Pausing, hiding or closing the tab stops the seasonal clock. Classic keeps its original conditions.

Seasons change the supply entering the water and the drift carrying nutrients and spores. Local tides, terrain and colonies still shape the flow. Upwellings keep their own nutrient sources through lean periods. The resulting food and flow fields drive particle motion, feeding, growth and stress. Which lineages benefit depends on their traits and positions.

Open **Observatory → Ecosystem → Ocean seasons** for up to 14 simulated days of supply and prevailing current. The dashed lines mark normal supply and zero drift. Compare incoming supply with **Mean nutrients** under Trends to see how much food remains in the water after transport and feeding.

New reefs and older saves begin at normal supply and the original rightward drift. The start time is saved with the reef. The charts reconstruct past conditions from this time, the seed and the current settings. In **src/config.js**, adjust `nutrientDays` and `currentDays` for timing, or `nutrientSwing` and `currentSwing` for strength. Set `seasons` to `false` to restore the previous Deep Water supply and drift. Changes to these settings also affect the reconstructed charts.

## Carnivorous branches

In both modes, a growing tip can pause and attach a fine filament to a nearby living branch of another colony. As energy flows, the feeding tip turns amber and the colour tapers along up to five segments. A warm pulse travels from the victim across the filament and down the predator's branch. The tint fades when feeding ends. Ordinary contact leaves the colours unchanged.

Press **U** and then **I** to see how many contacts are active. Select a colony to see its partners, the energy gained or lost per step and its inherited **Branch predation** trait.

Each predator can hold one contact for up to 45 simulated minutes. Roots and colonies with fewer than eight living nodes are protected from new contacts. A host can support up to three predators on separate branches. Each takes at most 75% of one branch's incoming energy, capped at 6% of the host's total uptake. The predator receives 55% of that energy and pays upkeep. Strong specialists also absorb up to 4.5% less food from the water.

Feeding ramps up and down over three simulated minutes at each end. A drained branch can dim and die back, or recover when conditions improve. Losing either endpoint breaks the connection. The filament provides no structural support. Tune the rates and limits in **src/config.js**. **src/predation.js** applies transfers before growth and reproduction.

## Model and tuning

- **src/config.js** holds the world dimensions, timing, resource rates, energy costs, mutation, lifespan and limits. Time advances in fixed 15-second steps. Supply, upkeep, transport, fatigue and growth intervals are per step. Use the speed controls for faster observation. Changing step length also changes those processes relative to age. Start a fresh world when changing geometry or reducing caps.
- **src/growth.js** defines 19 inherited values in [0, 1]. Tips combine heading memory, curvature, nutrient gradients, flow, vertical bias and crowding. A spatial hash limits collision checks. Tips can rest, fork, stop or reconnect. Fusions add terminal links and distribute stress without changing the parent tree. Extra thickness costs energy to build and maintain. Pigment is a neutral inherited marker.
- **src/field.js** advects and mixes food on a grid of 48 columns and 72 rows for new reefs. Older saves keep their saved row count. Both living and dead branches impede flow. Cells share food among all living surfaces in proportion to the square root of radius. The grid approximates water transport, including near the irregular floor.
- **src/model.js** manages metabolism, growth, reproduction, settlement, senescence and erosion. The initial 39 unrelated founders get staggered periods of growth with free construction in a nursery. Their ages include that head start. Later colonies pay for development from settlement onward. High reproductive effort slows growth. Longer dispersal costs more. Large or exposed structures can starve or accumulate fatal stress. Maturity begins at 1.8 hours. Actual turnover depends on conditions.
- **src/render.js** and **src/scenery.js** draw the scene. Inherited pigment determines colour, reserves and intake influence light, and the flow moves particles and bends branches visually. Motes concentrate in nutrient-rich water. Some fade near feeding branches and send a soft pulse toward the root. The grid accounts for uptake independently of frame rate. Fine filaments and tip halos are surface detail. Only the underlying segment network competes for space. Resizing changes the projection, never the simulation coordinates.
- **src/inspect.js** reports rates per step and trends sampled every 15 simulated minutes for up to four days. Genetic diversity averages the population standard deviation of each trait. Form diversity averages the spread of height fraction, scaled fork density and log size. Check these alongside surviving founder lines, generation, births, deaths and capacity pressure. Charts scale independently from zero. Parent and founder IDs survive the loss of an ancestor, but a full family tree is not retained.
- **src/app.js** handles scheduling and controls. **src/storage.js** validates version 5 snapshots and upgrades versions 1–4. Import version 4 and 5 snapshots in the matching mode. Earlier snapshots adopt the selected mode. Older reefs receive a reproducible predation trait per founder lineage without advancing their random stream. Saves include active feeding contacts, the ceiling, random stream, physical network, environmental fields, stats and history. If an older save contains material above its ceiling, the boundary moves just enough to include it. Display-only animation phases and particles restart on reload.

## Limits and assumptions

The default ceilings are 110 living colonies, 600 nodes per colony, 26,000 total nodes including skeletons, 220 spores, 135 skeletons and 1,450 drifting particles. In Deep Water the individual allowance rises with living height above 400 world units, up to 1,800 nodes. Saturated node budgets stop extension. A full spore pool delays release. Population or node limits can prevent settlement. At the skeleton count limit, the oldest unoccupied skeletons retire first. The observatory counts these forced removals and rejected settlements as capacity interventions.

The whole colony gradually dims as reserves run low, flow damage accumulates or age raises mortality risk. Feeding pulses fade with it. Replenishing reserves or recovering from damage can restore brightness. At death the afterglow begins at the colony's last brightness. These visual changes leave survival and reproduction unchanged.

**src/decay.js** also tracks branch vitality. Local shortage, low reserves and flow damage can dim tips. A healthy daughter supports the branch beneath it. Severe shortage can kill a tip in about 12 simulated minutes, while returning food can restore living tissue over about 7 minutes. Dead material stops feeding and incurring upkeep. A surviving end can sprout a new bud.

In both modes, spores settle only on open seabed. After death the glow recedes toward the root over 8 simulated minutes. Fine skeletal tips erode in roughly 20–50 minutes and the thickest trunks take about 8 hours. Decomposing tissue releases nutrients into its local water cell in proportion to the material lost. Currents carry those nutrients to nearby colonies. Adjust the amount with `nutrientReturn` in **src/config.js**.

As each segment finishes decomposing, it frees its space and leaves a faint blue-grey trace. Living branches can grow through it. Traces fade over 3 simulated hours, pause with the world and persist in saves. Tune `ghostOpacity`, `ghostHours` and `ghostSegments` in **src/config.js**. Setting `ghostHours` to zero disables the effect. At most 6,000 traces are kept, with the oldest fading out first.

If an older save contains colonies rooted on skeletons, their existing support paths persist until the last occupant and its remains have eroded. Those paths then decompose as well.

After two hours with no living colonies or drifting spores, up to ten new random founders arrive. The observatory records each recovery.

The renderer draws fine branches at canvas resolution. Branch and glow layers follow the occupied water, including fading traces and drifting spores. Between simulation steps, the renderer reuses branch geometry data and interpolates current samples for smooth sway. It caps the canvas at about 5.4 million pixels and reduces drawing frequency at high speed. The simulation yields after a frame budget and drops excess time debt under sustained overload, so accelerated rates are targets. Long-term survival, phenotype balance and performance over weeks remain observational questions.

## Short check

With a recent Node.js installation, run `node tests/smoke.js`. This exercises startup, growth, snapshot continuity, reproduction, mortality, tip recovery, seabed settlement, nutrient recycling, complete erosion and legacy attachments using a staged mature parent and a small fork. It checks seasonal supply and current reversals by sampling the field directly. It requires no packages.

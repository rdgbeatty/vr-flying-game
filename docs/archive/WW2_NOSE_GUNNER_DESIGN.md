# WWII-inspired powered nose gunner

> Archived research and design brief for the original nose station. ADR 22 records the later turret ride and horizon decisions. [Turret decision](../adr/22-ride-the-turret.md)

**Research findings and implementation design brief**  
**Project:** Cooperative seated VR aircraft game  
**Prepared:** November 27, 2026  
**Status:** Recommended design baseline; historical references researched; game implementation and headset testing pending.

## 1. Executive decision

Build a fictional, enlarged ERCO-inspired powered spherical nose station into an A-20J Havoc-inspired light attack aircraft. Later, reuse the same control system and station architecture in a B-25J Mitchell-inspired medium aircraft. The Privateer supplies the turret's visual and mechanical vocabulary; the A-20J and B-25J supply the aircraft silhouettes and the feeling of sitting in a glazed nose.

The player is a seated co-pilot in the broader gameplay sense, not a passenger looking through a remote camera. The pilot flies the aircraft; the gunner occupies a distinct station, physically grasps its controls, and independently operates the game's turret. The station should be enjoyable to inhabit even while merely flying around.

**This is not a historical reconstruction.** The compact real turret, restrictive armor, awkward entry, and demanding operating procedures are explicitly not goals. Make the invented station comfortably roomy, visually legible, and easy to use. Historical machinery is inspiration, not an excuse for bad ergonomics.

### Direction for the implementing agent

Read the existing `PLAN.md`, architecture and relevant code first. Integrate this design with the existing multiplayer, input, aircraft and rendering systems rather than introducing competing implementations. This report does not assume a particular engine, coordinate convention, network library, or current repository state. Use the conventions already present. Do not restart the game or redesign unrelated aircraft. Implement the light aircraft station first; keep the medium aircraft variant data-driven and defer its full build unless the current roadmap calls for it.

### Decision labels

- **Historical:** Supported by the identified period source or a documented surviving aircraft.
- **Interpretation:** A design lesson inferred from historical equipment, not a documented intention of its engineers.
- **Game design:** Deliberately fictional choice; suggested defaults can be changed during playtesting.

## 2. What the research establishes

| Reference | Historical finding | Adopt in the game | Deliberately change |
|---|---|---|---|
| Douglas A-20J/K | Glazed forward station for a bombardier/navigator, rather than a powered turret. [S2–S3] | Slender twin-engine airframe, bubble-like forward glazing, raised pilot cockpit behind the nose. | Replace the original nose with a fictional purpose-designed turret installation. |
| North American B-25J | Glazed bombardier compartment; surviving examples show period instruments, window framing, flexible equipment and confined access. [S4–S5] | Wider-looking greenhouse nose, twin tails, richer interior visual language. | Replace the compartment with a more refined spherical station; do not copy the original arrangement literally. |
| PB4Y-2 Privateer / ERCO 250SH-3 | The bow station combined a spherical moving enclosure, a seated operator, powered movement, a reflector sight, and paired hand controls. [S1, S6] | Rounded shell, fixed saddle surrounding the moving assembly, physical grips, central sight and mechanical presence. | More glazing below eye level, smaller visual obstructions, accessible seating and comfortable camera behavior. |
| Related ERCO waist / Martin bow designs | The period manual describes related powered turrets with a moving operator and sight. [S1] | Shared family resemblance, moving enclosure, visible separation between fixed and moving structures. | No need to build separate historical mechanisms. |
| Sperry ventral ball turret | Compact spherical enclosure with severe spatial compromises. [S7] | Strong silhouette, curved framing, distinctive mechanical character. | Reject the curled-up posture, cramped limbs and restricted view. |

### 2.1 The historically important ERCO details

The Navy's illustrated *Aircrewman's Gunnery Manual*, printed pages T-45 through T-51, is the primary reference [S1]. Its photographs show a central control panel and paired grips on a column, a sight above them, a rear entrance and adjustable seat. The operator turned and tilted with the ball; the historical installation had physical travel limits, rather than unlimited movement. A motor-driven hydraulic system supplied movement. The controls were bicycle-like in their horizontal motion, with tilting of the grips commanding vertical movement. Neutral stopped movement; the enclosure did not automatically return to its forward orientation.

**Interpretation:** The most useful historical lesson is that the sight, hands, seat and surrounding structural frame formed a coherent local environment. An operator had tangible references for orientation and a clear relationship between input and movement. This is much more interesting in VR than a floating reticle or a camera with a featureless HUD.

The ERCO design also demonstrates a tradeoff: protection and structure occupied valuable visual space, especially below the operator's sightline. The real nose station was not an unrestricted transparent observation bubble. Our fictional design should visibly acknowledge the existence of structure without reproducing the resulting blind areas.

### 2.2 Evidence and limits

The manual explicitly identifies the 250SH-3 with the PB4Y-2; other nose installations existed, so not every Privateer photo depicts the ERCO design. The official Navy photograph NH 92484 is a useful counterexample [S8]. Do not confuse a ventral Sperry ball, a teardrop waist turret or an early alternative bow turret with the ERCO 250SH.

The original A-20J reference [S2] establishes its bombardier role, not a powered nose gunner. Both proposed game aircraft are counterfactual. This report does not establish that either airframe could carry the invented station safely, nor does it attempt real aircraft modification, structural engineering or operational weapon replication.

## 3. Visual design specification

### 3.1 External silhouette

**A-20-inspired variant (first implementation):** retain the long narrow fuselage, two radial engine nacelles, conventional single tail, tricycle gear and elevated pilot cockpit. Make the new nose a compact, visibly rounded projection with a fixed metal collar smoothly blending into the existing fuselage. Preserve a tapered appearance behind the ball. The collar should look like a purpose-designed aircraft part, not an object pasted onto the nose.

**B-25-inspired variant (later):** retain the twin vertical tails, broader fuselage and distinct cockpit roof. Reuse the rounded station vocabulary but give the collar a wider fairing and a more generous-looking glazed enclosure. It should look like a successor in the same fictional aircraft family, not an identical sphere attached to a different mesh.

For both models:

- Distinguish the static collar/fairing from the moving shell using a narrow seam, change of surface finish and visible side pivot motifs.
- Place two stylized external barrels or equivalent game props toward the outer edges of the nose, leaving the central glazing visually open. Keep these decorative geometry; existing game systems own the gameplay behavior.
- Use curved glazing with relatively few slender structural bows; keep the principal viewing window wide and clear.
- Avoid sci-fi glass displays, neon accents, polished chrome, overly thick armor everywhere, and generic tank-turret silhouettes.
- The fictional shell may be somewhat oversized relative to period aircraft. Preserve recognizable aircraft proportions before pursuing numerical dimensions.
- Check neutral, sideward and downward poses in external views. Avoid visible intersections with the fuselage or floating panels. Prefer a conservative display range or hidden overlap within the collar instead of mechanically elaborate geometry.

### 3.2 Interior composition from seated eye level

The player's eye should be inside the volume, behind a small central reflector-style sight and above a low console. The horizon and surrounding world dominate the central view. The sides and lower periphery establish the physical presence of the machine.

```text
                 GUNNER EYE VIEW — CONCEPT ONLY
        .------------------------------------------.
      /    slender bows / large clear canopy         \
     /                                                \
    |                 OPEN WORLD VIEW                 |
    |         .--------------------------.            |
    |         | small reflector-style    |            |
    |         | game sight               |            |
    |         '--------------------------'            |
    |  gauges       low central panel        lamp     |
    |      [ grip L ]======[ grip R ]                 |
    |               control column                    |
    |  side housing                 side housing      |
     \          clear lower observation area         /
      '----------------------------------------------'
          knees and footrest BELOW normal view
```

This sketch is not to scale; the lower clear area can be split by the low control column. The player should be able to lean forward slightly and look down through it without leaning out of the virtual enclosure. Use the diagram to place objects, not to define an exact polygon shape.

| Zone | Required visual elements | Design intent |
|---|---|---|
| Center | Clear curved glazing, small optical-style sight | World is the focus, not a wall of instruments. |
| Low center | Two-grip yoke on a short column, small panel | Physical interaction analogous to pilot controls. |
| Lower periphery | Clear observation panes, low shell lip, footwell | A feeling of suspended flight and usable downward view. |
| Left side | Round fictional pressure/status gauge, power indicator | Mechanical character and readable state. |
| Right side | Intercom fitting, small lamp, simple status panel | Asymmetry and a believable working station. |
| Behind | Padded seatback, hatch outline, bulkhead and structural ring | An occupied machine with an apparent entry point. |
| Upper/sides | Slender ribs, fasteners and curved glazing | Stable visual reference during flight. |

### 3.3 Scale and reach

**Game design, not historical measurements:** Start with a clear internal envelope roughly 1.6–1.8 m wide, 1.5–1.8 m fore/aft and 1.5–1.8 m tall for the light station. Treat these as blockout targets, not exact spherical diameter or aircraft dimensions. The medium station can add modest side room, not move the controls out of reach. Reconcile the envelope with the exterior mesh after reviewing existing game scale. Allow invisible local camera clearance if needed, without showing obviously impossible geometry to the other player.

Use a seated calibration origin. Start the grips roughly 0.25–0.35 m apart, 0.30–0.45 m ahead of the calibrated player torso and 0.25–0.40 m below the eye. These numbers are starting values only. Provide adjustable reach, grip spacing and height; enable comfortable operation with elbows bent and upper arms relaxed. Do not require actual feet, pedals, reaching behind the seat, or crouching. Avoid forcing users to imitate the original seat posture.

The central sight is on the station, not attached to the player's head. Place it near the neutral eye line without obscuring the entire view; make it legible from a useful head-motion area and avoid requiring perfect alignment. Use the project's fictional aiming/interaction indicator rather than reproducing a period optical calibration system.

### 3.4 Materials and lighting

Use dull olive/gray-green painted metal, dark charcoal equipment boxes, warm gray or black control grips, subdued blue-gray or aircraft-colored outer metal, matte fabric seat cushions, cream markings and small warm indicator lamps. Actual museum objects vary; this is an art direction, not a historically mandated paint specification.

Use subtle scratches around frequently handled areas, paint wear near fasteners, recessed panels, rubber boots and restrained rivet detail. Glazing should have faint edge reflections, minimal tint and no full-screen grime. Make glass nearly disappear when looking through the central view, but apparent at glancing angles. Interior panels must remain readable in daylight and at night. Use baked or inexpensive lighting where supported; avoid multiple overlapping transparency layers and heavy full-resolution reflections on Quest.

## 4. VR interaction design

### 4.1 Primary control: graspable two-handed virtual yoke

Use the historical ERCO handle assembly as a visual reference (V02). Adopt a **fictional game input device** with a broad two-handed shape and two independent grab points. The rendered assembly is a rigid object, not two freely floating joysticks. The grip pose should make the player feel they have grabbed a solid mechanical control.

- A small left/right steering gesture and a small forward/back tilt express the two control axes in the game. Make both axes understandable during a noncombat tutorial, with a visible neutral indicator.
- Use comfortable limited gestures, an adjustable sensitivity and a small center dead zone. Releasing the controls must stop the requested motion rather than snap the entire enclosure forward.
- On grab, take the current comfortable controller pose as the relative input baseline. Reacquiring a grip after releasing it must never produce a sudden camera or station jump.
- With two hands attached, use a stable shared control pose, not two competing authority sources. If only one hand remains, transition smoothly to the single-hand mode or neutral, depending on user preference.
- Keep hand rendering aligned to the virtual grip while held. Avoid pulling the actual tracked head or controller poses around to simulate force feedback.
- Provide a simple optional thumbstick mode and an accessible single-handed mode. Both use the same game input interface as physical grips.

**Important separation:** implement this as a fictional VR interaction controller. It should not reproduce real hydraulic mechanisms, real weapon control circuitry, historical aiming procedures, or live-system operating instructions. Game control responsiveness should come from playtesting and the existing game simulation, not copying engineering settings from military documentation.

### 4.2 Control behavior and state

Represent gameplay intent as two normalized axes, a grip/active state, and existing game action events. Preserve current orientation when the input is idle; a separately labeled recenter function may return the fictional station to its neutral visual pose. Avoid using world-space headset orientation as the input source. Compute input relative to the calibrated station or grab reference, and ensure vehicle movement alone does not count as player input.

Suggested tuning approach:

| Parameter | Initial prototype choice |
|---|---|
| Gesture size | Small wrist/forearm movements; adjustable range |
| Neutral dead zone | Small, configurable; tune on actual controllers |
| Response | Smooth and responsive; no deliberate heavy input lag |
| Release | Immediate neutral intent, brief visual settling if appropriate |
| Tracking loss | Neutral intent, release or suspend grab; require deliberate reacquisition |
| Recenter | Explicit user action, comfort-aware transition |
| Grip placement | Calibrated seated reach; left/right hand selection |

State flow: `Idle -> Grabbed -> Active -> Idle`, with `TrackingLost` interrupting any active state. A single active controller owner should be responsible for the resulting game input. Reset transient input state on disconnect, role change and re-entry. Use the existing gameplay action mapping rather than creating duplicate action systems.

### 4.3 Physical interactions worth keeping

| Interaction | MVP behavior | Later polish |
|---|---|---|
| Control grips | Grasp/release and move the yoke | Animated mechanical boot, grip haptics |
| Power/status switch | Optional theatrical readiness toggle; station ready by default | Lamp and motor sound transition |
| Sight brightness | Simple optional knob or toggle | Persist player preference |
| Intercom | Existing voice or co-op communication | Period-style fitting and talk indicator |
| Seat calibration | Accessible recenter and reach setting | In-world adjustment handle as shortcut |

Do not require realistic startup checklists, manual loading, emergency machinery operation or oxygen procedures. Those are historical artifacts, not gameplay requirements. Decorative controls can be noninteractive if labeled or visually subdued; do not imply required actions where none exist.

## 5. Camera, moving structure and comfort

### 5.1 Recommended baseline

Separate the aircraft transform, exterior turret visual transform, seat/reference transform and XR tracked pose. The head is always independently tracked. Historical seat motion is inspiration, not a camera requirement. Meta recommends stable visual references and consistent head tracking; vehicle cockpits can help but do not eliminate visually induced motion sickness [S9].

```text
Aircraft root (existing networked vehicle)
  Fixed nose collar / airframe mesh
  Turret presentation root (replicated game orientation)
    Moving outer shell and exterior props
  Gunner station / seat reference (local comfort policy)
    Interior frame, low panel, grip assembly, sight presentation
    XR origin / independently tracked headset and hands
```

This is a conceptual ownership diagram, not a required literal hierarchy. Avoid duplicating or double-applying rotations. In a fully coupled presentation the seat and shell share the same visual transform. In comfort mode the interior frame may require a dedicated simplified mesh or a separately presented reference frame. Keep all visible geometry coherent in either mode; the camera must not appear to pass through the shell. Remote observers see one consistent exterior turret pose, independent of the local user's comfort choice.

### 5.2 Comfort profiles

| Profile | Local camera behavior | Priority |
|---|---|---|
| Comfort (initial default) | Seat remains a stable local reference, with limited or no additional turret-driven pitch of the player's frame; head tracking remains 1:1. Keep a coherent interior frame and present station orientation through visual cues. | MVP |
| Coupled | Seat, local reference and moving enclosure turn together, inspired by the historical ball. Still preserve independent tracking. | Opt-in after comfort testing |
| Enhanced comfort | Reduce peripheral optical flow during substantial artificial movement, offer simpler input and reduced effects. | Optional follow-up |

Aircraft motion itself is a separate comfort issue; the gunner should inherit the project's chosen flight comfort strategy. Do not introduce hard-coded camera shake, automatic head locking, camera recoil, horizon snaps or slow artificial smoothing of tracked head movement. If comfort mode makes the viewpoint and gameplay orientation diverge, show a clear station-relative direction cue rather than silently changing the game's control reference. Use a coherent frame as a priority over exact historical seat movement.

### 5.3 Field of view and boundary feedback

Real turrets were constrained by their enclosure and surrounding aircraft. In the game, use configurable presentation boundaries that feel physical. A stop should be communicated through the visible relationship of the collar and shell, a small status cue, and optional subtle haptics. Never use historical travel or real-world ballistic data as required game tuning. Choose comfortable movement and visual bounds through blockout, existing game constraints and playtesting. Avoid abrupt reversals or jumps at any boundary.

## 6. Audio, animation and atmosphere

- Layer a subdued mechanical motor hum beneath the existing aircraft sound. Its intensity can follow virtual control activity; fade to silence or a low idle sound when stationary.
- Add gentle startup/shutdown clicks, a muted switch sound, and short haptic feedback on grabbing or interacting. Avoid continuous buzzing in both hands.
- Animate the control column and a few visible joints so the station appears to respond to the player. Do not model actual internal power transmission; exterior seam motion and simple decorative moving elements are sufficient.
- Use a slightly different interior engine/airflow mix from the pilot's position. Keep intercom/voice intelligible. Do not turn mechanical detail into a distracting soundscape.
- Preserve readable instruments in darkness with dim illumination. Keep intense visual effects outside the near eye region; do not shake the tracked camera.

Audio and visual effects should communicate state; prioritize immediate, useful feedback before adding complex effects.

## 7. Progression: light versus medium aircraft

Use the A-20-inspired station as the basic expression of the mechanic. A later B-25-inspired variant should feel like an upgrade in physical space and refinement, not a totally different interaction vocabulary.

| Dimension | A-20-inspired light aircraft | B-25-inspired medium aircraft |
|---|---|---|
| Appearance | Compact rounded nose, modest panel, restrained ribs | Wider collar and larger glazing, more polished fit and finish |
| Seating | Roomy, simple, ergonomic | More spacious side areas and refined cushion/trim |
| Controls | Standard two-grip assembly, fallback modes | Same controls and defaults, with better visual refinement |
| Instruments | Minimal status feedback | Additional meaningful information and optional equipment |
| Experience | Direct and easy to learn | More sophisticated without extra mandatory chores |

Keep the later variant a data/configuration change wherever possible. Use shared interaction logic, calibration, networking and audio interfaces. Only meshes, layout offsets, cosmetic settings, and game-approved variant parameters should differ initially. Do not make the first aircraft intentionally miserable just to sell the upgrade. Both aircraft must meet the comfort baseline.

## 8. Implementation order and acceptance criteria

### Pass A — existing project integration and blockout

1. Inventory the current station/vehicle/input/network abstractions. Identify the smallest extension point and document it.
2. Block out the light airframe nose with fixed collar, shell, seating, clear forward/downward view and controls. Use primitive geometry initially.
3. Establish the neutral seated view and camera/hand tracking. Add recenter and reach calibration. Capture eye-level, down, side, control and exterior views.

**Gate:** The gunner can sit comfortably, look around independently, see the environment through the glazing, and reach the controls. The nose reads as an integral part of the aircraft. No major clipping or abrupt camera motion.

### Pass B — interaction and cooperative ownership

1. Connect the fictional two-axis interaction to the existing game station input abstraction. Add single-hand and thumbstick alternatives.
2. Make local interactions responsive; use the existing multiplayer authority and synchronization model. One player owns the gunner role, the other owns pilot input. Do not transmit headset pose at unnecessarily high frequency merely to animate the vehicle.
3. Apply remote presentation interpolation using the existing network conventions. Ensure rejoin, role transfer and lost tracking restore a valid neutral input state.

**Gate:** In a two-client session the pilot can fly while the gunner interacts independently, and neither role unexpectedly takes over the other. Both clients agree on exterior presentation. Releasing/regrabbing or losing tracking does not jump the viewpoint.

### Pass C — visual polish and feedback

Implement the curved canopy, period materials, grip mesh, sight presentation, low panel, mechanical seams, seat, haptics and audio. Keep the reference library nearby during modeling. Add only meaningful interactions from section 4.3.

**Gate:** The station is recognizable as a WWII-inspired machine from inside and outside. The controls have clear feedback. The central view remains uncluttered, instruments legible and the lower view useful. The player feels present in a physical enclosure.

### Pass D — headset and comfort validation

Test on the actual supported Quest/WebXR runtime. Exercise neutral flight, banking, stationary interaction, compound aircraft/station movement, tracking loss, re-grab, recenter and a network reconnection. Check both handedness options and a range of seated reaches. Keep the default comfort profile conservative until headset testing supports alternatives.

**Gate:** Target the project's supported XR refresh rate without sustained frame drops; measure on device rather than assuming desktop performance transfers. Check stereo transparency, depth, hand occlusion, input latency and the comfort of extended play. No required real-world reaching beyond seated comfort. Users can switch input and comfort options without losing their role.

### Pass E — medium aircraft variant (later)

Add the B-25-inspired exterior and interior using the same station logic. Confirm the differing geometry does not invalidate calibration, sight presentation, grip reach or multiplayer ownership. Do not create a second independent control implementation.

### Required implementation evidence

Save screenshots of neutral gunner eye level, looking downward, looking sideways, controls from above, rearward interior, and exterior front/side three-quarter views. Include one short interaction recording if practical. Document actual measured headset performance, remaining visual compromises, and differences from this baseline. Update `PLAN.md` with progress and unresolved decisions.

## 9. Curated image and video reference library

**Read this section during asset creation.** Links below are reference material, not a license to copy third-party models or textures. Historical illustrations and modern museum photographs are distinct evidence types. Direct links were opened or surfaced as images during research; some gallery pages may rate-limit automated access. Use source pages as fallbacks. No third-party images are bundled into this document.

### A. Primary ERCO references — highest priority

**V01 — Original ERCO illustration (period manual, T-45).** Study the spherical shell, solid lower half, curved framing, side saddle and base. The game should retain its recognizable outline but open up the lower view.

![Original ERCO turret illustration](https://www.ibiblio.org/hyperwar/USN/ref/AirGunnery/imgTurrets2/pT45-1.jpg)

[Direct image](https://www.ibiblio.org/hyperwar/USN/ref/AirGunnery/imgTurrets2/pT45-1.jpg) · [Source chapter](https://www.ibiblio.org/hyperwar/USN/ref/AirGunnery/TURRETS2.html)

**V02 — Control panel and paired grips (T-48).** The single most valuable image for the VR control assembly. Notice the grips flanking the column, compact black panel directly above them, and structural members behind. Use the silhouette and arrangement, not the real labels or mechanisms.

![ERCO paired grips and panel](https://www.ibiblio.org/hyperwar/USN/ref/AirGunnery/imgTurrets2/pT48-3.jpg)

[Direct image](https://www.ibiblio.org/hyperwar/USN/ref/AirGunnery/imgTurrets2/pT48-3.jpg) · [Source chapter](https://www.ibiblio.org/hyperwar/USN/ref/AirGunnery/TURRETS2.html)

**V03 — Forward sight and window (T-51).** Closest period illustration here to a frontal operator perspective. Note how the compact sight occupies the center against the face window, with the panel below. Our game should increase the clear peripheral view and eye relief.

![ERCO sight and forward window](https://www.ibiblio.org/hyperwar/USN/ref/AirGunnery/imgTurrets2/pT51-3.jpg)

[Direct image](https://www.ibiblio.org/hyperwar/USN/ref/AirGunnery/imgTurrets2/pT51-3.jpg)

**V04 — Entry and seat arrangement (T-48).** Evidence of the original compartment's awkward ergonomics. Do not reproduce the entry motion; use a normal seated player origin and a visual rear hatch.

[Entry photograph](https://www.ibiblio.org/hyperwar/USN/ref/AirGunnery/imgTurrets2/pT48-1.jpg) · [Seat detail](https://www.ibiblio.org/hyperwar/USN/ref/AirGunnery/imgTurrets2/pT48-2.jpg)

**V05 — Side equipment and local detail (T-50).** Useful for period-style knobs, housings and visual texture. Use as cosmetic inspiration only.

[Direct photograph](https://www.ibiblio.org/hyperwar/USN/ref/AirGunnery/imgTurrets2/pT50-1.jpg)

**V06 — Surviving ERCO turret (modern Pensacola museum photograph, Steve's Preserving our History collection).** Excellent color exterior reference: dark blue shell, slender metal glazing bars, transparent upper section, visible green interior and side pivot outline.

[Direct photograph](https://447bg.org/museum/wp-content/gallery/erco-ball-turret-nas-pensacola-2024-09-25/ERCO-Ball-Turret-NAS-Pensacola-2024-09-25-8178.jpg) · [Gallery](https://447bg.org/equipment-misc/erco-ball-turret/) · [Official museum exhibit](https://www.history.navy.mil/content/history/museums/nnam/explore/exhibits/permanent-exhibits/west-wing/erco-ball-turret.html)

**V07 — Museum turret close-up (Matt Riesmeyer, Modelbouw Leuven).** Study the prominent central window frame, painted equipment housings, fasteners and the contrast between painted exterior and muted interior. This is a restoration/display photograph, not a wartime color standard.

[Direct photograph](https://www.modelbouwleuven.com/uploads/1/2/3/1/123151528/erco-ball-turret-003.jpg) · [Full walkaround](https://www.modelbouwleuven.com/erco-ball-turret.html) · [Alternate Wikimedia photo](https://commons.wikimedia.org/wiki/File:Erco-Ball-Turret.jpg)

### B. Privateer exterior integration

**V08 — Privateer in flight, Navy photograph.** Study how the large fuselage transitions into the nose and compare cockpit height with the turret. Check the exact nose type in the image before using it for detail.

[1945 side-view image and metadata](https://commons.wikimedia.org/wiki/File:PB4Y-2_Privateer_in_flight_1945_side_view.jpg) · [Historical photo collection](https://commons.wikimedia.org/wiki/Category:Consolidated_PB4Y-2_Privateer)

**V09 — Restored Privateers.** Useful for multiple viewing angles and the aircraft's structural scale. Some surviving examples were fire bombers and have altered or restored noses.

[Multi-aircraft photo gallery](https://447bg.org/ww2-planes/ww2-usa/privateer/) · [Yanks Air Museum](https://yanksair.org/exhibition/consolidated-pb4y-2-privateer/) · [Historical gallery](https://www.worldwarphotos.info/gallery/usa/aircrafts-2-3/pb4y/)

### C. A-20J light-aircraft exterior

**V10 — The Real McCoy, actual A-20J in flight (USAF photo).** Primary airframe silhouette reference. The official caption confirms the glass nose and its bombardier purpose; the page identifies the photograph as public domain. Use the page's full-size image.

[Official photo page](https://www.142wg.ang.af.mil/News/Photos/igphoto/2001546353/)

**V11 — 410th Bomb Group A-20J, ground three-quarter view (Jack Cook collection via Warbirds Resource Group).** Shows fuselage width relative to the engines and the shape of the original nose.

[Direct photograph](https://www.warbirdsresourcegroup.org/URG/images/a20-WRG-0000133.jpg) · [Nose side close-up, Source of Annoyance](https://www.warbirdsresourcegroup.org/URG/images/a20-WRG-0000135.jpg) · [Gallery](https://www.warbirdsresourcegroup.org/URG/a20havoc_gallery.html)

**V12 — Timmy II and comparison models (416th Bomb Group association).** Compare A-20J and other A-20 variants. Useful for preserving the family identity while inventing a new nose.

[Photographs and variant captions](https://416th.com/Aircraft/A-20_416th_Models.html)

### D. B-25J medium-aircraft exterior and nose interior

**V13 — Heavenly Body, restored B-25J, official 1992 photograph.** The curved nose, framed panes and upper cockpit relationship are particularly clear. This is a modern restored aircraft in a historical commemoration, not an original 1942 configuration.

[Direct image](https://cdn10.picryl.com/photo/1992/04/21/a-close-up-view-of-the-nose-of-the-restored-world-war-ii-b-25-mitchell-bomber-f60c02-1600.jpg) · [Archive record](https://nara.getarchive.net/media/a-close-up-view-of-the-nose-of-the-restored-world-war-ii-b-25-mitchell-bomber-f60c02) · [Head-on nose image](https://cdn10.picryl.com/photo/1992/04/21/a-close-up-view-of-the-nose-of-the-restored-world-war-ii-b-25-mitchell-bomber-19c160-1024.jpg)

**V14 — B-25J nose equipment, Randall Malmstrom, aircraft 44-30254.** Three direct photos show period instrument shapes, wiring, interior finish and curvature of the greenhouse. Use the color and spatial cues; simplify the crowded equipment into low side housings.

[Inside station and panel](https://randallmalmstrom.wordpress.com/wp-content/uploads/2020/05/img_9674-1.jpg) · [Glazing and interior from outside](https://randallmalmstrom.wordpress.com/wp-content/uploads/2020/05/img_9675-1.jpg) · [Nose framing detail](https://randallmalmstrom.wordpress.com/wp-content/uploads/2020/05/img_9678-1.jpg) · [Full article and photo gallery](https://randallmalmstrom.wordpress.com/2020/05/24/north-american-b-25j-25-27-nc-mitchell-s-n-44-30254/)

**V15 — Heavenly Body photo essay.** Includes overall exterior, forward interior, left-side bombardier controls and nose glazing. This is a useful secondary source for materials and period visual language.

[Vintage Aviation News photo essay](https://vintageaviationnews.com/warbird-articles/randys-warbird-profiles-north-american-b-25j-25-nc-mitchell-44-30748.html) · [IPMS detailed walkaround (intermittent access)](https://www.ipmsstockholm.se/home/north-american-b-25j-in-detail/)

### E. First-person flight perspective — highest priority for camera artists

**V16 — Inside the nose of a B-25 (Flying Heritage & Combat Armor Museum).** This is real footage from a glazed nose, not an ERCO turret. Study the apparent nearness of the glass, horizon changes, downward view, passing scenery and visible structure. It is more useful for spatial perception than another exterior photo.

[Watch nose-view video](https://www.youtube.com/watch?v=yYatE1kANQA) · [Alternate B-25 nose-view flight video](https://www.youtube.com/watch?v=d9ZlFZStNK0)

Video titles/descriptions were verified; the footage itself was not frame-by-frame reviewed. Do not claim the videos depict an ERCO interior.

### F. Supporting turret references

**V17 — Emerson A-15 nose turret restoration photographs.** An alternative period turret, not an ERCO. Useful for controls, sight housing and seat details from close angles.

[Hangar Thirteen restoration article](https://hangarthirteen.org/a-visit-to-fred-bieser/)

**V18 — Sperry ball turret.** Study visual character, spherical enclosure and historical limitations, rather than importing its posture or control system.

[Warbirds Resource Group illustrated reference](https://www.warbirdsresourcegroup.org/URG/b17fortress_sperry_ball_turret.html) · [Smithsonian collection](https://www.si.edu/es/object/turret-ball-sperry-13-b-24%3Anasm_A19800413000)

## 10. Source register and remaining uncertainties

| ID | Source | Evidence and status |
|---|---|---|
| S1 | [U.S. Navy, Aircrewman's Gunnery Manual, Power Turrets Continued (2)](https://www.ibiblio.org/hyperwar/USN/ref/AirGunnery/TURRETS2.html), printed T-45–51 | Primary historical source. Text and key photographs opened and inspected. |
| S2 | [142nd Wing, Remembering Thad C. Williams](https://www.142wg.ang.af.mil/News/Photos/igphoto/2001546353/) | Official photo caption identifying the A-20J glazed nose purpose; opened. |
| S3 | [416th Bomb Group, A-20 Model Types](https://416th.com/Aircraft/A-20_416th_Models.html) | Aircraft variant descriptions and archive photos; opened. |
| S4 | [Randall Malmstrom, B-25J 44-30254](https://randallmalmstrom.wordpress.com/2020/05/24/north-american-b-25j-25-27-nc-mitchell-s-n-44-30254/) | Modern photographic documentation; selected photos opened. |
| S5 | [Vintage Aviation News, B-25J 44-30748](https://vintageaviationnews.com/warbird-articles/randys-warbird-profiles-north-american-b-25j-25-nc-mitchell-44-30748.html) | Modern photo essay; article and captions opened. |
| S6 | [National Naval Aviation Museum, ERCO Ball Turret](https://www.history.navy.mil/content/history/museums/nnam/explore/exhibits/permanent-exhibits/west-wing/erco-ball-turret.html) | Official museum exhibit; indexed description available, direct page returned a temporary error. S1 independently supports core findings. |
| S7 | [Warbirds Resource Group, Sperry Ball Turret](https://www.warbirdsresourcegroup.org/URG/b17fortress_sperry_ball_turret.html) | Secondary illustrated reference; indexed content available. |
| S8 | [Naval History and Heritage Command, NH 92484](https://www.history.navy.mil/our-collections/photography/numerical-list-of-images/nhhc-series/nh-series/NH-92000/NH-92484.html) | Official photo caption identifies a different early Privateer nose turret. |
| S9 | [Meta VR comfort guidance](https://developers.meta.com/vr/design/comfort/) and [locomotion comfort and usability](https://developers.meta.com/vr/design/locomotion-comfort-usability/) | Developer guidance for stable visual references, head tracking, optical flow and performance. |

Additional archival lead: [PB4Y-2 flight manual](https://www.aahs-online.org/resources/e-library/fm/PB4Y-2-Privateer-Flight-Manual.pdf), Figure 6. Identified in search, but its illustration was not independently inspected for this report; it is not relied on for the recommendations. The HTML Navy manual is sufficient for the initial art and interaction implementation.

**Remaining uncertainties:** No verified complete panoramic ERCO gunner-eye view was located. V02–V03 provide authentic near-frontal equipment perspectives; V14–V16 provide complementary glazed-nose context. The proposed interior is intentionally an original synthesis, not a reconstruction. Exact comfort response, reach dimensions, visual movement range, sight placement and performance remain untested; validate them on headset. Repository code was not inspected, so names and hierarchy above are conceptual. Some third-party galleries may become unavailable; use alternate references and retain attribution when locally archiving material you have permission to store. Modern photographs remain subject to their respective licenses. Period U.S. government works are generally public domain in the U.S., but check individual archive notes before redistribution.

## 11. Definition of done

The successful implementation is a recognizable fictional WWII-era aircraft with a believable, comfortable, powered nose station; the gunner sees the world through curved glazing, physically operates a distinctive control assembly and shares the aircraft with a pilot. Head tracking is independent, accessible controls are available, the station feels coherent in motion, and the game's existing multiplayer and aircraft architecture remain intact. Historical aesthetics enhance enjoyment rather than restricting it.

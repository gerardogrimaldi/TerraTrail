# TerraTrail — what the look should be (read this before touching the art)

Notes from the owner's feedback, so anyone working on the visuals knows the target.

## What the owner wants

- **Cute, wholesome, polished 3D.** Think high-end mobile game: toy-like, soft, shiny, colorful. Not flat, not "programmer art".
- **Mobile first.** It must look great and run smoothly on a phone in portrait.
- **Own style.** The owner loves Paper.io 2's look and keeps pointing at it as the quality bar.
  We do NOT copy it (no copying its name, characters, art or exact look). We hit the same level of polish in our own style.
- Feedback so far, in order:
  1. Flat 2D was rejected ("not even 3d"). → moved to Three.js.
  2. Jagged territory edges were "awful". → smooth outlines (marching squares on a blurred field), real 3D slabs.
  3. Colors looked dull/muddy, shapes blobby/cheap, trails clipped through bodies, camera felt off. → brighter palette, toon outlines, trails under characters, wider camera.
  4. Characters should be different: "a little of everything". → cast of 8: cat, frog, bunny, penguin, donut, rice ball, robot, paint pot. Player picks one.
  5. Trails looked "crappy" next to the reference. → smooth path sampled from real movement, rounded tube.
  6. Trail must fade out of the character: soft white, see-through glow right behind it, fading into the trail color, with sparkles.
  7. Names bigger and bolder (deep player color, thick white outline).
  8. Claimed land was boring. → each character stamps its pattern on its land (paws, lily pads, carrots, snowflakes, sprinkles, rice, bolts, paint splats).
  9. Hitting the coast should not kill you: you slide along it (wall running).

## Reference studied: brickflag.dummerspast39.chatgpt.site (looked at 2026-12-07)

The owner wants this level of 3D quality. How it is made (from its JS bundle):

- **Three.js r187 + Vite.** Same tools as ours. No Babylon/PlayCanvas, no React, no physics engine.
- **No model files** (.glb/.gltf). Everything is built in code by a brick builder: studs, small bevels on every edge (bevel 0.022), slight random jitter so pieces aren't identical.
- What makes it look premium:
  - **PBR plastic materials** (MeshStandardMaterial plus a custom shader chunk "brick-pbr": gloss, wear/scuff texture, extra rim/edge highlights on bevels and stud rims).
  - **Image-based lighting (environment map)**: gives reflections and bright edges.
  - **Real soft shadows** (shadowMap, PCFSoftShadowMap).
  - **ACES filmic tone mapping**: rich, cinematic colors.
  - **InstancedMesh**: thousands of repeated pieces in a few draw calls, which keeps it fast on phones.

## Plan to reach that quality in TerraTrail (one step at a time, check speed on phone)

1. DONE (2026-12-07) Materials + lighting: characters are MeshPhysicalMaterial plastic with clear coat; RoomEnvironment via PMREM (intensity 0.45). ACES made the cream ground grey and saturated land muddy, so we use **NeutralToneMapping** (exposure 1.0). Land tops get a self-glow (emissiveMap = pattern, 0.55) so they stay candy-bright.
2. DONE (2026-12-07) Real soft shadows (PCFSoft, 2048 map, shadow box follows the camera) from characters, trees and land slabs. Character blob shadows and the painted territory shadow are off. Trails keep their fake shadow strip. Previous toon look is tagged `look-toon-v1` if we need to go back.
3. Rounded/beveled edges: DONE for conquered land (2026-12-07): top edge curves down with a 0.2 bevel, contour pulled in along the field gradient, rim lighter than the land color (dark rim looked like an outline). Then (owner: "bad, unpolished and dark"): pulling the top in caused torn spikes, so the bevel now grows outward from the outline; sides use the land color slightly deeper (no muddy plum); land top is matte (roughness 0.9, low env reflection) so it doesn't look dusty. Characters still to do.
4. Optional, only if the phone keeps up: light ambient occlusion or bloom on the glow.

## Round 2 feedback (2026-12-07): "water is awful, terrain is bad, land border should be brighter and fancier, not darker"

- Water: custom shader in src/scenery.ts. Coast distance field (padded grid) drives depth color (lagoon turquoise to deep blue), waves rolling toward the shore, white foam at the coast, fine caustic shimmer, small round twinkling glints. Big caustics and square sparkles looked bad.
- Ground: painted meadow texture per level (soft green patches, grass strokes, sandy beach along the coast). The checkerboard is gone.
- Land border: **never let the edge pick up environment reflections** (clear coat and PBR made it a black or grey metal rim). The edge is MeshBasic with painted colors: lighter land color at the base, near-white glossy rim at the top.

## Things to keep

- Smooth territory outlines, character land patterns, glowing trail fade, sparkles, buddy picker, big outlined names.
- Dev server only when the owner says "on" (port 5180).

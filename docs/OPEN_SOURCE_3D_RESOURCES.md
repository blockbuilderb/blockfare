# Open-Source 3D Resources for Blockfare (Terrain, Characters & Weapons)

Curated list of permissive (**MIT / CC0**) GitHub repositories and Three.js-compatible asset pipelines researched for **Blockfare**'s pure Three.js ESM architecture.

---

## 1. Procedural Terrain Generation & Spatial Acceleration

| Repository | License | Highlights & Fit for Blockfare |
| :--- | :--- | :--- |
| **`bigbigbig2/threeErosion`** | MIT / Open | Pipe-model hydraulic erosion, thermal landslide simulation, sediment transport, domain warping, and terracing in Three.js. Ideal inspiration for running a fast heightfield erosion pass at map load (masked around flat graded FOB/runway pads). |
| **`godfengliang/terrainforge`** | MIT | Pure JS Three.js fBm terrain generator with slope/height biome presets (Mountains, Islands, Plains, Canyon, Tundra, Desert) and `InstancedMesh` foliage scattering. |
| **`IceCreamYou/THREE.Terrain`** | MIT | Classic Three.js procedural terrain engine with heightmap filters, slope-aware material/vertex blending, and elevation/slope-filtered object scattering. |
| **`ZyFou/ProceduralTerrains`** | MIT / Open | GPU shader-driven procedural heightmaps, normals, biome splatting, and `.glb` terrain export. |
| **`gkjohnson/three-mesh-bvh`** | MIT | High-performance Bounding Volume Hierarchy for Three.js — accelerates raycasting and capsule collision on complex terrain and structures by 10–50×. |

---

## 2. Character & Soldier Modeling / Animation

| Repository / Asset Pack | License | Highlights & Fit for Blockfare |
| :--- | :--- | :--- |
| **`mrdoob/three.js` (`examples/models/gltf/Soldier.glb`)** | MIT (sample) | Pre-rigged 3D soldier `.glb` with skeletal `AnimationMixer` clips (`Idle`, `Walk`, `Run`) — reference standard for Three.js skinned characters. |
| **Quaternius Low-Poly Character Packs** (via **`holynova/tuber-survivors`**) | **CC0** | Public-domain low-poly rigged `.glb` characters with lightweight vertex budgets suitable for WebGL. |
| **`Touhid-HZ/shooter-asset-library`** | **CC0** | Curated GitHub library of 3,300+ CC0 3D shooter assets (characters, props, barricades, military gear) compatible with Three.js / WebGL. |

> **Performance Note for 250–500 AI Soldiers**: Part-based procedural soldiers remain significantly faster than running 500 independent `THREE.AnimationMixer` skinned skeletons per frame, so Blockfare enhances procedural soldier silhouettes (FAST helmet rails, NVG shrouds, contoured plate carriers, knee pads) while supporting optional `.glb` overrides.

---

## 3. Gun / Weapon Modeling

| Repository / Asset Pack | License | Highlights & Fit for Blockfare |
| :--- | :--- | :--- |
| **Quaternius `50+ LowPoly Guns` / `Modular Gun Pack`** (mirrored in **`holynova/tuber-survivors`**) | **CC0** | Public-domain `.glb` firearms (ARs, SMGs, snipers, shotguns, pistols) with clean low-poly silhouettes ready for `GLTFLoader`. |
| **`KenneyNL/Starter-Kit-FPS`** | **CC0** | Official Kenney FPS kit bundling CC0 `.glb` weapons, sights, and audio usable directly in Three.js. |
| **`lucas-martinic/polyfork-catalog`** | Open | GitHub-backed `.glb` asset catalog tailored for Three.js web performance. |
| **`mshumer/Claude-of-Duty`** / **`rushindrasinha/operation-blackout`** / **`StarKnightt/operation-ironhold`** | Open | Pure-Three.js procedural FPS weapon & viewmodel reference repositories (zero external art assets). |
| **Syntaxes of Play — Low Poly Firearms Pack** (Itch.io) | **CC0** | 10 classic firearms (M1911, MP5, AKM, SVD, M1 Garand, etc.) in public domain, convertible to `.glb`. |

---

## Integration Roadmap in Blockfare

1. **Hydraulic/Thermal Terrain Erosion + Slope Rock Blending** (`src/world/TerrainGenerator.js`):
   - Apply a deterministic thermal + hydraulic erosion pass to the terrain heightmap grid (preserving flat graded pads, runways, bridges, and riverbeds), plus slope-based cliff-rock vertex shading.
2. **Drop-In `.glb` Asset Pipeline** (`src/models/gltf-asset-loader.js`):
   - Lightweight binary glTF 2.0 (`.glb`) loader hook with caching and automatic procedural fallback so any CC0 `.glb` dropped into `assets/models/weapons/<weaponId>.glb` seamlessly replaces the base receiver while keeping Blockfare's 3D optics, lasers, muzzle flashes, and 1P arms attached.
3. **Sculpted Procedural Weapons & Soldiers** (`src/models/weapon-model.js`, `src/models/soldier-model.js`):
   - Chamfered receivers, M-LOK / Picatinny handguard rail ribs, recessed ejection port + brass deflector, and tactical FAST helmet side rails / NVG shrouds.

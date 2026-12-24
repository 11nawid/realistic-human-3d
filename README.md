# Realistic Human 3D

A browser-based experiment in building a believable, interactive digital human. The idea is simple: instead of showing a static model, give the character eyes that follow you, skin that responds to movement, hair made of individual strands, and a body that shares the same living face.

This is a work in progress. I am building it piece by piece, starting with the anatomy of the eye and face, then extending the same renderer to the full character.

## Preview

<p align="center">
  <img src="docs/previews/portrait.png" alt="Live portrait in the browser" width="48%">
  <img src="docs/previews/full-body.png" alt="Articulated full body in the browser" width="38%">
</p>

Both previews are actual application renders, not concept images.

## What's inside

- **Live portrait:** procedural eyes, iris pigment, eyelids, brows, lips, teeth, jaw motion, skin texture and strand-based hair.
- **One character, two views:** switch between the detailed head and the articulated body without swapping in a different face.
- **Interactive anatomy:** cursor-driven gaze, facial contact in portrait view, body poses, hand gestures and joint controls.
- **Clothing:** patterned cotton and denim, skinned garment surfaces, neural cloth simulation through NeDO, and an outer-layer contact constraint.
- **Rendering:** custom WebGL shaders, Three.js, React and TypeScript, with lower-cost fallbacks for compatible hardware.

## Run it locally

Use Node.js 22.12 or a later supported version.

```sh
git clone https://github.com/11nawid/realistic-human-3d.git
cd realistic-human-3d
npm ci
npm run dev
```

Open the local address Vite prints. Use **Head** or **Body** at the top to change views. In head mode, move the cursor around the face; use orbit mode to inspect it from different angles. In body mode, try the pose and garment controls.

```sh
npm run lint
npm test
npm run build
```

## Project layout

| Directory | Purpose |
| --- | --- |
| `src/artworks/renderers/head/` | Portrait, facial motion, skin, eyes and hair |
| `src/figure/human/` | Anatomical body, garments and contact simulation |
| `src/figure/core/` | Skeletal rig, shared head integration and material setup |
| `src/scene/` | Body viewer and interaction |
| `tests/` | Geometry, anatomy and simulation regression tests |

## A few things still being worked on

This is not a scanned human or a finished production character. Lighting, proportions, hair behavior and cloth contact need continued visual testing, especially in extreme poses. NeDO can use a WebGPU path for the hanging fabric and a CPU worker for fitted garment regions; performance depends on the browser and GPU.

## Credits

The body uses adapted CC0 anatomical assets from [MakeHuman](https://github.com/makehumancommunity/makehuman). Cloth simulation uses [NeDO](https://github.com/zhojyu/nedo) and [NeDO-Web-Sim](https://github.com/scottstts/NeDO-Web-Sim). See [the body implementation notes](src/figure/human/README.md) for details and source attribution. Third-party assets and libraries retain their respective licenses.

## Realism engineering audit

See [the comparison and verification record](docs/audit/REALISM-AUDIT.md) for the current visual evidence, root causes, tests and remaining limitations.

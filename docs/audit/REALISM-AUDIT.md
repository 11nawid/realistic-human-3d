# Human realism and garment validation

This is a work-in-progress engineering audit, not a claim of photographic
accuracy. The existing character's fitted head, underlying CC0 anatomical
body and wardrobe design are preserved. Changes were developed in an
isolated cloud checkout of the existing repository, including the previously
uncommitted performance pass.

## Evidence: first clothing comparison

| Baseline | First connected-garment trial |
| --- | --- |
| ![Baseline from cloud browser](before-front.png) | ![Intermediate trial from cloud browser](garment-trial-front.png) |

[Baseline side view](before-side.png). All three images are browser
screenshots of the real application with the same neutral camera and studio
lighting; the trial predates later neck, nail and interaction changes.

The baseline browser rendered successfully, but the diagnostic image element
did not become observable within the 120-second automation timeout. The
fallback screenshots above were captured from the actual displayed canvas.
The cloud test used a software graphics adapter; this is not a benchmark
of a physical GPU.

## Reference research

- [Nishat Linen, embroidered tunic with denim, front and side photograph](https://www.nishatlinenuae.com/blogs/news/discover-the-new-winter-collection-for-online-dress-shopping-in-the-uae):
  the tunic hangs from the shoulders with room through the waist; the trousers
  have distinct leg silhouettes and flatter hems. Compared to the baseline,
  our cotton originally copied the chest and waist too closely, and the
  lower back ballooned abruptly. Reference images are not included in the repo.
- [OpenStax, pectoral girdle and upper-limb muscles](https://openstax.org/books/anatomy-and-physiology-2e/pages/11-5-muscles-of-the-pectoral-girdle-and-upper-limbs):
  clavicle, scapula and humeral landmarks guide the shoulder and cervical
  connection; preserve the bone attachment and original neck proportions.
- [OpenStax, upper limb](https://openstax.org/books/anatomy-and-physiology-2e/pages/8-2-bones-of-the-upper-limb)
  and [lower limb](https://openstax.org/books/anatomy-and-physiology-2e/pages/8-4-bones-of-the-lower-limb):
  verify articulated digits, ankle structure and the foot arches against the
  existing anatomical source; no wholesale replacement or arbitrary scaling.
- [RadiologyExpert, normal hand anatomy photographs](https://www.radiology.expert/en/modules/xhand/hand-normal-anatomy/):
  nail bed and joint landmarks, dorsal and palmar anatomy.
- [NeDO upstream implementation](https://github.com/zhojyu/nedo) and
  [NeDO-Web-Sim API](https://github.com/scottstts/NeDO-Web-Sim):
  supported self-contact, per-material presets, analytic colliders, pinned
  targets, worker initialization and asynchronous readback. Verify against
  installed package API rather than assuming a capability.
- [Three.js BufferGeometry](https://threejs.org/docs/pages/BufferGeometry.html):
  shared indexed surfaces and normals, fixed bind-space fabric coordinates.

## Issue tracker

| Problem and expectation | Verified technical cause and change | Status |
| --- | --- | --- |
| Jeans crotch and leg continuity; distinct hanging legs | Capped pelvis intersected two tubes; new garment uses existing connected anatomical pants surface, one component with waistband and two hems. | Front trial visually improved; full pose contact unverified. |
| Floating rear fabric, embossed cotton chest | Lower panel used a fixed oversized ellipse, upper copied skin. Tailor measured torso contours, let the panel drop from its actual waist, and constrain to posed denim. | Front trial improved; final side/rear still require visual verification. |
| Conflicting cloth updates | Legacy grid solver and shell solver wrote the same jeans coordinates. The new connected jeans have one deformation owner, material-specific NeDO bodies, torso/leg proxies, and inverse blended skin-space correction. | Technical tests pass; live moving-pose regression still required. |
| Coarse cloth mesh defects | Voxel clustering merged nearby geometry and produced non-manifold edges and inconsistent winding. Topology-safe edge contraction preserves seams and opening loops. | Geometry tests pass. |
| Neck band | Measured source rim about 131 mm versus portrait rim about 100 mm. Spread part of the transition into the native neck and match seam material attributes without scaling/replacing the head. | Final neck-close-up required. |
| Body facial contacts | Previous adapter forwarded gaze but not pointer hits/pulses. Map rays against actual head triangles to original face coordinates, forward contact/pulses to the existing portrait renderer. | Implemented; live nose/skin/eye gesture regression still required. |
| Toenail placement and resting hand | Previous guessed toe nails were offset from measured distal lobes. Fit actual skin intersections; refine standing finger cascade. | Geometry-based fix; close-up visual review required. |
| Full-body latency | Prior laptop measurements showed facial reconstruction dominated the frame; preserve local optimizations and schedule shader compilation asynchronously. Enable worker WebGPU when available with actual CPU NeDO fallback. | Build passes; same-device before/after FPS and extended movement still required. |
| Skin pore detail, muscle definition, light variation, posture and foot arches | Existing original shader and CC0 anatomical source remain in place; no validated replacement or arbitrary retuning. | Further comparison and improvement needed. |

## Technical verification

The first connected denim audit measured **1,451 vertices, 2,794 triangles,
one connected component, three closed boundary loops, no non-manifold
edges, degenerate triangles or inconsistent winding**. The upper garment
retains **four closed openings** with an actual 91-vertex waist boundary.

The original coarse sampler yielded two non-manifold edges on cotton and
two inconsistent edges on denim. The topology-preserving edge-contraction
tests checked both real garment surfaces and their attachment classifications.

An actual small shared NeDO CPU world with cotton, denim, self-contact and
a moving analytic sphere passed. A further actual coarse garment test
simulated 325 cotton + 203 denim nodes for three moving-pin steps, with
finite positions and bounded displacement. On this contended software-only
cloud computer it measured about 2.4 seconds per CPU step (not real-time).
The worker GPU route has been implemented but is not yet verified on
hardware. The CPU path remains an explicitly bounded fallback.

Do not infer collision-free extreme poses, photorealism or 60 FPS from
geometry tests. Those acceptance criteria remain open until measured and
visually reviewed under comparable conditions.

### Latest test results

- Production build and TypeScript lint passed after the integrated changes.
- Full project regression run: 148 of 149 passed. The only failure exposed
  a pre-existing isolated-finger forearm activation problem (averaging all
  digits masked one strongly active finger). Fixed the calculation to combine
  ensemble load and peak compartment activation; all 17 collision/kinematics
  tests passed on rerun. The final complete post-fix cloud regression
  completed on 2026-12-25: **151/151 passed**, zero failures or skips
  (179.52 seconds).
- Latest six targeted cloth tests passed. The latest actual shared world
  had 323 cotton / 202 denim vertices and took approximately 3.0 seconds
  per CPU step while the cloud renderer was active. Do not treat this as
  the laptop's frame rate.
- Bundled CPU-worker smoke test: 72 vertices, moving pinned targets, finite
  initial and updated output; 710 ms for initialization plus test steps.
- The software cloud browser displayed the intermediate front trial with
  original portrait GPU renderer and no console errors. Subsequent side and
  isolated-part rendering was intermittently blocked by screenshot and DOM
  timeouts. Final extreme-pose contact, face picking, 60 FPS, rear view,
  alternate lighting, and hand/foot closeups are **not accepted** yet.

### Remaining visual and hardware acceptance checks

1. Capture the final side/rear and isolated hand/foot views and compare
   exact same angles, including the new neck transition and fitted nails.
2. Exercise the actual Body-mode face pointer, nostril probe, and release/
   cancellation controls against the Head mode.
3. Measure back-to-back live startup, mode-switch latency, idle and motion
   frame timing on the same hardware, and observe solver backend and
   garment contact through walking, waving and cloth dragging. The cloud
   renderer used SwiftShader and repeatedly timed out, so it cannot certify
   hardware performance or those interactions.
4. Review remaining visible issues from soft tissue, lighting, and garment
   motion; the final automated regression suite has passed.

No third-party reference photographs are committed; only actual application
screenshots appear in this audit.

# Anatomical character body

The segmented imported mannequin is no longer constructed. The new body uses a
custom-retargeted adult MakeHuman base (CC0 data) with the head removed. No MakeHuman
face, eyes, teeth, or hair are visible. The original live portrait draws directly
into the same WebGL framebuffer as the body, with the original eye and hair
shaders, refraction and shadow pass. The cervical opening shares the exact same 104 vertex IDs as the native portrait neck. Body skin and head share a single indexed surface and original portrait shading.

## Sources and licenses

* MakeHuman base mesh, adult female morph targets, default skeleton and default
  weights: https://github.com/makehumancommunity/makehuman (CC0 assets; see upstream
  LICENSE.md; source code not included). Copyright before CC0 dedication:
  Data Collection AB, Joel Palmius, Jonas Hauquier. Asset transformation script:
  scripts/build_real_human.py.
* NeDO: https://github.com/zhojyu/nedo (Apache-2.0).
* Browser solver: https://github.com/scottstts/NeDO-Web-Sim, npm nedo-web-sim 0.7.0
  (Apache-2.0). The 2026-12-05 weights are packaged by this dependency.
  The kurti hem is simulated using NeDO and sewn into the same continuous fabric mesh as its fitted upper. GPU solver is loaded only for dynamic cloth. On incompatible adapters, a
  bounded position-based simulation remains available.
* Reference garment recreated as a maroon patterned cotton kurti and blue wide-leg
  jeans from the supplied reference photograph. All pattern materials are local.

The body is custom fitted, not a photogrammetry scan. Original portrait identity
and user controls remain unchanged. Check pose, binding, cloth and neckline at
front and profile before judging photographic fidelity.

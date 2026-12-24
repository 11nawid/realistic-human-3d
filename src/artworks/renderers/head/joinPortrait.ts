import { headStrides as S } from './geometry.ts';
import type { RenderMesh } from './features.ts';
import { sewBust } from './sewBust.ts';
import { bodyVellus } from './scalp/bodyVellus.ts';

type BustGeometry = { vertices: Float32Array; indices: Uint32Array; columns: number; rows: number };

// The interactive head remains unchanged. The visible bust substitutes
// its lower shell and shares its original perimeter vertices.
export function joinPortrait(head: RenderMesh, bust: BustGeometry) {
  const skin = sewBust(head, bust);
  const initial = new Float32Array(skin.vertexCount * S);
  initial.set(head.vertices);
  initial.set(bust.vertices,head.vertices.length);
  skin.update(initial);
  const fuzz = bodyVellus(initial,skin.torso,skin.vertexCount);
  const vertices = new Float32Array(initial.length+fuzz.vertexCount*S);
  const bustIndexCount = skin.torso.length + skin.seam.length;
  const offset = bustIndexCount + skin.retained.length - head.skinIndices;
  const indices = new Uint32Array(head.indices.length + offset + fuzz.indices.length);
  indices.set(skin.torso);
  indices.set(skin.seam, skin.torso.length);
  indices.set(skin.retained, bustIndexCount);
  indices.set(head.indices.subarray(head.skinIndices, head.toolStart), head.skinIndices + offset);
  indices.set(fuzz.indices,head.toolStart+offset);
  indices.set(head.indices.subarray(head.toolStart),head.toolStart+offset+fuzz.indices.length);
  const headVertices = head.vertices.length / S;
  const bustBind = new Float32Array((bust.vertices.length / S) * 3);
  for (let i = 0, j = 0; i < bust.vertices.length; i += S, j += 3) {
    bustBind[j] = bust.vertices[i];
    bustBind[j + 1] = bust.vertices[i + 1];
    bustBind[j + 2] = bust.vertices[i + 2];
  }
  const bind = new Float32Array((vertices.length/S) * 3);
  const mesh: RenderMesh = {
    ...head, vertices, indices, bind, bustIndexCount: skin.torso.length,
    pickVertices: skin.vertexCount,
    skinIndices: head.skinIndices + offset,
    pickEnd: head.pickEnd + offset,
    browStart: head.browStart + offset,
    detailStart: head.detailStart + offset,
    toolStart: head.toolStart + offset + fuzz.indices.length,
    glassStart: head.glassStart + offset + fuzz.indices.length,
  };
  function update(time=0) {
    vertices.set(head.vertices);
    vertices.set(bust.vertices, head.vertices.length);
    skin.update(vertices);
    fuzz.update(vertices,time);
    mesh.probeActive = head.probeActive;
  }
  update();
  for (let i = 0, j = 0; i < vertices.length; i += S, j += 3) {
    bind[j] = vertices[i]; bind[j + 1] = vertices[i + 1]; bind[j + 2] = vertices[i + 2];
  }
  if (head.bind) bind.set(head.bind);
  bind.set(bustBind, headVertices * 3);
  skin.bindCoordinates(bind);
  return { mesh, bustBind, update };
}

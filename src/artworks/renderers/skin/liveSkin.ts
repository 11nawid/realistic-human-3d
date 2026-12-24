import type { createCheekField } from './cheekField';

const vertex = `
attribute vec2 position;
varying vec2 uv;
void main() {
  uv = vec2(position.x * 0.5 + 0.5, 0.5 - position.y * 0.5);
  gl_Position = vec4(position, 0.0, 1.0);
}`;

const fragment = `
precision highp float;
uniform sampler2D plate;
uniform sampler2D deformation;
uniform vec2 motionScale;
uniform float lightScale;
varying vec2 uv;
void main() {
  vec4 patch = texture2D(deformation, uv);
  vec3 displacement = patch.rgb * 255.0 - 128.0;
  if (patch.a < 0.004 || dot(abs(displacement), vec3(1.0)) < 0.18) discard;
  vec2 src = uv - displacement.xy * motionScale;
  float value = texture2D(plate, src).r + lightScale * displacement.z;
  gl_FragColor = vec4(vec3(clamp(value, 0.0, 1.0)), patch.a);
}`;

type Field = ReturnType<typeof createCheekField>;
type Drives = Parameters<Field['update']>;

export function createLiveSkin(source: HTMLCanvasElement, field: Field) {
  const layer = document.createElement('canvas');
  layer.width = source.width;
  layer.height = Math.round(layer.width * source.height / source.width);
  const gl = layer.getContext('webgl', { alpha: true, depth: false, antialias: false, premultipliedAlpha: false });
  if (!gl) return null;
  const compile = (type: number, text: string) => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
    gl.deleteShader(shader);
    return null;
  };
  const discardContext = () => gl.getExtension('WEBGL_lose_context')?.loseContext();
  const vs = compile(gl.VERTEX_SHADER, vertex), fs = compile(gl.FRAGMENT_SHADER, fragment);
  const program = gl.createProgram();
  if (!vs || !fs || !program) { discardContext(); return null; }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  const quad = gl.createBuffer();
  const plate = gl.createTexture(), tissue = gl.createTexture();
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) || !quad || !plate || !tissue) {
    discardContext();
    return null;
  }
  const { width, height, columns, rows, rgba, motionCode, lightCode } = field;
  function prepare(unit: number, texture: WebGLTexture) {
    gl!.activeTexture(gl!.TEXTURE0 + unit);
    gl!.bindTexture(gl!.TEXTURE_2D, texture);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.LINEAR);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MAG_FILTER, gl!.LINEAR);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE);
  }
  prepare(0, plate);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  prepare(1, tissue);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, columns, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
  gl.viewport(0, 0, layer.width, layer.height);
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'position');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  const loc = (name: string) => gl.getUniformLocation(program, name);
  gl.uniform1i(loc('plate'), 0);
  gl.uniform1i(loc('deformation'), 1);
  gl.uniform2f(loc('motionScale'), 1 / (motionCode * width), 1 / (motionCode * height));
  gl.uniform1f(loc('lightScale'), 1 / (255 * lightCode));
  return {
    draw(ctx: CanvasRenderingContext2D, x: number, y: number, unit: number, ...drives: Drives) {
      if (gl.isContextLost()) return;
      field.update(...drives);
      gl.activeTexture(gl.TEXTURE1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, columns, rows, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      ctx.drawImage(layer, x, y, unit * width, unit * height);
    },
    dispose() {
      gl.deleteTexture(plate);
      gl.deleteTexture(tissue);
      gl.deleteBuffer(quad);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      discardContext();
    },
  };
}

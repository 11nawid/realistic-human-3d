/** Original portrait GLSL, translated only at the WebGL 1/2 syntax boundary.
 * The shader equations, texture samples, and physical render passes are shared. */
export function nativeShaderSource(source:string,fragment:boolean,webgl2:boolean){
 if(!webgl2)return source;
 let body=source.replace(/\bpatch\b/g,'dermalPatch').replace(/\btexture2D\b/g,'texture');
 if(fragment)body=body.replace(/\bvarying\b/g,'in').replace(/\bgl_FragColor\b/g,'portraitColor');
 else body=body.replace(/\battribute\b/g,'in').replace(/\bvarying\b/g,'out');
 return '#version 300 es\nprecision highp float;\nprecision highp int;\n'+(fragment?'out vec4 portraitColor;\n':'')+body;
}

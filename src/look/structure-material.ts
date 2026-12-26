import { ShaderMaterial } from '@iwsdk/core';
import { coastMapGlsl, coastMaps } from './coast-ground.ts';
import { lookGlsl } from './light.ts';
import { noiseTexture } from './noise.ts';

/** What a face of a building is made of. `structure-mesh.ts` writes one for each corner. */
export const surface = {
  plain: 0, windows: 1, tiles: 2, iron: 3, glass: 4, rock: 5, doors: 6, lamp: 7, bands: 8,
} as const;
export type Surface = typeof surface[keyof typeof surface];

/** Buildings, hangars, bridges and rocks: windows, tiles and corrugations are drawn on plain faces, so a town is one draw. */
/** `coast` says whether the buildings stand on Hollow Coast, whose hills shade them. */
export function structureMaterial(coast = true) {
  const material = new ShaderMaterial({
    vertexColors: true,
    defines: coast ? { COAST: 1 } : {},
    uniforms: { uNoise: { value: noiseTexture() }, uLight: coastMaps.light },
    vertexShader: lookGlsl + coastMapGlsl + /* glsl */`
attribute vec2 surface;
uniform sampler2D uLight;
varying highp vec3 vWorld;
varying vec3 vNormalW, vColor;
varying vec2 vPlace, vKind, vLit;
varying vec4 vHaze;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vColor = color;
  vPlace = uv;
  vKind = surface;
#ifdef COAST
  vLit = vec2(textureLod(uLight, coastPlace(world.xz), 1.0).b, textureLod(uLight, coastPlace(world.xz + normal.xz * 9.0), 1.0).a);
#else
  vLit = vec2(1.0);
#endif
  vHaze = hazeTo(vWorld, cameraPosition);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: lookGlsl + /* glsl */`
uniform sampler2D uNoise;
varying highp vec3 vWorld;
varying vec3 vNormalW, vColor;
varying vec2 vPlace, vKind, vLit;
varying vec4 vHaze;
float line(float x, float w) { float f = fwidth(x) + 1e-4; return 1.0 - smoothstep(w, w + f, abs(x)); }
void main() {
  vec3 n = normalize(vNormalW), toEye = cameraPosition - vWorld, v = normalize(toEye), a = vColor;
  float gloss = 0.0, glass = 0.0, near = exp(-length(toEye) / 500.0);
  int kind = int(vKind.x + 0.5);
  vec4 dirt = texture2D(uNoise, vec2(vWorld.x + vWorld.z, vWorld.y * 0.6) / 34.0), fine = texture2D(uNoise, vec2(vWorld.x + vWorld.z, vWorld.y) / 5.0);
  a *= 1.0 + (dirt.g - 0.5) * 0.34 + (fine.r - 0.5) * 0.16 * near;
  if (kind == 1) {
    vec2 cell = vPlace / vec2(3.3, 3.2), f = fract(cell) - 0.5, soften = fwidth(cell) + 1e-4;
    float sharp = clamp(1.0 - max(soften.x, soften.y) * 1.6, 0.0, 1.0);
    float pane = smoothstep(0.22 + soften.x, 0.22, abs(f.x)) * smoothstep(0.27 + soften.y, 0.27, abs(f.y));
    float frame = smoothstep(0.30 + soften.x, 0.30, abs(f.x)) * smoothstep(0.35 + soften.y, 0.35, abs(f.y));
    float bar = max(line(f.x, 0.012), line(f.y, 0.014));
    a = mix(a, a * 1.22 + 0.02, (frame - pane) * sharp * 0.8);
    a = mix(a, mix(vec3(0.05, 0.065, 0.075), a * 1.1, bar * near), pane * sharp);
    a = mix(a, a * 0.78, (1.0 - sharp) * 0.6);
    a = mix(a, a * 0.7, smoothstep(0.9, 0.0, vPlace.y) * 0.5);
    glass = pane * sharp * (1.0 - bar);
  } else if (kind == 2) {
    float row = vPlace.y / 0.55;
    a *= 1.0 - 0.28 * clamp(1.0 - fwidth(row) * 1.4, 0.0, 1.0) * smoothstep(0.75, 1.0, fract(row));
    a *= 0.9 + 0.25 * texture2D(uNoise, vPlace / vec2(5.0, 9.0)).b;
  } else if (kind == 3) {
    float wave = vPlace.x / 0.6;
    n = normalize(n + 0.34 * clamp(1.0 - fwidth(wave) * 1.2, 0.0, 1.0) * sin(wave * 6.283) * normalize(cross(n, vec3(0.13, 1.0, 0.0))));
    a = mix(a, vec3(0.20, 0.095, 0.05), smoothstep(0.56, 0.78, texture2D(uNoise, vec2(vPlace.x / 16.0, vPlace.y / 44.0)).r * 0.6 + dirt.g * 0.4) * 0.10);
    a *= 1.0 - 0.18 * line(fract(vPlace.y / 6.0) - 0.5, 0.008) * near;
    gloss = 0.25;
  } else if (kind == 4) {
    float bar = line(fract(vPlace.x / 1.6) - 0.5, 0.03);
    a = mix(vec3(0.045, 0.06, 0.07), vColor * 0.6, bar);
    glass = 1.0 - bar;
  } else if (kind == 5) {
    float bed = sin(vWorld.y * 0.5 + dirt.g * 7.0), crack = texture2D(uNoise, vec2(vPlace.x / 24.0, vPlace.y / 90.0)).r;
    a *= 0.62 + 0.18 * bed + 0.62 * crack;
    n = normalize(n + vec3(crack - 0.5, (fine.r - 0.5) * 0.6, dirt.r - 0.5) * 0.9);
  } else if (kind == 6) {
    float leaf = vPlace.x / 3.6;
    a *= (1.0 - 0.45 * line(fract(leaf) - 0.5, 0.018)) * (1.0 - 0.12 * step(0.5, fract(leaf * 0.5))) * (1.0 - 0.2 * line(fract(vPlace.y / 2.3) - 0.5, 0.012));
    glass = step(0.62, vPlace.y / 9.0) * step(vPlace.y / 9.0, 0.78) * smoothstep(0.36, 0.33, abs(fract(leaf) - 0.5));
    a = mix(a, vec3(0.05, 0.06, 0.07), glass);
    gloss = 0.15;
  } else if (kind == 8) a = mix(vec3(0.62, 0.07, 0.035), vec3(0.86, 0.83, 0.76), step(0.5, fract(vPlace.y / 12.0))) * (0.9 + 0.2 * dirt.g);
  float open = mix(1.0, vKind.y, 0.85), lit = vLit.x;
  vec3 c = a * (SUN_COLOR * SUN_SHARE * max(dot(n, SUN), 0.0) * lit + ambient(n, min(1.0, vLit.y + 0.15)) * open + GROUND_LIGHT * 0.066 * (1.0 - abs(n.y)) * SUN_COLOR);
  c += SUN_COLOR * pow(max(dot(n, normalize(v + SUN)), 0.0), 40.0) * gloss * 0.5 * lit;
  if (glass > 0.0) {
    vec3 r = reflect(-v, n);
    float f = 0.06 + 0.94 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
    c = mix(c, mix(MID_SKY, ZENITH, clamp(abs(r.y) * 1.6, 0.0, 1.0)), glass * min(1.0, f + 0.16));
    c += SUN_COLOR * pow(max(dot(r, SUN), 0.0), 220.0) * glass * 3.0 * lit;
  }
  if (kind == 7) c = vColor * 5.0;
  gl_FragColor = vec4(finish(mix(c, vHaze.rgb, vHaze.a)), 1.0);
}`,
  });
  material.name = 'Structures';
  return material;
}

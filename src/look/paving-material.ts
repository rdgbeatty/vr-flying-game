import { ShaderMaterial, Vector2 } from '@iwsdk/core';
import { lookGlsl } from './light.ts';
import { noiseTexture } from './noise.ts';

export interface Paving {
  /** Metres across and along. A round pad gives its diameter twice. */
  width: number;
  length: number;
  /** Friendly paving wears green: threshold bars on a runway, a ring on a pad. A closed runway has white crosses (ADR 58). */
  friendly: boolean;
  pad?: boolean;
}

/** A runway or pad drawn from its size: slabs, seams, tyre rubber and worn paint, sharp at any distance. */
export function pavingMaterial({ width, length, friendly, pad = false }: Paving) {
  return new ShaderMaterial({
    defines: { ...(friendly ? { FRIENDLY: 1 } : {}), ...(pad ? { PAD: 1 } : {}) },
    uniforms: { uNoise: { value: noiseTexture() }, uSize: { value: new Vector2(width, length) } },
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    vertexShader: lookGlsl + /* glsl */`
varying highp vec2 vPlace;
varying vec3 vToEye;
varying vec4 vHaze;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vPlace = position.xz;
  vToEye = cameraPosition - world.xyz;
  vHaze = hazeTo(world.xyz, cameraPosition);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: lookGlsl + /* glsl */`
uniform sampler2D uNoise;
uniform vec2 uSize;
varying highp vec2 vPlace;
varying vec3 vToEye;
varying vec4 vHaze;
float band(float x, float a, float b) { float f = fwidth(x) + 1e-4; return smoothstep(a - f, a, x) * (1.0 - smoothstep(b, b + f, x)); }
void main() {
  float x = abs(vPlace.x), z = abs(vPlace.y), end = uSize.y * 0.5 - z, side = uSize.x * 0.5, paint = 0.0;
  vec4 mid = texture2D(uNoise, vPlace / 60.0), fine = texture2D(uNoise, vPlace / 7.0);
  vec3 a = vec3(0.20, 0.20, 0.205) * (1.0 + (mid.g - 0.5) * 0.55 + (fine.r - 0.5) * 0.35);
  float seam = max(band(abs(fract(vPlace.y / 12.0) - 0.5), 0.490, 0.51), band(abs(fract(vPlace.x / 9.0) - 0.5), 0.488, 0.51));
  a *= (1.0 - 0.35 * seam) * (0.93 + 0.14 * fract(sin(dot(floor(vPlace / vec2(9.0, 12.0)), vec2(12.9, 78.2))) * 43758.5));
  vec3 green = vec3(0.06, 0.42, 0.16);
#ifdef PAD
  float r = length(vPlace) / side;
  paint = max(band(x / side, 0.22, 0.32) * step(z / side, 0.42), step(x / side, 0.32) * band(z / side, -1.0, 0.05));
#ifdef FRIENDLY
  a = mix(a, green, band(r, 0.76, 0.88));
#endif
#else
  paint = max(paint, band(x, -1.0, 0.45) * step(0.5, fract((z + 9.0) / 48.0)) * step(60.0, end));
  paint = max(paint, band(x, side - 1.8, side - 0.9) * step(4.0, end));
  paint = max(paint, band(end, 8.0, 32.0) * step(2.0, x) * step(x, side - 4.0) * band(fract((x - 2.0) / 3.2), 0.04, 0.56));
  paint = max(paint, band(end, 120.0, 156.0) * band(x, 5.0, 9.5));
  float rubber = max(0.0, 1.0 - abs(x - 2.6) / 2.4) * max(0.0, 1.0 - abs(end - 175.0) / 130.0)
    * smoothstep(0.3, 0.6, texture2D(uNoise, vec2(vPlace.x / 3.0, vPlace.y / 180.0)).r + 0.1);
  a *= 1.0 - 0.6 * rubber;
  paint *= 1.0 - 0.5 * rubber;
#ifdef FRIENDLY
  a = mix(a, green, band(end, 2.0, 6.0) * step(x, side - 1.8) * 0.9);
#else
  for (int i = -1; i < 2; i++) {
    float along = vPlace.y - float(i) * (uSize.y * 0.5 - 70.0), wide = side - 4.0;
    if (abs(along) < 24.0 && x < wide) paint = max(paint, band(abs(x * 24.0 - abs(along) * wide) / length(vec2(wide, 24.0)), -1.0, 1.75));
  }
#endif
  a = mix(a, vec3(0.20, 0.20, 0.10), smoothstep(1.4, 0.0, side - x + (mid.r - 0.5) * 2.0) * 0.5);
#endif
  float worn = smoothstep(0.30, 0.52, fine.r * 0.5 + mid.r * 0.5 + 0.12);
  a = mix(a, vec3(0.74, 0.73, 0.68), paint * mix(1.0, worn, 0.25));
  vec3 v = normalize(vToEye), h = normalize(v + SUN);
  vec3 c = a * (SUN_COLOR * SUN_SHARE * SUN.y + SKY_LIGHT * 0.95) + SUN_COLOR * pow(max(h.y, 0.0), 30.0) * 0.10;
  c = mix(c, MID_SKY, 0.28 * pow(1.0 - max(v.y, 0.0), 6.0));
  gl_FragColor = vec4(finish(mix(c, vHaze.rgb, vHaze.a)), 1.0);
}`,
  });
}

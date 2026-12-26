import { Color, DoubleSide, ShaderMaterial, Vector2, Vector3 } from '@iwsdk/core';
import { liveries, markingSheet, nameCell, type LiveryId } from './liveries.ts';
import { lookGlsl, mediumPrecision } from './light.ts';
import { noiseTexture } from './noise.ts';
import { castOn, ownShadowFragment, ownShadowVertex } from './own-shadow.ts';

/**
 * What each face of an airframe is. `scene-assets/airframe.ts` writes it, and the shader paints by it in the aircraft's
 * own coordinates, so a whole aircraft is one draw with panel lines, badges and wear that stay sharp up close.
 */
export const skin = {
  hull: 0, wing: 1, nacelle: 2, tailplane: 3, fin: 4, cheek: 5, shell: 6, spinner: 7, dark: 8, exhaust: 9, frame: 10,
  store: 11, steel: 12, suit: 13, helmet: 14, leather: 15, visor: 16, pipe: 17, seal: 18,
} as const;
export type Skin = typeof skin[keyof typeof skin];

const shared = lookGlsl + /* glsl */`
uniform highp float uWear;
`;

const vertexShader = shared + ownShadowVertex + /* glsl */`
attribute float skin, closed;
attribute vec3 foil;
varying highp vec3 vPlace;
varying vec3 vFoil, vNormalA, vSun, vFill, vSheen;
varying vec4 vHaze;
varying float vSkin, vOpen;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vec3 n = normalize(mat3(modelMatrix) * normal), v = normalize(cameraPosition - world.xyz);
  vPlace = position;
  vNormalA = normal;
  vFoil = foil;
  vSkin = skin;
  vOpen = 1.0 - closed;
  float open = 0.16 + 0.84 * vOpen, metal = skin > 10.5 && skin < 12.5 || skin > 16.5 && skin < 17.5 ? 0.75 : 0.0;
  float rough = skin > 7.5 && skin < 9.5 || skin > 12.5 && skin < 13.5 ? 0.8 : mix(0.27, 0.52, uWear);
  float edge = pow(1.0 - clamp(dot(n, v), 0.02, 1.0), 5.0);
  vec3 mirrored = around(reflect(-v, n));
  vSun = SUN_COLOR * SUN_SHARE * max(dot(n, SUN), 0.0) * (1.0 - metal);
  vFill = ambient(n, open) * (1.0 - metal) + mirrored * metal * open;
  vSheen = mirrored * (0.045 + 0.95 * edge * (1.0 - rough * 0.7)) * open * mix(1.0, 0.35, rough) * (1.0 - metal);
  vSheen += SUN_COLOR * 0.35 * (1.0 - rough) * pow(max(dot(n, normalize(v + SUN)), 0.0), 60.0);
  vHaze = hazeTo(world.xyz, cameraPosition);
  placeShadow(world.xyz, n);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const fragmentShader = mediumPrecision + shared + ownShadowFragment + /* glsl */`
uniform sampler2D uNoise, uMarks;
uniform vec3 uTop, uBelly, uBand, uTip, uName, uWingMark, uFinMark;
uniform vec2 uNameCell;
varying highp vec3 vPlace;
varying vec3 vFoil, vNormalA, vSun, vFill, vSheen;
varying vec4 vHaze;
varying float vSkin, vOpen;
float ln(highp float x, float w) { float f = fwidth(x) * 0.75 + 1e-4; return 1.0 - smoothstep(w, w + f, abs(x)); }
float rep(highp float x, float s, float w) { return ln((fract(x / s + 0.5) - 0.5) * s, w) * clamp(1.5 - fwidth(x) / s * 5.0, 0.0, 1.0); }
float edge(highp float x) { float f = fwidth(x) + 1e-4; return smoothstep(-f, f, x); }
vec3 stripe(vec3 a, vec3 b, highp float x, float from, float to) { return mix(a, b, edge(x - from) * (1.0 - edge(x - to))); }
void main() {
  highp vec3 p = vPlace;
  int kind = int(vSkin + 0.5);
  float ax = abs(p.x), side = sign(p.x), chord = vFoil.x, reach = vFoil.z;
  bool up = vNormalA.y > 0.0;
  vec3 a = uTop;
  float line = 0.0, worn = 0.0, soot = 0.0;
  bool painted = kind < 7;
  // The marking on this face, if any: where it falls on its square of the sheet, and which square.
  highp vec2 mark = vec2(9.0);
  vec2 square = vec2(0.0);
  if (kind == 0) {
#if defined(GUNSHIP) || defined(BOMBER)
    highp float split = p.y + 0.42;
#elif defined(KESTREL)
    highp float split = p.y + 0.22 - 0.10 * max(p.z, 0.0);
#else
    highp float split = p.y + 0.26 - 0.05 * max(p.z, 0.0);
#endif
    a = stripe(mix(uBelly, uTop, edge(split)), uBand, split, -0.05, 0.0);
#ifdef BULWARK
    highp float chevron = p.z - 1.98 + abs(p.y - 0.08) * 0.9;
    a = stripe(stripe(a, uBand, chevron, 0.0, 0.30), uBelly, chevron, 0.36, 0.46);
    a = stripe(stripe(a, uBelly, p.z, -2.44, -2.38), uBand, p.z, -9.0, -2.44);
#endif
#ifdef TRAINER
    a = stripe(stripe(a, uBelly, p.z, -2.12, -2.02), uBand, p.z, -9.0, -2.12);
    a = stripe(a, uBand, p.z, 2.42, 2.62);
    soot = smoothstep(-0.05, -0.35, p.y) * smoothstep(-2.2, -1.9, p.z) * smoothstep(0.6, -1.2, p.z);
#endif
#ifdef SWIFT
    highp float dart = 0.30 - 0.085 * (p.z + 3.0), off = abs(p.y - 0.02 - 0.02 * p.z);
    a = mix(a, uBand, edge(dart * 0.42 - off) * step(p.z, 0.7));
    a = mix(a, uBelly, edge(dart * 0.16 - off) * step(p.z, 0.7));
    a = stripe(stripe(a, uBelly, p.z, -3.50, -3.40), uBand, p.z, -9.0, -3.50);
#endif
#ifdef GUNSHIP
    a = stripe(stripe(a, uBand, p.z, 4.30, 4.75), uBelly, p.z, 4.85, 4.98);
#endif
#ifdef BOMBER
    a = stripe(stripe(a, uBand, p.z, 3.55, 4.05), uBelly, p.z, 4.17, 4.32);
#endif
#ifdef KESTREL
    a = stripe(stripe(a, uBand, p.z, 3.15, 3.45), uBelly, p.z, 3.52, 3.62);
#endif
#if defined(GUNSHIP) || defined(BOMBER)
    line = max(rep(p.z + 0.12, 1.15, 0.007), max(ln(p.y - 0.46, 0.006), ln(p.y + 0.62, 0.006)));
#else
    line = max(rep(p.z + 0.12, 0.62, 0.005), max(ln(p.y - 0.30, 0.004), ln(p.y + 0.36, 0.004)) * step(-2.9, p.z));
#endif
    if (abs(vNormalA.x) > 0.30) { mark = vec2(-side * (p.z - uName.y), -(p.y - uName.x)) / uName.z; square = uNameCell; }
#if defined(GUNSHIP) || defined(BOMBER)
    worn = 0.45 * smoothstep(-5.2, -7.0, p.z) * uWear;
#else
    worn = 0.6 * smoothstep(-2.4, -2.9, p.z) * uWear;
#endif
  } else if (kind == 1) {
    a = up ? uTop : uBelly;
#ifdef BULWARK
    if (up) {
      float ray = atan(p.z - 0.15, ax - 1.6) * 11.2;
      a = mix(a, edge(sin(ray)) > 0.5 ? uBand : uBelly, edge(ax - 2.75));
      a = mix(stripe(a, uBelly, ax, 2.66, 2.75), uTop, edge(ax - 5.02));
      soot = smoothstep(0.32, 0.0, abs(ax - 2.44)) * smoothstep(-0.6, 0.8, p.z);
    }
    const float tip = 4.98;
    bool marked = !up;
#elif defined(TRAINER)
    const float tip = 4.45;
    bool marked = true;
#elif defined(SWIFT)
    if (up) a = stripe(a, uBelly, ax - chord * 0.75, 1.35, 1.62);
    const float tip = 3.70;
    bool marked = true;
#elif defined(GUNSHIP)
    const float tip = 9.0;
    bool marked = true;
#elif defined(BOMBER)
    const float tip = 11.0;
    bool marked = true;
#else
    const float tip = 9.0;
    bool marked = false;
#endif
#ifndef BULWARK
    a = mix(mix(a, uBelly, edge(ax - tip + 0.22)), uTip, edge(ax - tip));
#endif
    if (marked) { mark = vec2(p.x - side * uWingMark.x, p.z - uWingMark.y) / uWingMark.z; square = vec2(1.0, 0.0); }
    line = max(max(ln((chord - 0.13) * reach, 0.004), ln((chord - 0.36) * reach, 0.004)), rep(ax, 0.56, 0.004) * step(chord, 0.70));
    line = max(line, 1.6 * ln((chord - 0.74) * reach, 0.010) * step(1.2, ax) * step(ax, tip));
    line = max(line, 1.6 * ln(ax - tip * 0.62, 0.010) * step(0.74, chord));
    worn = smoothstep(0.09, 0.0, chord) + smoothstep(0.55, 0.0, ax - 0.9) * 0.4 * float(up);
  } else if (kind == 2) {
#ifdef TRAINER
    a = uBand;
#elif defined(KESTREL)
    a = uBand;
#else
    // The foil values hold the distance aft of the intake and the angle round the nacelle.
    a = stripe(stripe(uTop, uBand, vFoil.x, 0.17, 0.90), uBelly, vFoil.x, -1.0, 0.17);
    line = max(max(ln(vFoil.x - 0.90, 0.014) * 1.5, ln(vFoil.x - 0.54, 0.005)), rep(vFoil.y, 0.7854, 0.006) * step(vFoil.x, 0.5));
    soot = smoothstep(0.1, -0.35, vFoil.z) * smoothstep(0.9, 1.4, vFoil.x);
#endif
    worn = smoothstep(0.14, 0.02, vFoil.x) + 0.3;
  } else if (kind == 3) {
    a = mix(up ? uTop : uBelly, uTip, edge(vFoil.y - 0.76));
    line = max(ln((chord - 0.60) * reach, 0.010) * 1.5, rep(ax, 0.45, 0.004));
    worn = smoothstep(0.10, 0.0, chord);
  } else if (kind == 4) {
    a = mix(uTop, uBand, edge(vFoil.y - 0.66 + (chord - 0.5) * 0.25));
    line = max(ln((chord - 0.62) * reach, 0.010) * 1.5, rep(p.y, 0.36, 0.004));
    mark = vec2(-side * (p.z - uFinMark.x), -(p.y - uFinMark.y)) / uFinMark.z;
    worn = 0.1 + smoothstep(0.10, 0.0, chord);
  } else if (kind == 5) { a = uTop; line = ln(p.y + 0.30, 0.004); worn = 0.3 * smoothstep(-0.3, -0.6, p.y); }
  else if (kind == 6) { a = uBand; line = max(ln(p.x, 0.005), rep(atan(p.x, p.z), 0.7854, 0.006)); worn = 0.25; }
  else if (kind == 7) a = uBelly;
  else if (kind == 8) a = vec3(0.022, 0.024, 0.026);
  else if (kind == 9) a = vec3(0.13, 0.08, 0.055);
  else if (kind == 10) a = uBelly * 0.94;
  else if (kind == 11) a = stripe(vec3(0.10, 0.115, 0.095), vec3(0.72, 0.42, 0.05), p.z, -0.72, -0.62);
  else if (kind == 12) a = vec3(0.32, 0.33, 0.33);
  else if (kind == 13) a = vec3(0.35, 0.20, 0.10);
  else if (kind == 14) a = mix(uBelly, uBand, ln(p.x, 0.022));
  else if (kind == 15) a = vec3(0.11, 0.055, 0.028);
  else if (kind == 16) a = vec3(0.02, 0.03, 0.04);
  else if (kind == 17) a = mix(vec3(0.34, 0.31, 0.27), vec3(0.14, 0.12, 0.15), smoothstep(3.5, 4.0, p.z) * 0.7);
  else a = vec3(0.028, 0.030, 0.032);
  if (painted) {
    vec4 grime = texture2D(uNoise, vec2(p.x + p.z * 0.4, p.y * 1.3 + p.z) / 3.1), scuff = texture2D(uNoise, vec2(p.x * 1.7 + p.z, p.y * 2.0 + p.z * 0.3) / 0.75);
    if (max(abs(mark.x), abs(mark.y)) < 0.49) {
      vec4 d = textureLod(uMarks, (square + 0.5 + mark) * 0.25, max(0.0, log2(length(fwidth(mark)) * 512.0)));
      a = mix(a, d.rgb * d.rgb, d.a * mix(1.0, 0.55 + 0.45 * smoothstep(0.30, 0.45, scuff.r), uWear));
    }
    a *= (1.0 - line * mix(0.28, 0.55, uWear)) * (1.0 - mix(0.05, 0.62, uWear) * soot * (0.5 + grime.g));
    a = mix(a, vec3(dot(a, vec3(0.3, 0.6, 0.1))) * 0.75 + 0.10, uWear * 0.16 * smoothstep(0.35, 0.7, grime.r));
    a *= 1.0 + (grime.g - 0.5) * mix(0.05, 0.50, uWear) + (scuff.r - 0.5) * mix(0.02, 0.18, uWear);
    float chip = smoothstep(0.0, 0.035, scuff.r * 0.6 + grime.r * 0.4 + mix(0.17, 0.22, uWear) * worn + 0.05 * line - mix(0.905, 0.725, uWear));
    a = mix(a, vec3(0.27, 0.28, 0.27), chip * 0.85);
  }
  float lit = ownShadow(vOpen);
  vec3 c = a * (vSun * lit + vFill) + vSheen * mix(0.5, 1.0, lit);
  gl_FragColor = vec4(finish(mix(c, vHaze.rgb, vHaze.a)), 1.0);
}`;

const cache = new Map<LiveryId, ShaderMaterial>();

/** One squadron aircraft's paint, for every part of its airframe that is not glass. */
export function airframeMaterial(id: LiveryId) {
  let material = cache.get(id);
  if (material) return material;
  const livery = liveries[id], paint = (hex: number) => ({ value: new Color(hex) });
  material = castOn(new ShaderMaterial({
    vertexShader, fragmentShader, defines: { [livery.type.toUpperCase()]: 1 }, uniforms: {
      uNoise: { value: null }, uMarks: { value: null }, uWear: { value: livery.wear },
      uTop: paint(livery.top), uBelly: paint(livery.belly), uBand: paint(livery.band), uTip: paint(livery.tip),
      uName: { value: new Vector3(...livery.name) }, uNameCell: { value: new Vector2(...nameCell(id)) },
      uWingMark: { value: new Vector3(...livery.wingMark) }, uFinMark: { value: new Vector3(...livery.finMark) },
    },
  }));
  material.name = `${livery.title} ${livery.number} paint`;
  const { uniforms } = material;
  // The pictures are drawn when an aircraft first appears, so the models also load where there is no canvas.
  material.onBeforeRender = () => {
    uniforms.uNoise.value ??= noiseTexture();
    uniforms.uMarks.value ??= markingSheet();
  };
  cache.set(id, material);
  return material;
}

export const isAirframePaint = (material: unknown) => [...cache.values()].includes(material as ShaderMaterial);

/** Canopy and turret glass: a dark tint that mirrors the sky towards its edges. */
export const canopyGlass = new ShaderMaterial({
  transparent: true, depthWrite: false, side: DoubleSide,
  vertexShader: lookGlsl + /* glsl */`
varying vec4 vColor;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vec3 n = normalize(mat3(modelMatrix) * normal), v = normalize(cameraPosition - world.xyz);
  if (dot(n, v) < 0.0) n = -n;
  float edge = 0.05 + 0.95 * pow(1.0 - max(dot(n, v), 0.0), 4.0);
  vec3 r = reflect(-v, n);
  float glint = pow(max(dot(r, SUN), 0.0), 90.0);
  vec3 c = mix(vec3(0.03, 0.06, 0.07), around(r) + SUN_COLOR * glint, clamp(edge * 1.4 + 0.12 + glint, 0.0, 1.0));
  vec4 haze = hazeTo(world.xyz, cameraPosition);
  vColor = vec4(finish(mix(c, haze.rgb, haze.a)), clamp(0.16 + edge * 0.75 + glint * 0.6, 0.0, 1.0));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
  fragmentShader: `${mediumPrecision}varying vec4 vColor; void main() { gl_FragColor = vColor; }`,
});
canopyGlass.name = 'Canopy glass';

/** A turning propeller: three blurred blades with a cream band at the tips, on a disc of radius 1 facing Z. */
export const propellerBlur = new ShaderMaterial({
  transparent: true, depthWrite: false, side: DoubleSide,
  vertexShader: lookGlsl + /* glsl */`
varying vec2 vPlace;
varying vec4 vHaze;
void main() {
  vPlace = uv * 2.0 - 1.0;
  vHaze = hazeTo((modelMatrix * vec4(position, 1.0)).xyz, cameraPosition);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
  fragmentShader: lookGlsl + /* glsl */`
varying vec2 vPlace;
varying vec4 vHaze;
void main() {
  float r = length(vPlace), blade = fract(atan(vPlace.y, vPlace.x) / 6.2832 * 3.0), tip = smoothstep(0.88, 0.90, r) * (1.0 - smoothstep(0.98, 1.0, r));
  vec3 c = mix(vec3(0.05), vec3(0.85, 0.72, 0.45), tip) * (SUN_COLOR * 0.5 + SKY_LIGHT);
  gl_FragColor = vec4(finish(mix(c, vHaze.rgb, vHaze.a)), mix(exp(-blade * 3.0) * 0.10 + 0.06, 0.16, tip) * smoothstep(0.16, 0.3, r) * step(r, 1.0));
}`,
});
propellerBlur.name = 'Propeller blur';

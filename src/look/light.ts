import { Color, Vector3 } from '@iwsdk/core';

// The light of Hollow Coast (ADR 87): one clear morning for every map and mission. Each material in the world mixes
// its own colours with the sun, sky and haze below and finishes with the same tone curve, so nothing looks pasted in.
// They are compiled into the shaders as constants, which costs a headset nothing to look up.

/** Direction to the sun. The ground's baked light (`scripts/bake-coast.ts`) uses the same one. */
export const sunDirection = new Vector3(-0.62, 0.74, 0.30).normalize();

const glsl = (v: number) => (Number.isInteger(v) ? `${v}.0` : String(v));
const vec = ({ x, y, z }: { x: number; y: number; z: number }) => `vec3(${[x, y, z].map((v) => glsl(Number(v.toFixed(6)))).join(', ')})`;
/** An sRGB colour as linear light, at a strength. */
const light = (hex: number, strength = 1) => {
  const c = new Color(hex);
  return vec({ x: c.r * strength, y: c.g * strength, z: c.b * strength });
};

/**
 * GLSL for every material: the light, distance haze and tone curve. `finish` returns display colours, so materials that
 * use it write them straight to the screen. Any texture it needs is declared by the material.
 */
export const lookGlsl = /* glsl */`
const vec3 SUN = ${vec(sunDirection)};
const vec3 SUN_COLOR = ${light(0xfff1d6, 3.1)};
const vec3 ZENITH = ${light(0x2b6fbe)};
const vec3 MID_SKY = ${light(0x7fb9e4, 1.1)};
const vec3 HAZE = ${light(0xb9d8ea)};
const vec3 HAZE_SUN = ${light(0xfff0d2, 1.15)};
const vec3 SKY_LIGHT = ${light(0xa3c3ea)};
const vec3 GROUND_LIGHT = ${light(0x8c8a70, 0.48)};
const float SUN_SHARE = 0.62;
vec3 hazeColor(vec3 d) {
  vec2 a = normalize(d.xz + 1e-5), b = ${`vec2(${glsl(Number((sunDirection.x / Math.hypot(sunDirection.x, sunDirection.z)).toFixed(6)))}, ${glsl(Number((sunDirection.z / Math.hypot(sunDirection.x, sunDirection.z)).toFixed(6)))})`};
  float s = max(dot(a, b), 0.0);
  return mix(HAZE, HAZE_SUN, s * s * s * 0.85 * (1.0 - clamp(d.y * 1.6, 0.0, 1.0)));
}
vec3 skyColor(vec3 d) {
  float h = max(d.y, 0.0), s = max(dot(d, SUN), 0.0);
  vec3 c = mix(mix(MID_SKY, ZENITH, 1.0 - exp(-h * 2.4)), hazeColor(d), exp(-h * 8.5));
  return c + SUN_COLOR * (pow(s, 6.0) * 0.035 + pow(s, 48.0) * 0.10 + pow(s, 420.0) * 0.35);
}
/** The haze between the eye and a world position: its colour, and how much of it covers the surface. */
vec4 hazeTo(vec3 world, vec3 eye) {
  vec3 v = world - eye;
  float d = length(v), k = v.y / 900.0;
  float slab = abs(k) < 0.001 ? 1.0 : (1.0 - exp(-k)) / k;
  return vec4(hazeColor(v / max(d, 1e-3)), 1.0 - exp(-0.000085 * exp(-max(eye.y, 0.0) / 900.0) * slab * d));
}
/** Light from the open sky and off the ground, for a normal and how open the spot is. */
vec3 ambient(vec3 n, float open) { return mix(GROUND_LIGHT, SKY_LIGHT, n.y * 0.5 + 0.5) * open; }
/** What a polished surface mirrors: sky above, ground below. */
vec3 around(vec3 r) {
  vec3 ground = mix(GROUND_LIGHT * 1.1, HAZE * 0.75, 0.35 + 0.4 * clamp(1.0 + r.y * 2.0, 0.0, 1.0));
  return mix(ground, skyColor(normalize(vec3(r.x, max(r.y, 0.0), r.z))), smoothstep(-0.10, 0.08, r.y));
}
/** Exposure, filmic curve, a little contrast and the display's encoding, in one polynomial. */
vec3 finish(vec3 c) {
  c *= 0.58;
  c = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
  vec3 s = sqrt(c);
  return s * (0.6801 + s * (1.9355 + s * (1.4223 * s - 3.0251)));
}
`;

/** Half precision for a fragment shader whose positions and shadow lookups say `highp` themselves. Cheaper on a headset. */
export const mediumPrecision = 'precision mediump float;\n';

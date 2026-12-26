import { DataTexture, RGBAFormat, ShaderMaterial, SRGBColorSpace, type Texture } from '@iwsdk/core';
import { coastRegion, seaRange } from './coast-region.ts';
import { lookGlsl } from './light.ts';
import { noiseTexture, reliefTexture } from './noise.ts';
import { lookTime, waterGlsl } from './water.ts';

const pixel = (r: number, g: number, b: number, a: number, srgb = false) => {
  const texture = new DataTexture(new Uint8Array([r, g, b, a]), 1, 1, RGBAFormat);
  if (srgb) texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
};

/**
 * Hollow Coast's painted maps, which `npm run bake:coast` writes and the client loads. Until they arrive the ground is
 * plain grass in full sun, so a failed download leaves a map that can still be flown.
 */
export const coastMaps: Record<'ground' | 'light' | 'cover', { value: Texture }> = {
  ground: { value: pixel(0x7f, 0x90, 0x5c, 255, true) },
  light: { value: pixel(127, 127, 255, 230) },
  cover: { value: pixel(0, 0, 0, 255) },
};

const { west, north, width, length } = coastRegion;
/** GLSL for the place on the painted maps under a world position. */
export const coastMapGlsl = /* glsl */`
vec2 coastPlace(vec2 xz) { return (xz - vec2(${west}.0, ${north}.0)) / vec2(${width}.0, ${length}.0); }
`;

/** Where the road and river mask lies: `hollow-coast-ground.ts` paints it from the map's own paths. */
export interface PathMask { texture: Texture; west: number; north: number; width: number; length: number }

/**
 * The ground: three painted maps for the lie of the land, and tiling grain near the eye. Roads and the river come from a
 * mask of distances to their edges, so they stay sharp and always match the paths the simulation uses.
 */
export function coastGroundMaterial(paths: PathMask) {
  const material = new ShaderMaterial({
    uniforms: {
      uGround: coastMaps.ground, uLight: coastMaps.light, uCover: coastMaps.cover, uPaths: { value: paths.texture },
      uNoise: { value: noiseTexture() }, uRelief: { value: reliefTexture() }, uTime: lookTime,
    },
    vertexShader: lookGlsl + /* glsl */`
varying highp vec3 vWorld;
varying vec4 vHaze;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vHaze = hazeTo(vWorld, cameraPosition);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: lookGlsl + /* glsl */`
uniform sampler2D uGround, uLight, uCover, uPaths, uNoise, uRelief;
varying highp vec3 vWorld;
varying vec4 vHaze;
${coastMapGlsl}${waterGlsl}
void main() {
  vec2 place = coastPlace(vWorld.xz);
  float distance = length(cameraPosition - vWorld);
  vec4 painted = texture2D(uGround, place), light = texture2D(uLight, place), mid = texture2D(uRelief, vWorld.xz / 97.0);
  float height = painted.a * ${seaRange.high - seaRange.low}.0 + ${seaRange.low.toFixed(1)};
  if (height < 0.05 && vWorld.y < 12.0) {
    vec3 c = waterColor(painted.rgb, vWorld, cameraPosition, light.b);
    float line = (mid.r - 0.5) * 1.4 - height;
    c = mix(c, vec3(0.8) * (SUN_COLOR * 0.24 + SKY_LIGHT * 0.55), (1.0 - smoothstep(0.1, 0.8, line)) * 0.9);
    gl_FragColor = vec4(finish(mix(c, vHaze.rgb, vHaze.a)), 1.0);
    return;
  }
  vec4 cover = texture2D(uCover, place), fine = texture2D(uRelief, vWorld.xz / 13.0);
  vec2 paths = (texture2D(uPaths, (vWorld.xz - vec2(${paths.west}.0, ${paths.north}.0)) / vec2(${paths.width}.0, ${paths.length}.0)).rg * 255.0 - 128.0) / 8.0;
  vec3 n;
  n.xz = (light.rg * 255.0 - 127.5) / 127.5;
  n.y = sqrt(max(0.02, 1.0 - dot(n.xz, n.xz)));
  float road = paths.x, wood = cover.r, near = exp(-distance / 420.0), close = exp(-distance / 110.0);
  vec3 a = painted.rgb * (1.0 + (mid.g - 0.5) * 0.24 + (mid.r - 0.5) * 0.24 * (0.5 + 0.5 * near) + (fine.r - 0.5) * 0.36 * close);
  a *= 1.0 + cover.g * 0.10 * near * sin(dot(vWorld.xz, vec2(0.86, 0.5)) * 1.9 + mid.g * 4.0);
  // Woodland reads as crowns even past the last drawn tree.
  a = mix(a, a * (0.52 + 0.75 * mid.b), wood * 0.9);
  float rocky = smoothstep(0.26, 0.42, 1.0 - n.y + (mid.r - 0.5) * 0.12) * (1.0 - wood);
  float bump = (mid.a - 0.5) * near + (fine.a - 0.5) * 1.6 * close;
  if (rocky > 0.0) {
    vec4 rock = texture2D(uRelief, (abs(n.x) > abs(n.z) ? vWorld.zy : vWorld.xy) / vec2(310.0, 132.0));
    float bed = sin(vWorld.y * 0.42 + rock.g * 9.0) * 0.5 + 0.5;
    a = mix(a, a * (0.74 + 0.08 * bed + 0.44 * rock.g), rocky);
    bump += (rock.a - 0.5) * 2.0 * rocky;
  }
  float bank = paths.y + (mid.r - 0.5) * 3.4;
  vec3 stones = vec3(0.56, 0.49, 0.36);
  a = mix(a, stones * (0.8 + 0.5 * fine.b), (1.0 - smoothstep(0.5, 4.0, bank)) * step(paths.y, 15.0) * 0.9);
  a = mix(a, stones * 0.85, (1.0 - smoothstep(0.4, 2.6, road + (mid.r - 0.5) * 2.4)) * 0.55);
  float tar = clamp(0.5 - road * 0.9, 0.0, 1.0);
  a = mix(a, vec3(0.21) * (0.86 + 0.34 * mid.g), tar);
  vec3 c = a * (SUN_COLOR * SUN_SHARE * max(dot(n, SUN) + bump * (1.0 - tar), 0.0) * light.b + ambient(n, 0.36 + 0.64 * light.a));
  // The river ends where the sea begins.
  float wet = (1.0 - smoothstep(-0.8, 0.8, bank)) * step(0.0, height);
  c = mix(c, mix(vec3(0.03, 0.22, 0.25), MID_SKY, 0.25) * (0.5 + 0.5 * light.b), wet);
  gl_FragColor = vec4(finish(mix(c, vHaze.rgb, vHaze.a)), 1.0);
}`,
  });
  material.name = 'Hollow Coast ground';
  return material;
}

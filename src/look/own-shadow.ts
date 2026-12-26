import { Matrix4, type DepthTexture, type ShaderMaterial } from '@iwsdk/core';

// The sun's shadow on the player's own aircraft, drawn by `client/own-shadow.ts`. The Cockpit shadows setting picks how
// each pixel reads it: four taps for a soft edge, one for a hard edge, or none, when closed corners simply stay darker.

export type ShadowEdge = 'soft' | 'hard' | 'off';
const taps: Record<ShadowEdge, number> = { soft: 4, hard: 1, off: 0 };

/** Uniforms every shadowed material shares. The matrix takes a world position to the map, from 0 to 1. */
export const ownShadow = { map: { value: null as DepthTexture | null }, matrix: { value: new Matrix4() } };

const shadowed = new Set<ShaderMaterial>();
let edge: ShadowEdge = 'off';

/** Registers a material whose shader uses the two chunks below. */
export function castOn(material: ShaderMaterial) {
  material.uniforms.uShadowMap = ownShadow.map;
  material.uniforms.uShadowMatrix = ownShadow.matrix;
  material.defines.SHADOW_TAPS = taps[edge];
  shadowed.add(material);
  material.addEventListener('dispose', () => shadowed.delete(material));
  return material;
}

export function setShadowEdge(next: ShadowEdge) {
  if (next === edge) return;
  edge = next;
  for (const material of shadowed) {
    material.defines.SHADOW_TAPS = taps[edge];
    material.needsUpdate = true;
  }
}

export const ownShadowVertex = /* glsl */`
uniform mat4 uShadowMatrix;
varying highp vec3 vShadow;
void placeShadow(vec3 world, vec3 n) { vShadow = (uShadowMatrix * vec4(world + n * 0.02, 1.0)).xyz; vShadow.z -= 0.0016; }
`;

/** `ownShadow(open)`: how much sun reaches this pixel. Without the map, open places get it all and closed ones little. */
export const ownShadowFragment = /* glsl */`
varying highp vec3 vShadow;
#if SHADOW_TAPS > 0
uniform highp sampler2DShadow uShadowMap;
#endif
float ownShadow(float open) {
#if SHADOW_TAPS == 4
  return 0.25 * (texture(uShadowMap, vShadow + vec3(0.0011, 0.0004, 0.0)) + texture(uShadowMap, vShadow + vec3(-0.0004, 0.0011, 0.0)) +
    texture(uShadowMap, vShadow + vec3(-0.0011, -0.0004, 0.0)) + texture(uShadowMap, vShadow + vec3(0.0004, -0.0011, 0.0)));
#elif SHADOW_TAPS == 1
  return texture(uShadowMap, vShadow);
#else
  return smoothstep(0.35, 0.8, open);
#endif
}
`;

import { Color, FrontSide, ShaderMaterial, type Side, type Texture } from '@iwsdk/core';
import { lookGlsl } from './light.ts';
import { castOn, ownShadowFragment, ownShadowVertex } from './own-shadow.ts';
import type { Role } from './trims.ts';

export interface PaintParameters {
  color?: number | Color;
  /** Light the surface gives off itself: lamps, lit switches. */
  emissive?: number | Color;
  emissiveIntensity?: number;
  /** The geometry's `color` attribute tints each corner. */
  vertexColors?: boolean;
  /** Shade by the triangle, not the corner normals. Also for geometry without normals. */
  flatShading?: boolean;
  /** The colours already hold their light, as markings and older baked scenery do; only haze and tone are added. */
  baked?: boolean;
  /** How strongly the paint catches the sun and sky, from 0 (matt) to 1 (gloss). */
  gloss?: number;
  /** The player's own aircraft can shade it: controls and tools in the cockpit. */
  shadowed?: boolean;
  map?: Texture | null;
  side?: Side;
  transparent?: boolean;
  opacity?: number;
  depthWrite?: boolean;
  polygonOffset?: boolean;
  polygonOffsetFactor?: number;
  polygonOffsetUnits?: number;
}

const vertexShader = lookGlsl + '#ifdef SHADOWED\n' + ownShadowVertex + '#endif\n' + /* glsl */`
uniform vec3 uColor;
uniform float uGloss;
varying vec3 vColor, vNormalW, vSheen;
varying vec4 vHaze;
#ifdef FLAT_SHADING
varying vec3 vToEye;
#endif
#ifdef PAINT_MAP
varying vec2 vUv;
#endif
void main() {
  mat4 place = modelMatrix;
  vColor = uColor;
#ifdef USE_INSTANCING
  place = modelMatrix * instanceMatrix;
#endif
#ifdef USE_INSTANCING_COLOR
  vColor *= instanceColor;
#endif
#ifdef USE_COLOR
  vColor *= color.rgb;
#endif
#ifdef PAINT_MAP
  vUv = uv;
#endif
  vec4 world = place * vec4(position, 1.0);
  vec3 toEye = cameraPosition - world.xyz;
  vHaze = hazeTo(world.xyz, cameraPosition);
#ifdef FLAT_SHADING
  vToEye = toEye;
  vNormalW = vec3(0.0, 1.0, 0.0);
#else
  mat3 turn = mat3(place);
  // Divide by the squared scale, so squashed and stretched parts keep true normals.
  vNormalW = normalize(turn * (normal / max(vec3(dot(turn[0], turn[0]), dot(turn[1], turn[1]), dot(turn[2], turn[2])), 1e-12)));
#endif
  vSheen = vec3(0.0);
#ifdef SHADOWED
  placeShadow(world.xyz, vNormalW);
#endif
#if !defined(FLAT_SHADING) && !defined(BAKED)
  vec3 v = normalize(toEye), n = dot(vNormalW, v) < 0.0 ? -vNormalW : vNormalW;
  float rim = 0.04 + 0.5 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  vSheen = uGloss * (around(reflect(-v, n)) * rim + SUN_COLOR * 0.5 * pow(max(dot(n, normalize(v + SUN)), 0.0), 40.0));
#endif
#ifdef USE_INSTANCING
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
#else
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
#endif
}`;

const fragmentShader = lookGlsl + '#ifdef SHADOWED\n' + ownShadowFragment + '#endif\n' + /* glsl */`
uniform vec3 uGlow;
uniform float uOpacity;
varying vec3 vColor, vNormalW, vSheen;
varying vec4 vHaze;
#ifdef FLAT_SHADING
varying vec3 vToEye;
#endif
#ifdef PAINT_MAP
uniform sampler2D uMap;
varying vec2 vUv;
#endif
void main() {
  vec3 color = vColor;
#ifdef PAINT_MAP
  vec4 texel = texture2D(uMap, vUv);
  color *= texel.rgb;
#endif
#ifdef BAKED
  vec3 c = color * 1.75;
#else
#ifdef FLAT_SHADING
  vec3 n = normalize(cross(dFdx(vToEye), dFdy(vToEye)));
  if (dot(n, vToEye) < 0.0) n = -n;
#else
  vec3 n = normalize(vNormalW) * (gl_FrontFacing ? 1.0 : -1.0);
#endif
#ifdef SHADOWED
  float lit = ownShadow(1.0);
  vec3 c = color * (SUN_COLOR * (SUN_SHARE * lit * max(dot(n, SUN), 0.0)) + ambient(n, 0.8)) + vSheen * (0.4 + 0.6 * lit);
#else
  vec3 c = color * (SUN_COLOR * SUN_SHARE * max(dot(n, SUN), 0.0) + ambient(n, 0.92)) + vSheen;
#endif
#endif
  c += uGlow;
  gl_FragColor = vec4(finish(mix(c, vHaze.rgb, vHaze.a)), uOpacity
#ifdef PAINT_MAP
    * texel.a
#endif
  );
}`;

/**
 * Paint under the world's one sun, sky and haze (ADR 87). It takes the place of Three's lit materials: it needs no
 * lights in the scene and does the slow parts at the corners of the triangles.
 */
export class PaintMaterial extends ShaderMaterial {
  readonly color: Color;
  readonly emissive: Color;
  private glowStrength: number;

  constructor(parameters: PaintParameters = {}) {
    const { color = 0xffffff, emissive = 0, emissiveIntensity = 1, vertexColors = false, flatShading = false, baked = false,
      gloss = 0.35, shadowed = false, map = null, side = FrontSide, opacity = 1, ...rest } = parameters;
    const base = new Color(color), glow = new Color(emissive);
    super({
      vertexShader, fragmentShader, vertexColors, side, ...rest,
      defines: {
        ...(flatShading ? { FLAT_SHADING: 1 } : {}), ...(baked ? { BAKED: 1 } : {}),
        ...(shadowed ? { SHADOWED: 1 } : {}), ...(map ? { PAINT_MAP: 1 } : {}),
      },
      uniforms: {
        uColor: { value: base }, uGlow: { value: new Color() }, uGloss: { value: gloss },
        uOpacity: { value: opacity }, uMap: { value: map },
      },
    });
    this.color = base;
    this.emissive = glow;
    this.glowStrength = emissiveIntensity;
    this.opacity = opacity;
    this.refreshGlow();
    if (shadowed) castOn(this);
  }

  get emissiveIntensity() { return this.glowStrength; }
  set emissiveIntensity(value: number) {
    this.glowStrength = value;
    this.refreshGlow();
  }

  /** Call after changing `emissive`. A glow of 1 shows as its own colour on the screen. */
  refreshGlow() {
    this.uniforms.uGlow.value.copy(this.emissive).multiplyScalar(this.glowStrength * 1.75);
  }

  setOpacity(value: number) { this.opacity = this.uniforms.uOpacity.value = value; }
}

/** Paint for a part built into a cabin or cockpit. `client/dress.ts` redraws it in the aircraft's trim. */
export function rolePaint(role: Role, color: number, side: Side = FrontSide) {
  const material = new PaintMaterial({ color, side });
  material.userData.role = role;
  return material;
}

import { Color, ShaderMaterial } from '@iwsdk/core';
import { lookGlsl } from './light.ts';
import { noiseTexture } from './noise.ts';

const vertexShader = lookGlsl + /* glsl */`
varying vec3 vNormalW, vToEye, vBall;
varying vec4 vHaze;
varying float vLeft;
void main() {
  vBall = position;
  vLeft = 1.0;
#ifdef USE_INSTANCING_COLOR
  vLeft = instanceColor.r;
  // Each ball shows its own part of the noise.
  vBall += instanceMatrix[0].xyz * 3.0;
#endif
  mat4 place = modelMatrix;
#ifdef USE_INSTANCING
  place = modelMatrix * instanceMatrix;
#endif
  vec4 world = place * vec4(position, 1.0);
  // Round balls: the normal is the way out from the middle, whatever the ball's shape.
  vNormalW = mat3(place) * position;
  vToEye = cameraPosition - world.xyz;
  vHaze = hazeTo(world.xyz, cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const fragmentShader = lookGlsl + /* glsl */`
uniform vec3 uColor;
uniform float uOpacity;
uniform sampler2D uNoise;
varying vec3 vNormalW, vToEye, vBall;
varying vec4 vHaze;
varying float vLeft;
void main() {
  vec3 n = normalize(vNormalW);
  float facing = max(dot(n, normalize(vToEye)), 0.0);
  // Billows: noise from two sides, blended so no seam shows.
  vec3 side = n * n;
  float billow = (texture2D(uNoise, vBall.zy * 0.37 + 0.31).g * side.x + texture2D(uNoise, vBall.xz * 0.37).g * side.y + texture2D(uNoise, vBall.xy * 0.37 + 0.67).g * side.z);
  float edge = clamp(facing + (billow - 0.5) * 1.1, 0.0, 1.0);
#ifdef FIRE
  // White hot in the middle, cooling to its own colour at the edge.
  float heat = smoothstep(0.25, 0.75, billow) * facing;
  vec3 c = mix(uColor * vec3(0.55, 0.30, 0.2), uColor * 2.6 + vec3(1.4, 0.9, 0.3) * heat, clamp(heat * 1.5, 0.0, 1.0));
#else
  vec3 c = uColor * (SUN_COLOR * SUN_SHARE * max(dot(n, SUN) * 0.7 + 0.3, 0.0) + ambient(n, 1.0)) * (0.7 + 0.6 * billow);
#endif
#ifdef FIRE
  // Fading fire breaks up into smaller patches.
  float alpha = smoothstep(0.08, 0.40, edge - (1.0 - uOpacity) * 0.95);
#else
  float alpha = uOpacity * vLeft * smoothstep(0.08, 0.75, edge - (1.0 - vLeft) * 0.35);
#endif
  c = mix(c, vHaze.rgb, vHaze.a);
  gl_FragColor = vec4(finish(c), alpha);
}`;

/**
 * Smoke and fire on plain balls, with ragged edges: `fire` glows, and smoke takes the sun and sky. An instance's colour,
 * where there is one, is how much of that puff is left.
 */
export class PuffMaterial extends ShaderMaterial {
  readonly color: Color;

  constructor({ color, fire = false, opacity = 1 }: { color: number; fire?: boolean; opacity?: number }) {
    const shade = new Color(color);
    super({
      vertexShader, fragmentShader, transparent: true, depthWrite: false, defines: fire ? { FIRE: 1 } : {},
      uniforms: { uColor: { value: shade }, uOpacity: { value: opacity }, uNoise: { value: noiseTexture() } },
    });
    this.color = shade;
  }

  setOpacity(value: number) { this.uniforms.uOpacity.value = value; }
}

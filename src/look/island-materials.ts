import { ShaderMaterial } from '@iwsdk/core';
import { lookGlsl } from './light.ts';
import { noiseTexture, reliefTexture } from './noise.ts';
import { lookTime, waterGlsl } from './water.ts';

// The two training islands' ground and sea. Hollow Coast paints its own from baked maps (`coast-ground.ts`); these are
// small enough to carry their colours at the corners of their triangles, and share its grain, rock and water.

export function landMaterial() {
  const material = new ShaderMaterial({
    vertexColors: true,
    uniforms: { uRelief: { value: reliefTexture() } },
    vertexShader: lookGlsl + /* glsl */`
varying highp vec3 vWorld;
varying vec3 vNormalW, vColor;
varying vec4 vHaze;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormalW = mat3(modelMatrix) * normal;
  vColor = color;
  vHaze = hazeTo(vWorld, cameraPosition);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: lookGlsl + /* glsl */`
uniform sampler2D uRelief;
varying highp vec3 vWorld;
varying vec3 vNormalW, vColor;
varying vec4 vHaze;
void main() {
  float distance = length(cameraPosition - vWorld), near = exp(-distance / 420.0), close = exp(-distance / 110.0);
  vec4 mid = texture2D(uRelief, vWorld.xz / 97.0), fine = texture2D(uRelief, vWorld.xz / 13.0);
  vec3 n = normalize(vNormalW);
  vec3 a = vColor * (1.0 + (mid.g - 0.5) * 0.30 + (mid.r - 0.5) * 0.24 * (0.5 + 0.5 * near) + (fine.r - 0.5) * 0.36 * close);
  float rocky = smoothstep(0.16, 0.34, 1.0 - n.y + (mid.r - 0.5) * 0.12), bump = (mid.a - 0.5) * near + (fine.a - 0.5) * 1.6 * close;
  if (rocky > 0.0) {
    vec4 rock = texture2D(uRelief, (abs(n.x) > abs(n.z) ? vWorld.zy : vWorld.xy) / vec2(155.0, 66.0));
    float bed = sin(vWorld.y * 0.42 + rock.g * 9.0) * 0.5 + 0.5;
    a = mix(a, mix(a, vec3(0.42, 0.33, 0.24), 0.6) * (0.74 + 0.08 * bed + 0.44 * rock.g), rocky);
    bump += (rock.a - 0.5) * 2.0 * rocky;
  }
  vec3 c = a * (SUN_COLOR * SUN_SHARE * max(dot(n, SUN) + bump, 0.0) + ambient(n, 0.92));
  gl_FragColor = vec4(finish(mix(c, vHaze.rgb, vHaze.a)), 1.0);
}`,
  });
  material.name = 'Island ground';
  return material;
}

/** The sea round an island. Its `shoal` attribute runs from 1 at the beach to 0 in deep water. */
export function seaMaterial() {
  const material = new ShaderMaterial({
    uniforms: { uNoise: { value: noiseTexture() }, uTime: lookTime },
    vertexShader: /* glsl */`
attribute float shoal;
varying highp vec3 vWorld;
varying float vShoal;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vShoal = shoal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: lookGlsl + /* glsl */`
uniform sampler2D uNoise;
varying highp vec3 vWorld;
varying float vShoal;
${waterGlsl}
void main() {
  vec4 broad = texture2D(uNoise, vWorld.xz / 420.0), fine = texture2D(uNoise, vWorld.xz / 37.0);
  float shoal = clamp(vShoal + (broad.g - 0.5) * 0.36 * smoothstep(0.0, 0.12, vShoal) * (1.0 - vShoal), 0.0, 1.0);
  vec3 body = mix(mix(vec3(0.007, 0.120, 0.262), vec3(0.023, 0.366, 0.434), smoothstep(0.0, 0.55, shoal)), vec3(0.212, 0.716, 0.578), smoothstep(0.55, 1.0, shoal));
  vec3 c = waterColor(body, vWorld, cameraPosition, 1.0);
  float surf = smoothstep(0.90, 0.985, vShoal + (fine.r - 0.5) * 0.12 + 0.012 * sin(uTime * 0.7 + broad.r * 20.0));
  c = mix(c, vec3(0.8) * (SUN_COLOR * 0.24 + SKY_LIGHT * 0.55), surf * 0.85);
  // The far sea is a few long triangles, so its haze is worked out here.
  vec4 haze = hazeTo(vWorld, cameraPosition);
  gl_FragColor = vec4(finish(mix(c, haze.rgb, haze.a)), 1.0);
}`,
  });
  material.name = 'Island sea';
  return material;
}

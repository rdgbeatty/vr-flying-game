import { Color, DoubleSide, ShaderMaterial, Vector3, type Texture } from '@iwsdk/core';
import { lookGlsl, mediumPrecision } from './light.ts';

// Printed faces in the cockpit: dials, needles, plates. The canvases draw every dial in the same dark colours, and this
// turns them black with cream marks or cream with dark marks, lit by the sky and by their own small lamps.

/** Set from the aircraft's trim. 1 is cream. */
export const dialPaper = { value: 0 };

export type Print = 'dial' | 'plate' | 'needle' | 'hub';

interface PrintOptions {
  map?: Texture | null;
  color?: number;
  /** An attitude dial's horizon, seen through the clear part of `map`. `uTurn` turns it by a bank and slides it by a pitch. */
  card?: Texture;
}

export function printMaterial(kind: Print, { map = null, color = 0xffffff, card }: PrintOptions = {}) {
  const picture = card?.image as { width: number; height: number } | undefined;
  return new ShaderMaterial({
    side: DoubleSide,
    defines: { [kind.toUpperCase()]: 1, ...(picture ? { CARD: `vec2(${picture.width}.0, ${picture.height}.0)` } : {}) },
    uniforms: { uMap: { value: map }, uInk: { value: new Color(color) }, uCream: dialPaper,
      ...(card ? { uCard: { value: card }, uTurn: { value: new Vector3(1, 0, 0) } } : {}) },
    vertexShader: lookGlsl + /* glsl */`
uniform highp float uCream;
varying highp vec2 vPlace;
#ifdef CARD
uniform highp vec3 uTurn;
varying highp vec2 vCard;
#endif
varying vec3 vLight;
void main() {
  vec3 n = normalize(mat3(modelMatrix) * normal), v = normalize(cameraPosition - (modelMatrix * vec4(position, 1.0)).xyz);
  if (dot(n, v) < 0.0) n = -n;
  vPlace = uv;
#ifdef CARD
  // uTurn is the bank's cosine and sine in dial pixels, and how far the pitch has moved the horizon down.
  highp vec2 at = uv - 0.5;
  vCard = vec2(uTurn.x * at.x - uTurn.y * at.y, uTurn.y * at.x + uTurn.x * at.y + uTurn.z) / CARD + 0.5;
#endif
#if defined(NEEDLE) || defined(HUB)
  float lamp = 0.775;
#else
  float lamp = mix(0.325, 0.15, uCream);
#endif
  vLight = SUN_COLOR * (SUN_SHARE * 0.6 * max(dot(n, SUN), 0.0)) + SKY_LIGHT * 0.62 + GROUND_LIGHT * 0.3 + lamp;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
    fragmentShader: mediumPrecision + lookGlsl + /* glsl */`
uniform mediump sampler2D uMap;
uniform vec3 uInk;
uniform highp float uCream;
varying highp vec2 vPlace;
varying vec3 vLight;
#ifdef CARD
uniform mediump sampler2D uCard;
varying highp vec2 vCard;
#endif
void main() {
#if defined(DIAL)
  vec4 face = texture2D(uMap, vPlace);
#ifdef CARD
  face.rgb = mix(texture2D(uCard, vCard).rgb, face.rgb, face.a);
#endif
  vec3 a = face.rgb;
  float level = dot(a, vec3(0.3, 0.6, 0.1)), most = max(a.r, max(a.g, a.b)), r = length(vPlace - 0.5) * 2.0;
  // The horizon's sky, earth and markers keep their own colours. Everything else is paper and ink.
  float colour = smoothstep(0.38, 0.60, (most - min(a.r, min(a.g, a.b))) / max(most, 0.001)) * smoothstep(0.03, 0.07, most);
  vec3 black = mix(mix(vec3(0.0078), vec3(0.90, 0.87, 0.76), smoothstep(0.06, 0.75, level)), a * 1.05, colour);
  vec3 paper = mix(vec3(0.86, 0.74, 0.52), vec3(0.78, 0.62, 0.38), smoothstep(0.4, 1.0, r));
  vec3 cream = mix(mix(paper, vec3(0.03, 0.07, 0.10), smoothstep(0.04, 0.45, level)), a * vec3(1.35, 1.2, 1.05), colour);
  a = mix(black, cream, uCream) * (1.0 - 0.45 * smoothstep(0.80, 1.0, r));
#elif defined(NEEDLE)
  vec3 a = mix(vec3(0.90, 0.82, 0.60), vec3(0.58, 0.045, 0.016), uCream);
#elif defined(HUB)
  vec3 a = vec3(0.008, 0.010, 0.011);
#else
  vec3 a = texture2D(uMap, vPlace).rgb * uInk;
#endif
  vec3 c = a * vLight + 0.010;
#ifdef DIAL
  // The glass over a dial catches a crescent of sky.
  c += vec3(0.030, 0.042, 0.062) * smoothstep(0.43, 0.41, length(vPlace - 0.5)) * smoothstep(0.40, 0.44, length(vPlace - vec2(0.56, 0.42)));
#endif
  gl_FragColor = vec4(finish(c), 1.0);
}`,
  });
}

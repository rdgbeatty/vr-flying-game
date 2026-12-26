import {
  GLSL3, LinearFilter, LinearMipmapLinearFilter, Mesh, NoColorSpace, OrthographicCamera, PlaneGeometry, RepeatWrapping, Scene,
  ShaderMaterial, WebGLArrayRenderTarget, type Texture, type WebGLRenderer,
} from '@iwsdk/core';
import { lookGlsl, mediumPrecision } from './light.ts';
import { noiseTexture } from './noise.ts';
import { castOn, ownShadowFragment, ownShadowVertex } from './own-shadow.ts';

// One material for everything built into a cockpit. Colour, wear and shine sit at the corners, so a whole cockpit is one
// draw, and light is worked out there too. A pixel reads one pattern and the shadow, which is what a headset can afford.

/** The pattern sheets, and how many metres one repeat of each covers. */
export const patterns = { riveted: 0, plain: 1, leather: 2, crackle: 3, walnut: 4 } as const;
export const patternSize = [0.68, 0.68, 0.36, 0.36, 1.1] as const;
const pixels = 1024;

/**
 * Draws the patterns. Red is the part that is always there, green is grime that shows with wear, and alpha is how
 * readily paint chips off. Red and green are half brightness at rest.
 */
const patternShader = /* glsl */`
precision highp float;
precision highp int;
uniform sampler2D uNoise;
uniform int uLayer;
in vec2 vUv;
out vec4 color;
float ln(float x, float w) { return 1.0 - smoothstep(w, w + 0.0010, abs(x)); }
float centred(float x, float s) { return (fract(x / s) - 0.5) * s; }
void main() {
  vec2 q = vUv;
  vec4 broad = texture(uNoise, q + 0.13), mid = texture(uNoise, q * 3.0), fine = texture(uNoise, q * 15.0);
  float always = 1.0, grime = 1.0, chip = 0.0;
  if (uLayer < 2) {
    grime = 1.0 + (broad.g - 0.5) * 0.45 + (mid.r - 0.5) * 0.25;
    chip = mid.r * 0.45 + broad.g * 0.35 + fine.r * 0.20;
    if (uLayer == 0) {
      // Riveted panels: an upright seam every 34 cm and one level seam, with a rivet every 34 mm either side.
      vec2 p = q * 0.68;
      float up = centred(p.x, 0.34), level = p.y - 0.16;
      vec2 a = vec2(centred(p.x, 0.034), min(abs(level - 0.013), abs(level + 0.013))), b = vec2(abs(up) - 0.012, centred(p.y, 0.034));
      float rivet = 1.0 - smoothstep(0.0026, 0.0036, min(length(a), length(b)));
      float side = length(a) < length(b) ? sign(level) * (abs(level) - 0.013) : b.y;
      always = (1.0 - 0.45 * max(ln(up, 0.0010), ln(level, 0.0010))) * (1.0 + rivet * mix(-0.30, 0.34, smoothstep(-0.003, 0.003, side)));
    }
  } else if (uLayer == 2) {
    vec4 grain = texture(uNoise, q * 8.0), here = texture(uNoise, q * 8.0 + vec2(0.004, -0.007));
    always = (1.0 + (grain.b - 0.4) * 0.34) * (1.0 + (grain.r - here.r) * 1.6);
    grime = 1.0 + (texture(uNoise, q * 2.0).r - 0.5) * 0.4;
  } else if (uLayer == 3) {
    vec4 grain = texture(uNoise, q * 8.0), here = texture(uNoise, q * 8.0 + vec2(0.004, -0.007)), tiny = texture(uNoise, q * 13.0);
    always = 1.0 + (grain.r - 0.5) * 0.16 + (grain.r - here.r) * 0.9;
    grime = 1.0 + (grain.r - 0.5) * 0.5 + (tiny.r - 0.5) * 0.4 + (broad.g - 0.5) * 0.3;
  } else {
    // Walnut: rings stretched along the grain. The grain runs along x.
    float bow = texture(uNoise, vec2(q.x, q.y)).g - 0.5, wave = sin(q.x * 6.2831853) * 0.35;
    float ring = sin((q.y * 11.0 + bow * 1.5) * 6.2831853 + wave * 9.0) * 0.5 + 0.5;
    ring = ring * ring * (3.0 - 2.0 * ring);
    float pore = texture(uNoise, vec2(q.x * 2.0, q.y * 44.0)).r;
    always = mix(0.66, 1.12, ring * 0.55 + broad.g * 0.4) * (0.80 + 0.40 * pore);
    grime = 1.0 + smoothstep(0.60, 0.80, broad.r * 0.5 + mid.r * 0.5 + 0.1) * 0.4;
  }
  color = vec4(always * 0.5, grime * 0.5, 0.0, chip);
}`;

const sheets: { value: Texture | null } = { value: null };

/** Draws the pattern sheets once, on the graphics card. */
export function drawPatterns(renderer: WebGLRenderer) {
  if (sheets.value) return;
  const target = new WebGLArrayRenderTarget(pixels, pixels, patternSize.length, { depthBuffer: false });
  const { texture } = target;
  texture.name = 'Cockpit patterns';
  texture.colorSpace = NoColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  const material = new ShaderMaterial({
    glslVersion: GLSL3, depthTest: false, depthWrite: false, uniforms: { uNoise: { value: noiseTexture() }, uLayer: { value: 0 } },
    vertexShader: 'out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: patternShader,
  });
  const scene = new Scene(), quad = new Mesh(new PlaneGeometry(2, 2), material), camera = new OrthographicCamera();
  quad.frustumCulled = false;
  scene.add(quad);
  const previous = renderer.getRenderTarget(), xr = renderer.xr.enabled;
  renderer.xr.enabled = false;
  for (let layer = 0; layer < patternSize.length; layer++) {
    material.uniforms.uLayer.value = layer;
    renderer.setRenderTarget(target, layer);
    renderer.render(scene, camera);
  }
  renderer.setRenderTarget(previous);
  renderer.xr.enabled = xr;
  quad.geometry.dispose();
  material.dispose();
  sheets.value = texture;
}

/**
 * The geometry comes from `client/dress.ts`: `tint` is the colour's square root and the wear, `grain` the pattern's
 * coordinates and sheet, `finishing` the polish, how metallic the part is and whether its paint chips, and `closed` how hidden from the sky a
 * corner is.
 */
export const interiorMaterial = castOn(new ShaderMaterial({
  uniforms: { uPattern: sheets },
  vertexShader: lookGlsl + ownShadowVertex + /* glsl */`
attribute vec4 tint, finishing;
attribute vec3 grain;
attribute float closed;
varying highp vec3 vGrain;
varying vec3 vTint, vSun, vFill, vSheen, vNormalW, vHalf;
varying vec4 vWorn;
varying vec2 vShine;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vec3 n = normalize(mat3(modelMatrix) * normal), v = normalize(cameraPosition - world.xyz);
  float open = 0.02 + 0.98 * (1.0 - closed), polish = finishing.x, metal = finishing.y, wear = tint.a, dull = 1.0 - metal * 0.85;
  vTint = tint.rgb * tint.rgb;
  vGrain = grain;
  float edge = pow(1.0 - clamp(dot(n, v), 0.02, 1.0), 5.0);
  // Light bounces around a cabin, so its darkest corners keep some of the wall's colour.
  vec3 bounce = 1.25 * (SKY_LIGHT * 0.20 + SUN_COLOR * 0.060) * mix(vec3(1.0), vTint / max(max(vTint.r, vTint.g), max(vTint.b, 0.05)), 0.35);
  vec3 mirrored = around(reflect(-v, n)) * mix(0.3, 1.15, polish);
  vSun = SUN_COLOR * SUN_SHARE * max(dot(n, SUN), 0.0) * dull;
  vFill = mix(bounce * 0.35 * dull, (ambient(n, 0.95) + bounce) * dull + mirrored * metal, open);
  vSheen = mirrored * (0.04 + 0.96 * edge * polish) * dull * open * open;
  float narrow = max(1.0 - polish, 0.16);
  narrow = narrow * narrow * narrow * narrow;
  vShine = vec2(min(900.0, 2.88 / narrow), min(6.0, 0.32 / (3.1416 * narrow)) * mix(0.04, 0.35, metal) * min(max(dot(n, SUN), 0.0) * 4.0, 1.0));
  vNormalW = n;
  vHalf = normalize(v + SUN);
  // How much grime shows, where paint starts to chip, and whether this part can.
  vWorn = vec4(mix(0.22, 1.0, wear), mix(0.90, 0.725, wear), finishing.z, open);
  placeShadow(world.xyz, n);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
  fragmentShader: mediumPrecision + 'precision mediump sampler2DArray;\n' + lookGlsl + ownShadowFragment + /* glsl */`
uniform mediump sampler2DArray uPattern;
varying highp vec3 vGrain;
varying vec3 vTint, vSun, vFill, vSheen, vNormalW, vHalf;
varying vec4 vWorn;
varying vec2 vShine;
void main() {
  vec4 p = texture(uPattern, vGrain);
  vec3 a = vTint * (p.r * 2.0) * (1.0 + (p.g * 2.0 - 1.0) * vWorn.x);
  a = mix(a, vec3(0.20, 0.21, 0.20), clamp((p.a - vWorn.y) * 30.0, 0.0, 1.0) * vWorn.z);
  float lit = ownShadow(vWorn.w), h = dot(vNormalW, vHalf) * inversesqrt(dot(vNormalW, vNormalW) * dot(vHalf, vHalf));
  vec3 c = a * (vSun * lit + vFill) + vSheen + SUN_COLOR * (exp2((h - 1.0) * vShine.x) * vShine.y * lit);
  gl_FragColor = vec4(finish(c), 1.0);
}`,
}));
interiorMaterial.name = 'Cockpit interior';

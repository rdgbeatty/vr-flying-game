import { BackSide, LinearFilter, Mesh, NoColorSpace, RepeatWrapping, ShaderMaterial, SphereGeometry, type Texture } from '@iwsdk/core';
import { lookGlsl } from './light.ts';

/** The painted sky: `public/look/sky.jpg`, all the way round and from the horizon to straight up, in display colours. */
const picture: { value: Texture | null } = { value: null };

/** Until the picture arrives the dome shows the same sky without clouds. */
export function createSky() {
  const material = new ShaderMaterial({
    side: BackSide, depthWrite: false, uniforms: { uSky: picture }, defines: { PLAIN: 1 },
    vertexShader: /* glsl */`
varying vec3 vDirection;
varying float vTurn;
void main() {
  vDirection = position;
  vTurn = uv.x;
  vec4 place = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0);
  gl_Position = place.xyww;
}`,
    fragmentShader: lookGlsl + /* glsl */`
uniform sampler2D uSky;
varying vec3 vDirection;
varying float vTurn;
void main() {
#ifdef PLAIN
  gl_FragColor = vec4(finish(skyColor(normalize(vDirection))), 1.0);
#else
  gl_FragColor = vec4(texture2D(uSky, vec2(vTurn, clamp(asin(clamp(vDirection.y, 0.0, 1.0)) / 1.5707963, 0.002, 0.998))).rgb, 1.0);
#endif
}`,
  });
  const sky = new Mesh(new SphereGeometry(1, 96, 48), material);
  sky.name = 'Sky';
  sky.frustumCulled = false;
  // After everything solid, so the headset skips the sky behind it.
  sky.renderOrder = 10;
  return sky;
}

export function paintSky(sky: Mesh<SphereGeometry, ShaderMaterial>, texture: Texture) {
  texture.colorSpace = NoColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.generateMipmaps = false;
  texture.minFilter = LinearFilter;
  picture.value = texture;
  delete sky.material.defines.PLAIN;
  sky.material.needsUpdate = true;
}

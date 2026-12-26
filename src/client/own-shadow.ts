import {
  DepthFormat, DepthTexture, DoubleSide, LessEqualCompare, LinearFilter, Matrix4, Mesh, Object3D, OrthographicCamera, Quaternion,
  Scene, ShaderMaterial, UnsignedIntType, Vector3, WebGLRenderTarget, type WebGLRenderer,
} from '@iwsdk/core';
import { sunDirection } from '../look/light.ts';
import { ownShadow, setShadowEdge, type ShadowEdge } from '../look/own-shadow.ts';

// The sun's shadow inside the player's own cockpit: a depth picture of the parts round the seat, taken from the sun. It
// lives in the aircraft's frame, so it is only drawn again when the aircraft or the seat has turned.

const size = 1024;
/** Half the width of the lit box round the seat, in metres. */
const reach = 2.1;
/** Turning less than about a tenth of a degree keeps the last picture. */
const still = 1 - 1.5e-6;

/** Fills only the depth of a picture. Shared with the corner shading. */
export const depthOnly = new ShaderMaterial({
  side: DoubleSide, colorWrite: false,
  vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }',
});

export class OwnShadow {
  private readonly target = new WebGLRenderTarget(size, size, { depthTexture: new DepthTexture(size, size, UnsignedIntType) });
  private readonly camera = new OrthographicCamera(-reach, reach, reach, -reach, 0.1, reach * 4);
  private readonly scene = new Scene();
  private casters: { proxy: Mesh; source: Mesh }[] = [];
  private stale = true;
  private readonly sun = new Vector3();
  private readonly drawnSun = new Vector3();
  private readonly drawnSeat = new Quaternion();
  private readonly seat = new Quaternion();
  private readonly inverse = new Quaternion();
  private readonly toAircraft = new Matrix4();
  private readonly toMap = new Matrix4();
  private readonly half = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  private edge: ShadowEdge = 'off';
  /** Pictures drawn, for tests and measurements. */
  draws = 0;

  constructor() {
    const depth = this.target.depthTexture!;
    depth.format = DepthFormat;
    depth.compareFunction = LessEqualCompare;
    depth.minFilter = depth.magFilter = LinearFilter;
    // One clear texel all round, so everything outside the box reads as lit.
    this.target.viewport.set(1, 1, size - 2, size - 2);
    this.scene.matrixWorldAutoUpdate = false;
    this.camera.matrixWorldAutoUpdate = false;
  }

  set quality(edge: ShadowEdge) {
    this.edge = edge;
    this.stale = true;
    // The shaders only look for the picture once there is one.
    if (edge === 'off' || ownShadow.map.value) setShadowEdge(edge);
  }

  /** The parts that cast, in the seat or on the aircraft. */
  setCasters(sources: readonly Mesh[]) {
    this.scene.clear();
    this.casters = sources.map((source) => {
      const proxy = new Mesh(source.geometry, depthOnly);
      proxy.matrixAutoUpdate = proxy.matrixWorldAutoUpdate = false;
      proxy.frustumCulled = false;
      this.scene.add(proxy);
      return { proxy, source };
    });
    this.stale = true;
  }

  /** Call once a frame before the world is drawn. `eye` is the seat's eye in the aircraft's frame. */
  update(renderer: WebGLRenderer, aircraft: Object3D, cockpit: Object3D, eye: readonly [number, number, number]) {
    if (this.edge === 'off' || !this.casters.length) return;
    aircraft.updateWorldMatrix(true, false);
    this.toAircraft.copy(aircraft.matrixWorld).invert();
    this.inverse.copy(aircraft.quaternion).invert();
    this.sun.copy(sunDirection).applyQuaternion(this.inverse);
    this.seat.copy(this.inverse).multiply(cockpit.quaternion);
    if (this.stale || this.sun.dot(this.drawnSun) < still || Math.abs(this.seat.dot(this.drawnSeat)) < still) {
      this.draw(renderer, eye);
    }
    ownShadow.matrix.value.multiplyMatrices(this.toMap, this.toAircraft);
  }

  private draw(renderer: WebGLRenderer, [x, y, z]: readonly [number, number, number]) {
    const { camera, sun, target } = this;
    this.stale = false;
    this.drawnSun.copy(sun);
    this.drawnSeat.copy(this.seat);
    camera.up.set(0, Math.abs(sun.y) > 0.9 ? 0 : 1, Math.abs(sun.y) > 0.9 ? 1 : 0);
    camera.position.set(x, y - 0.25, z - 0.25);
    camera.lookAt(camera.position.x - sun.x, camera.position.y - sun.y, camera.position.z - sun.z);
    camera.position.addScaledVector(sun, reach * 2);
    camera.updateMatrix();
    camera.matrixWorld.copy(camera.matrix);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    this.toMap.multiplyMatrices(this.half, camera.projectionMatrix).multiply(camera.matrixWorldInverse);
    for (const { proxy, source } of this.casters) {
      source.updateWorldMatrix(true, false);
      proxy.matrixWorld.multiplyMatrices(this.toAircraft, source.matrixWorld);
    }
    const previous = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), level = renderer.getActiveMipmapLevel();
    const xr = renderer.xr.enabled;
    renderer.xr.enabled = false;
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(this.scene, camera);
    renderer.setRenderTarget(previous, face, level);
    renderer.xr.enabled = xr;
    this.draws++;
    if (!ownShadow.map.value) {
      ownShadow.map.value = target.depthTexture;
      setShadowEdge(this.edge);
    }
  }

  /** Makes an empty picture before the first flight, because the shaders compile again once there is one. */
  ready(renderer: WebGLRenderer) {
    if (this.edge === 'off' || ownShadow.map.value) return;
    this.draw(renderer, [0, 0, 0]);
    this.clear();
  }

  /** Lights everything: no seat, or a view from outside. */
  clear() {
    // Every place in the world reads the clear texel in the corner.
    ownShadow.matrix.value.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1);
    this.stale = true;
  }
}

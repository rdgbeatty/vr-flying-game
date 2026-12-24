import { Frustum, Matrix4, Sphere, type Camera, type Object3D } from '@iwsdk/core';

/**
 * Whether a cockpit screen could be in view, so its drawing can wait while nobody is looking. In VR the camera carries
 * the headset pose and a projection that covers both eyes, from the last frame.
 */
export class ViewCheck {
  private readonly viewProjection = new Matrix4();
  private readonly frustum = new Frustum();
  private readonly face = new Sphere();

  sees(camera: Camera, screen: Object3D, radius: number) {
    this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.viewProjection);
    screen.getWorldPosition(this.face.center);
    this.face.radius = radius;
    return this.frustum.intersectsSphere(this.face);
  }
}

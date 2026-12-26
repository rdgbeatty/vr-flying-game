/** Open water: ripples that drift, the sky mirrored in them, and the sun's glitter. Needs `lookGlsl` and `uNoise`. */
export const waterGlsl = /* glsl */`
uniform float uTime;
vec3 waterColor(vec3 body, highp vec3 world, vec3 eye, float lit) {
  vec3 v = eye - world;
  float away = length(v);
  v /= away;
  // Ripples close by give way to long swells further off, where repeating ripples would show as a pattern.
  vec4 r = mix(texture2D(uNoise, world.xz / 61.0 + uTime * 0.004),
    texture2D(uNoise, mat2(0.8, 0.6, -0.6, 0.8) * world.xz / 1170.0 - uTime * 0.0007), smoothstep(120.0, 900.0, away) * 0.92);
  vec3 n = normalize(vec3((r.a - 0.5) * 0.16, 1.0, (r.g - 0.5) * 0.16)), q = reflect(-v, n);
  float f = 0.02 + 0.5 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  vec3 c = body * (SUN_COLOR * 0.17 * lit + SKY_LIGHT * 0.62) * (0.9 + 0.2 * r.a);
  c = mix(c, mix(MID_SKY, ZENITH, clamp(q.y * 1.6, 0.0, 1.0)), f);
  return c + SUN_COLOR * pow(max(dot(q, SUN), 0.0), 90.0) * 0.5 * lit;
}
`;

/** Seconds since the game started, for everything that drifts. The game advances it once a frame. */
export const lookTime = { value: 0 };

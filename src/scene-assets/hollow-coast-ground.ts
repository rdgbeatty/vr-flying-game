import {
  ClampToEdgeWrapping, Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshBasicMaterial, RGFormat,
  UnsignedByteType, Vector2,
} from '@iwsdk/core';
import type { Point } from '../shared/terrain/shapes.ts';
import { smoothstep } from '../shared/terrain/shapes.ts';
import {
  coastZ, fbm, hollowCoastArea, hollowCoastGround, hollowCoastPads, hollowCoastRunways, longValley, millbridge,
  outsideArea, riverHalfWidth, seaFloor, slot, table, valleyFloor,
  valueNoise,
} from '../shared/terrain/hollow-coast.ts';
import {
  hollowCoastAprons, hollowCoastRiver, hollowCoastRoads, hollowCoastServicePoints,
} from '../shared/terrain/hollow-coast-sites.ts';
import { contactShade } from './hollow-coast-planting.ts';
import { detailMetres, makeCoastDetail } from './hollow-coast-detail.ts';

// Hollow Coast's ground: the colours of each terrain vertex, and a mask that paints roads, paving and the river into
// the terrain material. Painting them in, rather than laying ribbons over the ground, leaves no coplanar surfaces to
// fight in the depth buffer at 18 km.

// --- Road and river mask --------------------------------------------------------------------------------------------

/** The mask's texel spacing in metres, and the area it covers. */
const maskSpacing = 4;
const maskMargin = 72;
const maskOrigin = new Vector2(hollowCoastArea.west - maskMargin, hollowCoastArea.north - maskMargin);
const maskColumns = (hollowCoastArea.east - hollowCoastArea.west + 2 * maskMargin) / maskSpacing;
const maskRows = (hollowCoastArea.south - hollowCoastArea.north + 2 * maskMargin) / maskSpacing;
const maskSize = new Vector2(maskColumns * maskSpacing, maskRows * maskSpacing);
// Each channel stores the signed distance to the painted edge, 8 steps a metre around 128, so edges stay sharp
// between texels.
const encode = (distance: number) => Math.max(0, Math.min(255, Math.round(128 + distance * 8)));
const reach = 15;

function stamp(data: Uint8Array, channel: number, x0: number, z0: number, x1: number, z1: number,
  distance: (x: number, z: number) => number) {
  const c0 = Math.max(0, Math.floor((x0 - reach - maskOrigin.x) / maskSpacing));
  const c1 = Math.min(maskColumns - 1, Math.ceil((x1 + reach - maskOrigin.x) / maskSpacing));
  const r0 = Math.max(0, Math.floor((z0 - reach - maskOrigin.y) / maskSpacing));
  const r1 = Math.min(maskRows - 1, Math.ceil((z1 + reach - maskOrigin.y) / maskSpacing));
  for (let row = r0; row <= r1; row++) for (let col = c0; col <= c1; col++) {
    const value = encode(distance(maskOrigin.x + (col + 0.5) * maskSpacing, maskOrigin.y + (row + 0.5) * maskSpacing));
    const i = (row * maskColumns + col) * 2 + channel;
    if (value < data[i]) data[i] = value;
  }
}

function stampPath(data: Uint8Array, channel: number, points: readonly Point[], half: number | readonly number[]) {
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i];
    const dx = bx - ax, dz = bz - az, length2 = dx * dx + dz * dz || 1;
    const start = typeof half === 'number' ? half : half[i - 1], end = typeof half === 'number' ? half : half[i];
    const extent = Math.max(start, end);
    stamp(data, channel, Math.min(ax, bx) - extent, Math.min(az, bz) - extent, Math.max(ax, bx) + extent, Math.max(az, bz) + extent,
      (x, z) => {
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / length2));
        return Math.hypot(x - ax - t * dx, z - az - t * dz) - (start + t * (end - start));
      });
  }
}

function stampRect(data: Uint8Array, x: number, z: number, width: number, length: number) {
  stamp(data, 0, x - width / 2, z - length / 2, x + width / 2, z + length / 2, (px, pz) => {
    const qx = Math.abs(px - x) - width / 2, qz = Math.abs(pz - z) - length / 2;
    return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0);
  });
}

function makeMask() {
  const data = new Uint8Array(maskColumns * maskRows * 2).fill(255);
  stampPath(data, 1, hollowCoastRiver.points, hollowCoastRiver.halfWidths);
  for (const road of hollowCoastRoads) stampPath(data, 0, road.points, road.width / 2);
  for (const apron of hollowCoastAprons) stampRect(data, apron.x, apron.z, apron.width, apron.length);
  // The south hardstand at Gull Field stops short of the strip. Connect its two ends and the tower.
  stampRect(data, -4177, 3064, 30, 18);
  stampRect(data, -4177, 3156, 30, 18);
  stampRect(data, -4140, 3015, 13, 82);
  for (const point of hollowCoastServicePoints) {
    if (point.kind === 'runway') {
      const { x, z, width, length } = point.runway;
      stampRect(data, x, z, width + 6, length + 6);
    } else {
      const radius = point.size / 2 + 4;
      stamp(data, 0, point.x - radius, point.z - radius, point.x + radius, point.z + radius,
        (x, z) => Math.hypot(x - point.x, z - point.z) - radius);
    }
  }
  const texture = new DataTexture(data, maskColumns, maskRows, RGFormat, UnsignedByteType);
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

// --- Material -------------------------------------------------------------------------------------------------------

/** Vertex colours hold the albedo's square root, and alpha the baked light divided by this. */
export const lightScale = 1.6;
const paving = new Color(0x6a6660);
const riverWater = new Color(0x306775);
const shoal = new Color(0x659c94);
const gravel = new Color(0xb7a686);
const reeds = new Color(0x536f3c);

let material: MeshBasicMaterial | undefined;

/**
 * The one material every Hollow Coast terrain tile and the sea share. Vertex colours carry the ground's albedo and
 * baked light, and the mask paints roads, paving and the river.
 */
export function hollowCoastGroundMaterial() {
  if (material) return material;
  const mask = makeMask(), detail = makeCoastDetail();
  material = new MeshBasicMaterial({ vertexColors: true });
  material.name = 'Hollow Coast ground';
  material.customProgramCacheKey = () => 'hollow-coast-ground';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      terrainMask: { value: mask }, terrainMaskOrigin: { value: maskOrigin }, terrainMaskSize: { value: maskSize },
      paving: { value: paving }, riverWater: { value: riverWater }, terrainDetail: { value: detail },
      shoal: { value: shoal }, gravel: { value: gravel }, reeds: { value: reeds },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
uniform vec2 terrainMaskOrigin;
uniform vec2 terrainMaskSize;
varying vec2 vTerrainUv;
varying vec3 vSurface;
varying vec3 vWeights;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
vec4 terrainWorld = modelMatrix * vec4( transformed, 1.0 );
vTerrainUv = ( terrainWorld.xz - terrainMaskOrigin ) / terrainMaskSize;
vSurface = vec3( terrainWorld.xz / ${detailMetres.toFixed(1)}, terrainWorld.y );
// Only water has more blue than red. Warm lowland soil gets furrows, warm upland stone gets strata.
float warm = smoothstep( -0.01, 0.055, vColor.r - vColor.g );
float upland = smoothstep( 80.0, 180.0, terrainWorld.y );
vWeights = vec3( step( vColor.r, vColor.b ), warm * ( 1.0 - upland ) * smoothstep( 4.0, 14.0, terrainWorld.y ), warm * upland );`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D terrainMask;
uniform sampler2D terrainDetail;
uniform vec3 paving;
uniform vec3 riverWater;
uniform vec3 shoal;
uniform vec3 gravel;
uniform vec3 reeds;
varying vec2 vTerrainUv;
varying vec3 vSurface;
varying vec3 vWeights;`)
      // World coordinates keep both samples aligned across tile levels and the separate ocean mesh.
      .replace('#include <color_fragment>', `// Signed distances in metres, negative inside the pavement or river.
vec2 edge = (texture2D( terrainMask, vTerrainUv ).rg * 255.0 - 128.0) * 0.125;
vec4 detail = texture2D( terrainDetail, vSurface.xy ) - 0.5;
// Fade the repeating pattern into the regional colours at range. Fragment depth also works on the big ocean quads.
float fade = clamp( 480.0 * gl_FragCoord.w - 0.18, 0.0, 1.0 );
// Broken bedding lines give the steep walls a vertical scale even where the planar texture stretches.
float strata = sin( vSurface.z * 0.36 + detail.g * 8.0 + detail.r * 3.0 );
float grain = 0.62 * detail.r + 0.34 * detail.g + 0.48 * vWeights.y * detail.b + 0.14 * vWeights.z * strata;
// The channel opens into shoals and disappears into the sea. Vary the bank and gravel bar widths
// with the same world-space patches that break up the grass. Keep the wet edge inside that fringe.
vec3 soil = vColor.rgb * vColor.rgb;
float water = 0.0;
if ( edge.y < 15.0 ) {
  float land = 1.0 - vWeights.x;
  float bank = edge.y + detail.g * 4.0 + detail.r * 1.3;
  float outlet = smoothstep( 3630.0, 3720.0, vSurface.y * ${detailMetres.toFixed(1)} );
  water = (1.0 - smoothstep( -0.9, 0.9, bank )) * (1.0 - outlet);
  float bars = smoothstep( -0.19, 0.24, detail.g );
  soil = mix( soil, reeds, land * (1.0 - smoothstep( 1.0, 12.0, bank )) * 0.85 );
  soil = mix( soil, gravel, land * (1.0 - smoothstep( 0.0, 1.5 + 6.0 * bars, bank )) * (0.14 + 0.8 * bars) );
  vec3 channel = mix( riverWater, shoal, smoothstep( -6.0 - 5.0 * bars, 0.5, bank ) );
  soil = mix( soil, channel, water );
}
// A worn verge and a narrow aggregate shoulder tie the road and apron to the ground.
float road = 0.0;
if ( edge.x < 9.0 ) {
  float verge = edge.x + detail.g * 2.5 + detail.r;
  soil *= 0.8 + 0.2 * smoothstep( 2.0, 7.0, verge );
  soil = mix( soil, gravel, 0.67 * (1.0 - smoothstep( 0.6, 3.6, verge )) );
  road = clamp( 0.5 - 0.75 * edge.x, 0.0, 1.0 );
  soil = mix( soil, paving, road );
}
float relief = mix( grain, detail.a * 1.12, max( vWeights.x, water ) );
relief = mix( relief, 0.32 * detail.r, road );
diffuseColor.rgb *= soil * ( vColor.a * ${lightScale.toFixed(2)} * ( 1.0 + fade * relief ) );`);
  };
  return material;
}

// --- Vertex colours -------------------------------------------------------------------------------------------------

const lowGrass = new Color(0x729351);
const meadow = new Color(0x8ba75e);
const field = new Color(0xb4ad6b);
const ploughed = new Color(0x9a8664);
const forest = new Color(0x4d6a3e);
const scrub = new Color(0x9c9668);
const rock = new Color(0x857b6d);
const paleRock = new Color(0xb5ab9a);
const cliff = new Color(0x75695c);
const sand = new Color(0xd6c497);
const canyonFloor = new Color(0xb39b74);
const townGround = new Color(0x8f8775);
const turf = new Color(0x809758);
const floodplain = new Color(0x61844d);
const shallows = new Color(0x5aa3a6);
const deepSea = new Color(0x2c6c86);
/** The sea's colour, for the open water beyond the land. */
export const openSea = deepSea;

const fields = Object.values(hollowCoastRunways);
const pads = Object.values(hollowCoastPads);

/** Mown grass extends past the safety areas and fades out into the neighbouring crops. */
function clearing(x: number, z: number) {
  for (const field of fields) {
    const dx = Math.abs(x - field.x), dz = Math.abs(z - field.z);
    if (dx > 280 || dz > field.length / 2 + 180) continue;
    const a = field.apron;
    const strip = Math.max(dx - field.width / 2 - 46, dz - field.length / 2 - 55);
    const apron = Math.max(Math.abs(x - a.x) - a.width / 2 - 15, Math.abs(z - a.z) - a.length / 2 - 15);
    return 1 - smoothstep(0, 70, Math.min(strip, apron) + 12 * valueNoise(x, z, 92, 73));
  }
  for (const pad of pads) {
    if (Math.abs(x - pad.x) < 110 && Math.abs(z - pad.z) < 110) {
      return 1 - smoothstep(pad.radius, pad.radius + 50, Math.hypot(x - pad.x, z - pad.z));
    }
  }
  return 0;
}
/** Direction to the sun, matching the scene's sunlight. */
const sun = [-0.55, 0.71, 0.44] as const;
const work = new Color();

/** A field's tone: the coastal plain is a patchwork of fields about 150 m across. */
function fieldTone(x: number, z: number) {
  const fx = Math.floor((x + 37 * valueNoise(x, z, 400, 41)) / 150), fz = Math.floor((z + 37 * valueNoise(x, z, 400, 42)) / 120);
  return (valueNoise(fx * 97.1, fz * 53.3, 1, 43) + 1) / 2;
}

/**
 * Writes the ground's albedo and baked light at a vertex as bytes. `ground` is the raw ground (negative under the
 * sea), and the normal is the drawn surface's.
 */
export function shadeHollowCoast(x: number, z: number, ground: number, nx: number, ny: number, nz: number,
  out: Uint8Array, offset: number) {
  const steep = 1 - ny;
  const patch = fbm(x, z, 220, 2, 31);
  let light = 0.5 + 0.62 * Math.max(0, nx * sun[0] + ny * sun[1] + nz * sun[2]);

  if (ground <= 0.05) {
    work.lerpColors(shallows, deepSea, smoothstep(0, -seaFloor, -ground));
    // Water is unshaded, so every surface that draws it, terrain or ocean, matches exactly.
    light = 1 / lightScale;
  } else {
    const inland = coastZ(x) - z;
    // Lowland grass, with fields on the coastal plain and meadows along the river.
    work.lerpColors(lowGrass, meadow, smoothstep(-0.4, 0.5, patch));
    const farmland = smoothstep(200, 500, inland) * (1 - smoothstep(1400, 2600, inland)) * (1 - smoothstep(60, 200, ground));
    if (farmland > 0) {
      const tone = fieldTone(x, z);
      work.lerp(tone > 0.62 ? ploughed : field, farmland * smoothstep(0.35, 0.75, Math.abs(tone - 0.5) * 2 + 0.3));
    }
    // Forest on the lower slopes, scrub above it, then rock.
    const woods = smoothstep(0.05, 0.35, fbm(x, z, 520, 3, 32)) * smoothstep(90, 160, ground) * (1 - smoothstep(420, 560, ground));
    work.lerp(forest, woods * 0.85);
    work.lerp(scrub, smoothstep(380, 620, ground + 60 * patch) * 0.8);
    work.lerp(rock, smoothstep(560, 760, ground + 80 * patch));
    work.lerp(paleRock, smoothstep(820, 980, ground + 40 * patch));
    work.lerp(cliff, smoothstep(0.22, 0.5, steep));
    // The Slot's floor and the Table's top are bare.
    const toSlot = slot.distance(x, z);
    if (toSlot < 130) work.lerp(canyonFloor, (1 - smoothstep(90, 130, toSlot)) * (1 - smoothstep(0.15, 0.3, steep)));
    if (Math.hypot(x - table.x, z - table.z) < table.radius && ground > table.height - 20) work.lerp(scrub, 0.55);
    // The valley floor near the river.
    const toRiver = longValley.distance(x, z);
    if (toRiver < 200) {
      const bank = toRiver - riverHalfWidth(z);
      const low = 1 - smoothstep(valleyFloor(z) + 8, valleyFloor(z) + 30, ground);
      work.lerp(meadow, (1 - smoothstep(15, 150, bank)) * low);
      work.lerp(floodplain, (1 - smoothstep(4, 50 + 22 * patch, bank)) * low);
    }
    // Millbridge's yards and lanes.
    const toTown = Math.hypot(x - millbridge.x, z - millbridge.z);
    if (toTown < millbridge.radius) work.lerp(townGround, (1 - smoothstep(millbridge.radius - 160, millbridge.radius, toTown)) * 0.75);
    const mown = clearing(x, z);
    if (mown > 0) {
      work.lerp(turf, mown);
      light *= 1 + mown * (0.12 * patch + 0.06 * Math.sin(x * Math.PI / 24));
    }
    light *= 1 - contactShade(x, z);
    // Beaches where the land meets the sea.
    work.lerp(sand, (1 - smoothstep(1.5, 5, ground)) * (1 - smoothstep(140, 260, inland)) * (1 - smoothstep(0.1, 0.25, steep)));
  }
  // Land beyond the play area keeps its colours but fades its relief slightly, as distance does.
  const beyond = smoothstep(0, 1100, outsideArea(x, z)) * 0.15;
  light = light * (1 - beyond) + beyond / lightScale;
  // Square-root encoding keeps the darker tones from banding in eight bits.
  out[offset] = Math.round(Math.sqrt(Math.min(1, work.r)) * 255);
  out[offset + 1] = Math.round(Math.sqrt(Math.min(1, work.g)) * 255);
  out[offset + 2] = Math.round(Math.sqrt(Math.min(1, work.b)) * 255);
  out[offset + 3] = Math.round(Math.max(0, Math.min(1, light / lightScale)) * 255);
}

/** The drawn height: the ground, or the sea's surface. */
export const hollowCoastSurface = (x: number, z: number) => Math.max(0, hollowCoastGround(x, z));
export { hollowCoastGround };

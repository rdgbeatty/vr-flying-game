"""Hollow Coast layout prototype for Phase 9 task 9.3.

A throwaway design tool, not game code. It sketches the theater's terrain as a height function, draws the
top-down layout map, and measures firing windows so the layout document can show that the terrain works as
cover. Task 9.6 rebuilds the terrain in the 9.1 format in TypeScript; these numbers are its starting point.

Coordinates follow the game: x is east, z is south, so north is -z and is drawn at the top. Heights are metres
above sea level. Run with: python3 -I docs/theater/layout.py  (needs numpy and matplotlib)
"""
import json
import math
import os

import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.colors import LightSource, LinearSegmentedColormap

OUT = os.path.dirname(os.path.abspath(__file__))
X_MIN, X_MAX, Z_MIN, Z_MAX = -7000, 7000, -5000, 5000
STEP = 20

# --- Layout data --------------------------------------------------------------------------------------------------

def catmull(points, samples=24):
    """A smooth path through the control points."""
    p = [points[0]] + list(points) + [points[-1]]
    out = []
    for i in range(1, len(p) - 2):
        p0, p1, p2, p3 = (np.array(v, float) for v in p[i - 1:i + 3])
        for t in np.linspace(0, 1, samples, endpoint=False):
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t +
                              (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    out.append(np.array(points[-1], float))
    return np.array(out)

LONG_VALLEY = catmull([(-1250, 4150), (-900, 3000), (-350, 2100), (0, 1400), (250, 500), (-150, -500),
                       (350, -1500), (300, -2400), (-100, -3300), (-350, -4300), (-300, -5100)])
SLOT = catmull([(3050, 2150), (3200, 1200), (3000, 300), (3250, -600), (3550, -1500), (3350, -2400),
                (3600, -3100), (3800, -3600)])
HOOK_GULLY = catmull([(1900, -700), (1400, 0), (800, 700), (300, 1250)])

RUNWAYS = {  # Runways run north-south, as the runway contact check requires.
    'Gull Field': dict(x=-4200, z=3000, width=45, length=900, height=14, friendly=True),
    'Ridge Strip': dict(x=1700, z=2650, width=36, length=620, height=48, friendly=True),
    'North Field': dict(x=-1900, z=-4150, width=40, length=700, height=128, friendly=False),
}
PADS = {
    'Pad Seven': dict(x=-750, z=950, radius=45, height=None, friendly=True),
    'Watch Hill': dict(x=-2350, z=-850, radius=40, height=None, friendly=True),
}
GORGE_SPAN = (700, -2700)  # z where the Gorge starts and ends, south to north
GORGE_DEPTH = 300
GORGE_SHOULDER = 520       # the shoulder benches reach this far from the river before the peaks rise
GORGE_HALF_WIDTH = 80      # floor half-width of the inner gorge
GORGE_WALL = 70            # horizontal run of its walls
WEAPON_REACH = 480         # gunner rounds; pilot guns reach 360 m (server/strike.ts)
TABLE = dict(x=1500, z=-3000, radius=720, height=360)
MILLBRIDGE = dict(x=0, z=1400, radius=480)
NEEDLES = dict(x=-4300, z=-2950, radius=950)

ROADS = {
    'Coast Road': [(-6500, 3300), (-4200, 3500), (-2300, 3600), (-1150, 3550), (300, 3300), (1700, 3050),
                   (3000, 2500)],
    'Valley Road': None,  # follows the Long Valley
    'Pass Road': [(-4200, 2600), (-3700, 1500), (-3500, 300), (-3500, -1250), (-3700, -2300), (-4300, -2950),
                  (-3300, -3700), (-1900, -4150)],
    'North Road': [(-1900, -4150), (-300, -3950), (900, -3650), (1500, -3700), (2600, -3800), (3800, -3600)],
    'Gully Track': None,  # follows Hook Gully
}

# --- Height function ----------------------------------------------------------------------------------------------

def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)

def coast_z(x):
    return 3950 + 260 * np.sin(x / 1300) + 110 * np.sin(x / 430 + 1.0)

def polyline_distance(x, z, path):
    """Distance from each point to the path, and the index of the nearest segment."""
    best = np.full(x.shape, np.inf)
    index = np.zeros(x.shape, int)
    for i in range(len(path) - 1):
        ax, az = path[i]
        bx, bz = path[i + 1]
        dx, dz = bx - ax, bz - az
        length2 = dx * dx + dz * dz or 1.0
        t = np.clip(((x - ax) * dx + (z - az) * dz) / length2, 0, 1)
        d = np.hypot(x - (ax + t * dx), z - (az + t * dz))
        closer = d < best
        best = np.where(closer, d, best)
        index = np.where(closer, i, index)
    return best, index

_LATTICE = np.random.default_rng(2026).uniform(-1, 1, (512, 512))

def value_noise(x, z, cell, seed=0):
    """Smooth lattice noise in -1..1, repeatable from the fixed table above."""
    fx, fz = x / cell + 97.3 * seed + 300, z / cell + 41.9 * seed + 300
    ix, iz = np.floor(fx).astype(int), np.floor(fz).astype(int)
    tx, tz = fx - ix, fz - iz
    tx, tz = tx * tx * (3 - 2 * tx), tz * tz * (3 - 2 * tz)
    v = lambda i, j: _LATTICE[(iz + j) % 512, (ix + i) % 512]
    return (v(0, 0) * (1 - tx) + v(1, 0) * tx) * (1 - tz) + (v(0, 1) * (1 - tx) + v(1, 1) * tx) * tz

def fbm(x, z, cell, octaves=4, seed=0):
    total, weight, norm = 0.0, 1.0, 0.0
    for k in range(octaves):
        total = total + weight * value_noise(x, z, cell / 2 ** k, seed + k)
        norm += weight
        weight *= 0.5
    return total / norm

def ridged(x, z, cell, octaves=4, seed=0):
    total, weight, norm = 0.0, 1.0, 0.0
    for k in range(octaves):
        total = total + weight * (1 - np.abs(value_noise(x, z, cell / 2 ** k, seed + k)))
        norm += weight
        weight *= 0.5
    return total / norm

def noise(x, z, amplitude, scale, seed=0):
    return amplitude * fbm(x, z, scale, 3, seed)

def carve(h, x, z, path, floor, half_width, wall):
    d, _ = polyline_distance(x, z, path)
    floor_h = floor(x, z) if callable(floor) else floor
    hw = half_width(x, z) if callable(half_width) else half_width
    shaped = floor_h + (h - floor_h) * smoothstep(hw, hw + wall, d)
    return np.where(h > floor_h, np.minimum(h, shaped), h)

def flatten(h, x, z, cx, cz, half_x, half_z, height, margin):
    inside = np.maximum(np.abs(x - cx) - half_x, 0)
    inside = np.hypot(inside, np.maximum(np.abs(z - cz) - half_z, 0))
    blend = 1 - smoothstep(0, margin, inside)
    return h * (1 - blend) + height * blend

def height(x, z):
    x = np.asarray(x, float)
    z = np.asarray(z, float)
    inland = coast_z(x) - z
    plain = 6 + 55 * smoothstep(0, 2600, inland) + (18 + 22 * fbm(x, z, 900, 3, 11)) * smoothstep(0, 700, inland)
    plain += 60 * np.maximum(0, fbm(x, z, 1300, 3, 12) - 0.25) * smoothstep(0, 900, inland)
    north = smoothstep(600, -2600, z)
    base = plain * (1 - north) + (125 + noise(x, z, 45, 1100, 13)) * north

    ridge_z = -1250 + 320 * np.sin(x / 2100 + 0.5) + 380 * fbm(x, z, 2200, 3, 14)
    across = (z - ridge_z) / (1250 + 350 * fbm(x, z, 1700, 2, 15))
    bump = np.maximum(0, 1 - across ** 2) ** 1.6
    peaks = np.clip(ridged(x, z, 1400, 4, 16) * 1.5 - 0.35, 0.15, 1.0)
    amplitude = 860 * peaks * (1 - 0.7 * np.exp(-((x + 3500) / 520) ** 2))  # Kite Pass
    h = base + amplitude * bump + 70 * fbm(x, z, 260, 3, 17) * bump

    # The Slot mesa, then the canyon cut into it.
    d_slot, _ = polyline_distance(x, z, SLOT)
    edge = d_slot + 260 * fbm(x, z, 600, 3, 18)
    mesa = (330 + noise(x, z, 14, 400, 19)) * smoothstep(1100, 1020, edge) * smoothstep(2350, 2100, z + 150 * fbm(x, z, 500, 2, 20))
    h = np.maximum(h, mesa)
    d_table = np.hypot(x - TABLE['x'], z - TABLE['z']) + 110 * fbm(x, z, 350, 3, 21)
    h = np.maximum(h, (TABLE['height'] + noise(x, z, 6, 200, 22)) * smoothstep(TABLE['radius'] + 60, TABLE['radius'], d_table))

    valley_floor = lambda x, z: np.interp(-z, [-4200, -1400, 1500, 3000, 5200], [12, 55, 95, 115, 125])
    basin = lambda x, z: 150 + 420 * np.exp(-((x - MILLBRIDGE['x']) ** 2 + (z - MILLBRIDGE['z']) ** 2) / 520 ** 2)
    h = carve(h, x, z, HOOK_GULLY, 150, 110, 260)
    # The Gorge: through the range the Long Valley is a wide shoulder at GORGE_DEPTH above the river, raised
    # where the range is low, with a narrow inner gorge cut into it. Elsewhere it is a shallow valley.
    d_valley, _ = polyline_distance(x, z, LONG_VALLEY)
    zz = z + 350 * fbm(x, z, 700, 3, 24)
    span = smoothstep(GORGE_SPAN[0] + 700, GORGE_SPAN[0], zz) * smoothstep(GORGE_SPAN[1] - 700, GORGE_SPAN[1], zz)
    shoulder = valley_floor(x, z) + GORGE_DEPTH + noise(x, z, 14, 260, 23)
    raised = np.maximum(h, shoulder * smoothstep(1150, 750, d_valley + 220 * fbm(x, z, 500, 3, 25)))
    h = h * (1 - span) + raised * span
    benched = shoulder + (h - shoulder) * smoothstep(GORGE_SHOULDER, GORGE_SHOULDER + 450, d_valley)
    h = np.where(span > 0, h * (1 - span) + np.minimum(h, benched) * span, h)
    gorge_hw = lambda x, z: basin(x, z) * (1 - span) + GORGE_HALF_WIDTH * span
    gorge_wall = 230 * (1 - span) + GORGE_WALL * span
    h = carve(h, x, z, LONG_VALLEY, valley_floor, gorge_hw, gorge_wall)
    slot_floor = lambda x, z: np.interp(-z, [-2150, 3600], [70, 105])
    h = carve(h, x, z, SLOT, slot_floor, 100, 55)

    for name, runway in RUNWAYS.items():
        h = flatten(h, x, z, runway['x'], runway['z'], runway['width'] / 2 + 40, runway['length'] / 2 + 60,
                    runway['height'], 220)
    for pad in PADS.values():
        if pad['height'] is not None:
            h = flatten(h, x, z, pad['x'], pad['z'], pad['radius'], pad['radius'], pad['height'], 60)

    sea = smoothstep(-60, 160, -inland)
    return h * (1 - sea) - 18 * sea

for pad in PADS.values():  # A pad sits on the ground it is placed on.
    pad['height'] = float(height(pad['x'], pad['z']))

# --- Grid and line of sight ---------------------------------------------------------------------------------------

xs = np.arange(X_MIN, X_MAX + STEP, STEP, dtype=float)
zs = np.arange(Z_MIN, Z_MAX + STEP, STEP, dtype=float)
GX, GZ = np.meshgrid(xs, zs)
H = height(GX, GZ)

def sample(x, z):
    fx = (np.clip(x, X_MIN, X_MAX - 1e-6) - X_MIN) / STEP
    fz = (np.clip(z, Z_MIN, Z_MAX - 1e-6) - Z_MIN) / STEP
    ix, iz = np.floor(fx).astype(int), np.floor(fz).astype(int)
    tx, tz = fx - ix, fz - iz
    return (H[iz, ix] * (1 - tx) * (1 - tz) + H[iz, ix + 1] * tx * (1 - tz) +
            H[iz + 1, ix] * (1 - tx) * tz + H[iz + 1, ix + 1] * tx * tz)

def visible(a, b, step=8.0):
    """True when the segment from a to b clears the terrain."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    n = max(2, int(np.linalg.norm(b - a) / step))
    t = np.linspace(0.02, 0.98, n)
    pts = a[None, :] + (b - a)[None, :] * t[:, None]
    return bool(np.all(pts[:, 1] > sample(pts[:, 0], pts[:, 2]) + 1.0))

def firing_window(target, path_points, speed, max_range=WEAPON_REACH):
    """Seconds the target is in range and in view while flying the path at the given speed."""
    seconds, run, best = 0.0, 0.0, 0.0
    for p0, p1 in zip(path_points[:-1], path_points[1:]):
        dt = np.linalg.norm(np.subtract(p1, p0)) / speed
        ok = np.linalg.norm(np.subtract(p0, target)) <= max_range and visible(p0, target)
        if ok:
            seconds += dt
            run += dt
            best = max(best, run)
        else:
            run = 0.0
    return seconds, best

def straight(start, end, n=400):
    return [tuple(np.array(start) + (np.array(end) - np.array(start)) * t) for t in np.linspace(0, 1, n)]

def ground(x, z, above=2.0):
    return (x, float(sample(x, z)) + above, z)

# --- Sites ---------------------------------------------------------------------------------------------------------

SITES = {
    'Valley depot': dict(x=387, z=-1807, kind='valley'),
    'Table bunkers': dict(x=1500, z=-3000, kind='plateau'),
    'Millbridge yards': dict(x=60, z=1350, kind='town'),
    'Needles battery': dict(x=-4300, z=-2950, kind='pillars'),
    'North Field': dict(x=-1900, z=-4150, kind='airfield'),
    'Slot relay': dict(x=3800, z=-3600, kind='canyon'),
}
OUTPOSTS = {
    'Fort Lowen': (-600, 2450),
    'Camp Ferris': (-120, -650),
}

def report():
    def h_at(x, z):
        return float(sample(x, z))
    rows = {}
    depot = ground(SITES['Valley depot']['x'], SITES['Valley depot']['z'])
    rim = max(h_at(depot[0] + dx, depot[2]) for dx in (-700, 700))
    # The valley near the depot runs roughly north-south; crossing is east-west.
    def hugging(start, end, clearance=60):
        """A crossing that follows the terrain, as a pilot ducking over a ridge flies it."""
        pts = straight(start, end, 600)
        ground_h = np.array([h_at(p[0], p[2]) for p in pts])
        smooth = np.maximum.accumulate(ground_h) if False else ground_h
        # Hold height over the valley instead of diving into it: the aircraft clears the higher wall.
        held = np.array([max(smooth[max(0, i - 40):i + 41]) for i in range(len(pts))])
        return [(p[0], held[i] + clearance, p[2]) for i, p in enumerate(pts)]
    shoulder = depot[1] - 2 + GORGE_DEPTH
    vx, vz = 387, -1807  # the river near the depot runs about north-south
    rows['Depot, crossing the Gorge 60 m above the shoulder'] = firing_window(
        depot, straight((depot[0] - 1500, shoulder + 60, depot[2]), (depot[0] + 1500, shoulder + 60, depot[2])), 44)
    along = [(p[0], shoulder + 60, p[1]) for p in LONG_VALLEY if GORGE_SPAN[0] > p[1] > GORGE_SPAN[1]]
    dense = []
    for p0, p1 in zip(along[:-1], along[1:]):
        dense += straight(p0, p1, 20)
    rows['Depot, along the Gorge 60 m above the shoulder'] = firing_window(depot, dense, 44)
    inside = [(p[0], h_at(p[0], p[1]) + 120, p[1]) for p in LONG_VALLEY if GORGE_SPAN[0] > p[1] > GORGE_SPAN[1]]
    dense = []
    for p0, p1 in zip(inside[:-1], inside[1:]):
        dense += straight(p0, p1, 20)
    rows['Depot, inside the Gorge 120 m above the river'] = firing_window(depot, dense, 44)
    orbit = [(depot[0] + 350 * math.cos(a), shoulder + 60, depot[2] + 350 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 360)]
    rows['Depot, orbiting 350 m out, 60 m above the shoulder (one lap)'] = firing_window(depot, orbit, 36)
    table = ground(TABLE['x'] + 300, TABLE['z'])
    rows['Table bunker, level pass at 300 m (below the rim)'] = firing_window(
        table, straight((TABLE['x'] - 3000, 300, TABLE['z']), (TABLE['x'] + 3000, 300, TABLE['z'])), 44)
    rows['Table bunker, level pass at 460 m (100 m above the rim)'] = firing_window(
        table, straight((TABLE['x'] - 3000, 460, TABLE['z']), (TABLE['x'] + 3000, 460, TABLE['z'])), 44)
    slot_target = ground(3300, -2200)
    rows['Slot floor, crossing at rim + 100 m'] = firing_window(
        slot_target, straight((1300, 440, -2200), (5300, 440, -2200)), 67)
    rows['Slot floor, along the canyon inside it'] = firing_window(
        slot_target, [(p[0], h_at(p[0], p[1]) + 80, p[1]) for p in catmull([tuple(q) for q in SLOT[60:110]], 8)], 67)
    def min_radius(path, z_from, z_to):
        p = catmull([tuple(q) for q in path], 6)
        best = np.inf
        for a, b, c in zip(p[:-2], p[1:-1], p[2:]):
            if not (min(z_from, z_to) <= b[1] <= max(z_from, z_to)):
                continue
            ab, bc, ca = np.linalg.norm(b - a), np.linalg.norm(c - b), np.linalg.norm(a - c)
            area = abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2
            if area > 1e-6:
                best = min(best, ab * bc * ca / (4 * area))
        return round(float(best))
    stats = {
        'map': dict(width_km=(X_MAX - X_MIN) / 1000, depth_km=(Z_MAX - Z_MIN) / 1000,
                    highest_m=float(H.max()), land_share=float((H > 0).mean())),
        'depot': dict(floor=depot[1] - 2, rim=rim, shoulder=h_at(depot[0] + 300, depot[2])),
        'slot': dict(floor=h_at(3350, -2400), rim=h_at(3350 + 250, -2400)),
        'table_top': h_at(TABLE['x'], TABLE['z']),
        'kite_pass': h_at(-3500, -1250),
        'bend_radius_m': dict(long_valley_deep=min_radius(LONG_VALLEY, 600, -3000), slot=min_radius(SLOT, 2100, -3600)),
        'pads': {k: round(v['height'], 1) for k, v in PADS.items()},
        'windows': {k: dict(seconds=round(v[0], 1), longest=round(v[1], 1)) for k, v in rows.items()},
    }
    return stats

# --- Drawing -------------------------------------------------------------------------------------------------------

def draw_map(path):
    fig, ax = plt.subplots(figsize=(14, 10.4), dpi=110)
    land = LinearSegmentedColormap.from_list('land', [
        (0.0, '#9fb98a'), (0.08, '#8aa872'), (0.25, '#7b9460'), (0.45, '#a39a73'), (0.7, '#9c8a72'),
        (1.0, '#e8e4dc')])
    ls = LightSource(azdeg=315, altdeg=40)
    rgb = ls.shade(np.clip(H, 0, None), cmap=land, vert_exag=1.6, blend_mode='soft', vmin=0, vmax=900)
    sea = H <= 0
    rgb[sea, :3] = np.array([0.53, 0.70, 0.80]) - 0.004 * np.clip(-H[sea], 0, 18)[:, None]
    ax.imshow(rgb, extent=(X_MIN, X_MAX, Z_MAX, Z_MIN), origin='upper', interpolation='bilinear')
    ax.contour(GX, GZ, H, levels=[100, 200, 300, 400, 500, 600, 700], colors='#5a4b3a', linewidths=0.35,
               alpha=0.45)
    ax.set_xlim(X_MIN, X_MAX)
    ax.set_ylim(Z_MAX, Z_MIN)

    ax.plot(LONG_VALLEY[:, 0], LONG_VALLEY[:, 1], color='#3d7fb0', lw=2.2, alpha=0.9)
    ax.plot(LONG_VALLEY[:, 0] + 40, LONG_VALLEY[:, 1], color='#8a6d4b', lw=1.4, ls='-', alpha=0.9)
    for name, pts in ROADS.items():
        if pts is None:
            continue
        p = catmull(pts, 10)
        ax.plot(p[:, 0], p[:, 1], color='#8a6d4b', lw=1.4)
    ax.plot(HOOK_GULLY[:, 0], HOOK_GULLY[:, 1], color='#8a6d4b', lw=1.0, ls='--')

    for name, r in RUNWAYS.items():
        color = '#1f5fa8' if r['friendly'] else '#b23a2e'
        ax.add_patch(plt.Rectangle((r['x'] - 60, r['z'] - r['length'] / 2), 120, r['length'], color=color))
        ax.annotate(name, (r['x'] + 110, r['z']), fontsize=10, weight='bold', color=color, va='center')
    for name, p in PADS.items():
        ax.add_patch(plt.Circle((p['x'], p['z']), 110, fc='white', ec='#1f5fa8', lw=2))
        ax.text(p['x'], p['z'], 'H', ha='center', va='center', fontsize=8, weight='bold', color='#1f5fa8')
        ax.annotate(name, (p['x'] + 150, p['z'] + 40), fontsize=9, color='#1f5fa8', weight='bold')

    rng = np.random.default_rng(7)
    town = rng.normal(0, 1, (60, 2)) * 210 + (MILLBRIDGE['x'], MILLBRIDGE['z'])
    ax.scatter(town[:, 0], town[:, 1], marker='s', s=7, color='#5b5048')
    needles = rng.uniform(-1, 1, (40, 2)) * NEEDLES['radius'] * 0.75 + (NEEDLES['x'], NEEDLES['z'])
    ax.scatter(needles[:, 0], needles[:, 1], marker='o', s=12, color='#6b4a33', ec='#2f2118', lw=0.4)

    for name, s in SITES.items():
        ax.scatter([s['x']], [s['z']], marker='X', s=120, color='#b23a2e', ec='white', lw=1, zorder=5)
        if name not in RUNWAYS:
            ax.annotate(name, (s['x'] + 130, s['z'] - 120), fontsize=9.5, color='#7a1f16', weight='bold', zorder=6)
    for name, (x, z) in OUTPOSTS.items():
        ax.scatter([x], [z], marker='^', s=110, color='#1f5fa8', ec='white', lw=1, zorder=5)
        ax.annotate(name, (x + 130, z + 160), fontsize=9.5, color='#1f5fa8', weight='bold', zorder=6)

    labels = [('LONG VALLEY', -40, -900, 75), ('THE SLOT', 3700, -700, 80), ('KITE PASS', -3480, -1580, 0),
              ('THE TABLE', 1500, -3420, 0), ('MILLBRIDGE', 520, 1820, 0), ('THE NEEDLES', -4300, -2250, 0),
              ('HOOK GULLY', 1650, 250, -48), ('GREYSPINE RANGE', -5600, -1000, 0), ('GREYSPINE RANGE', 5600, -1350, 0),
              ('HOLLOW SOUND', 2600, 4500, 0), ('NORTHERN BASIN', -800, -4650, 0)]
    for text, x, z, rot in labels:
        ax.text(x, z, text, fontsize=10, style='italic', color='#2b2b2b', ha='center', va='center', rotation=rot,
                alpha=0.8)

    ax.set_xticks(range(X_MIN, X_MAX + 1, 1000))
    ax.set_yticks(range(Z_MIN, Z_MAX + 1, 1000))
    ax.set_xticklabels([f'{v // 1000}' for v in range(X_MIN, X_MAX + 1, 1000)], fontsize=8)
    ax.set_yticklabels([f'{v // 1000}' for v in range(Z_MIN, Z_MAX + 1, 1000)], fontsize=8)
    ax.grid(color='white', alpha=0.25, lw=0.5)
    ax.set_xlabel('x, km east of the origin')
    ax.set_ylabel('z, km south of the origin')
    ax.set_title('Hollow Coast — proposed layout (north up, 1 km grid, contours every 100 m)', fontsize=13)
    ax.annotate('N', (6500, -4500), fontsize=14, weight='bold', ha='center')
    ax.annotate('', (6500, -4750), (6500, -4250), arrowprops=dict(arrowstyle='->', lw=2))
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)

def draw_sections(path):
    fig, axes = plt.subplots(2, 2, figsize=(13, 7.5), dpi=110)
    def section(ax, title, x0, z0, x1, z1, flights, target):
        t = np.linspace(0, 1, 600)
        px, pz = x0 + (x1 - x0) * t, z0 + (z1 - z0) * t
        dist = np.hypot(px - x0, pz - z0)
        h = sample(px, pz)
        ax.fill_between(dist, -20, h, color='#9c8a72')
        ax.plot(dist, h, color='#5a4b3a', lw=1)
        tx = np.hypot(target[0] - x0, target[2] - z0)
        ax.scatter([tx], [target[1]], marker='X', color='#b23a2e', s=90, zorder=5)
        for label, alt, color in flights:
            ax.axhline(alt, color=color, lw=1, ls='--')
            ax.text(dist[-1] * 0.99, alt + 12, label, color=color, fontsize=8, ha='right')
        ax.set_title(title, fontsize=10)
        ax.set_ylim(0, max(h.max(), max(a for _, a, _ in flights)) + 120)
        ax.set_xlabel('metres')
        ax.set_ylabel('height, m')
    depot = ground(387, -1807)
    section(axes[0, 0], 'The Gorge at the depot, west to east', -1600, -1807, 2200, -1807,
            [('60 m over the shoulder: 8 s crossing, 15 s along', float(sample(700, -1807)) + 60, '#b23a2e'),
             ('inside the Gorge: 21 s along', depot[1] + 120, '#1f5fa8')], depot)
    slot = ground(3300, -2200)
    section(axes[0, 1], 'The Slot, west to east', 2700, -2200, 3900, -2200,
            [('valley run: seen above the rim', float(sample(3700, -2200)), '#b23a2e')], slot)
    table = ground(1800, -3000)
    section(axes[1, 0], 'The Table, west to east', 0, -3000, 3000, -3000,
            [('above the rim: the whole top in view', 600, '#1f5fa8'), ('below the rim: cliff hides it', 300, '#b23a2e')],
            table)
    mill = ground(60, 1350)
    section(axes[1, 1], 'Millbridge basin, west to east (buildings not drawn)', -1500, 1350, 1500, 1350,
            [('orbit over the town', 350, '#1f5fa8')], mill)
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)

if __name__ == '__main__':
    draw_map(os.path.join(OUT, 'hollow-coast-layout.png'))
    draw_sections(os.path.join(OUT, 'hollow-coast-sections.png'))
    print(json.dumps(report(), indent=1))

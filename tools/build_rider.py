"""Build the Thursday Yacht Club rider from the MakeHuman base body (CC0), with plain Python and numpy.

    git clone --filter=blob:none https://github.com/makehumancommunity/mpfb2 ../mpfb2
    git -C ../mpfb2 checkout 33c2ef9af463d4e3c245026dfb5e27902584102c   # the commit the bodies are built from
    (python with numpy 2.3.5 and pillow 12.0.0: uv run --no-project --with numpy==2.3.5 --with pillow==12.0.0 python ...)
    python tools/build_rider.py --mpfb ../mpfb2          # writes assets/rider.glb and assets/rider.js (body A)
    python tools/build_rider.py --mpfb ../mpfb2 --body B # writes assets/rider-b.glb and assets/rider-b.js (body B)

What it does, in order:
  1. loads the MakeHuman base mesh and morphs it with MPFB2's body targets (gender, age, muscle, weight, height,
     proportions) using the same weighting MPFB2 itself uses;
  2. fits MPFB2's 53-bone "game engine" skeleton to the morphed body and takes its skin weights;
  3. grows board shorts and a gilet-style vest out of the body surface, fits wake boots to the feet
     and deletes the skin they hide; grows a helmet out of the scalp, lays a chin strap on the skin, and adds
     a pair of Lobster sunglasses on the head bone;
  4. grows the rest of the wardrobe the same way (v0.16, "Your rider"): a tee, a long-sleeve wetsuit top, a hoodie,
     a cap, a bucket hat, short hair and long hair. Each is its own primitive (its own material name); the game shows
     one top and at most one headwear (js/18-rider-look.js) and sets the colours at run time;
  5. writes a skinned glTF binary (GLB), plus rider.js: the same bytes as base64 (deflated, and inflated again by a
     few lines at the top of the file), so index.html can load the model straight from disk without a web server.

Everything the game needs to know about the model (bone names, rest lengths) comes from the GLB itself; the
foot measurements the pose code uses are stored in the root node's extras.
Body shape, outfit colours and clothing fit are the constants just below. Colour the player chooses is not baked: a
garment's vertex colours carry its shading (seams, trim) as a multiplier, and alpha says how much of the vertex is the
garment's second colour (the shorts' stripe, the vest's dark side panels); the game sets the two colours per material. Tweak, re-run, reload the game.
"""
import argparse
import base64
import collections
import gzip
import json
import pathlib
import struct
import zlib

import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent

# ---- body: MakeHuman macro sliders, 0..1 (0.5 is average) ----
BODY = {"gender": 1.0, "age": 0.5, "muscle": 0.78, "weight": 0.42, "height": 0.5, "proportions": 0.85,
        "cupsize": 0.5, "firmness": 0.5, "race": {"asian": 0.25, "caucasian": 0.5, "african": 0.25}}
# body B: a second, clearly different build: female, a lighter frame (v0.16). Same rig, same bone names.
BODY_B = {"gender": 0.0, "age": 0.5, "muscle": 0.45, "weight": 0.32, "height": 0.55, "proportions": 0.7,
          "cupsize": 0.5, "firmness": 0.5, "race": {"asian": 0.25, "caucasian": 0.5, "african": 0.25}}
BODIES = {"A": BODY, "B": BODY_B}


def srgb(hex_):
    """sRGB hex -> linear RGB, since glTF vertex colours and factors are linear."""
    c = np.array([int(hex_[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


# ---- outfit ----
SKIN = srgb("#c99272")
VEST, VEST_SIDE, VEST_SEAM, VEST_TRIM = srgb("#c81d25"), srgb("#1b1d22"), srgb("#6e0e14"), srgb("#141518")
BOOT_TRIM = srgb("#8fe31a")
STRAP, BUCKLE = srgb("#141518"), srgb("#26282d")
EYE = srgb("#d8d4cf")
# the vest's cut, in metres: the neckline (how far below the base of the neck at the back, how much lower at the front,
# the opening's half width and how far forward it reaches) and each armhole (centre this far below the shoulder joint,
# starting this far out from the middle, reaching up, down and fore-and-aft by these much)
VEST_FIT = {"neck_back": 0.012, "neck_drop": 0.05, "neck_w": 0.078, "neck_front": 0.11,
            "arm_drop": 0.075, "arm_x": 0.125, "arm_up": 0.125, "arm_down": 0.095, "arm_z": 0.08}

MATERIALS = {  # name: (roughness, metallic, double sided)
    "skin": (0.55, 0.0, False), "shorts": (0.82, 0.0, True), "vest": (0.72, 0.0, True),
    "boots": (0.6, 0.0, True), "helmet": (0.38, 0.0, True), "strap": (0.7, 0.0, True), "frame": (0.35, 0.0, True),
    "lens": (0.05, 0.85, True),
    # v0.16: the rest of the wardrobe, and the eyes (which leave the skin, so the skin's tone can change without them)
    "eyes": (0.4, 0.0, False), "tee": (0.88, 0.0, True), "wetsuit": (0.7, 0.0, True), "hoodie": (0.9, 0.0, True),
    "cap": (0.85, 0.0, True), "hat": (0.9, 0.0, True), "hair": (0.9, 0.0, True), "hairlong": (0.88, 0.0, True), "hairtail": (0.88, 0.0, True),
}
EYEWEAR = ("", "Round", "Sport", "Quest")
for suffix in EYEWEAR[1:]:
    for kind in ("frame", "lens"):
        MATERIALS[kind+suffix] = MATERIALS[kind]
# materials whose colour the game sets (js/18-rider-look.js): COLOR_0 is a multiplier on the garment's first colour and
# its alpha says how much of the vertex is the second. The rest (skin, eyes, boots, strap) keep their baked colours.
TINTED = {"shorts", "vest", "helmet", "frame", "lens", "tee", "wetsuit", "hoodie", "cap", "hat", "hair", "hairlong", "hairtail"}
# the wardrobe's cut for each body, in metres, like VEST_FIT; body B is slighter, so its openings are
TINTED.update(k for k in MATERIALS if k.startswith(("frame","lens")))
FITS = {"A": {"vest": VEST_FIT, "tee_neck": (0.066, 0.004, 0.022, 0.085), "hoodie_neck": (0.075, 0.0, 0.045, 0.1)},
        "B": {"vest": dict(VEST_FIT, neck_w=0.066, neck_front=0.1, arm_x=0.108, arm_up=0.11, arm_down=0.085, arm_z=0.072),
              "tee_neck": (0.056, 0.004, 0.02, 0.078), "hoodie_neck": (0.064, 0.0, 0.04, 0.09)}}

# the parts that carry the body's texture atlas, for the skin and cloth maps (tools/rider_textures.py)
MAPPED = {"skin", "shorts", "vest", "tee", "wetsuit", "hoodie"}


# ------------------------------------------------------------------ MakeHuman data
def load_obj(path):
    """The mesh and its own texture atlas: uv_faces indexes uv the way faces indexes verts."""
    verts, faces, groups, uv, uv_faces = [], [], [], [], []
    group = None
    for line in path.read_text().splitlines():
        if line.startswith("v "):
            verts.append([float(x) for x in line.split()[1:4]])
        elif line.startswith("vt "):
            uv.append([float(x) for x in line.split()[1:3]])
        elif line.startswith("g "):
            group = line.split(None, 1)[1].strip()
        elif line.startswith("f "):
            corners = [t.split("/") for t in line.split()[1:]]
            faces.append([int(c[0]) - 1 for c in corners])
            uv_faces.append([int(c[1]) - 1 for c in corners])
            groups.append(group)
    return np.array(verts), np.array(faces), np.array(groups), np.array(uv), np.array(uv_faces)


def load_target(data, name):
    idx, off = [], []
    for line in gzip.open(data / "targets" / (name + ".target.gz")).read().decode().splitlines():
        p = line.split()
        if len(p) == 4 and not line.startswith("#"):
            idx.append(int(p[0]))
            off.append([float(x) for x in p[1:]])
    return np.array(idx, dtype=int), np.array(off)


def macro_components(macro, name, value):
    out = []
    for part in macro[name]["parts"]:
        lo, hi = part["lowest"], part["highest"]
        if lo < value < hi:
            t = (value - lo) / (hi - lo)
            if part["low"]:
                out.append((part["low"], round(1 - t, 4)))
            if part["high"]:
                out.append((part["high"], round(t, 4)))
    return out


def macro_targets(data, info, cutoff=0.01):
    """MPFB2's TargetService.calculate_target_stack_from_macro_info_dict, minus the female-only breast targets."""
    macro = json.loads((data / "targets" / "macrodetails" / "macro.json").read_text())["macrotargets"]
    c = {k: macro_components(macro, k, info[k]) for k in ("gender", "age", "muscle", "weight", "proportions", "height")}
    out = []
    for race, rw in info["race"].items():
        for a, aw in c["age"]:
            for g, gw in c["gender"]:
                if rw * gw * aw > cutoff:
                    out.append((f"macrodetails/{race}-{g}-{a}", rw * gw * aw))
    for g, gw in c["gender"]:
        for a, aw in c["age"]:
            for m, mw in c["muscle"]:
                for w, ww in c["weight"]:
                    base = gw * aw * mw * ww
                    if base > cutoff:
                        out.append((f"macrodetails/universal-{g}-{a}-{m}-{w}", base))
                    for h, hw in c["height"]:
                        if base * hw > cutoff:
                            out.append((f"macrodetails/height/{g}-{a}-{m}-{w}-{h}", base * hw))
                    for p, pw in c["proportions"]:
                        if base * pw > cutoff and a != "baby":
                            out.append((f"macrodetails/proportions/{g}-{a}-{m}-{w}-{p}", base * pw))
    return out


# ------------------------------------------------------------------ geometry helpers
def vertex_normals(P, tris):
    n = np.zeros_like(P)
    fn = np.cross(P[tris[:, 1]] - P[tris[:, 0]], P[tris[:, 2]] - P[tris[:, 0]])
    for k in range(3):
        np.add.at(n, tris[:, k], fn)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


def quads_to_tris(q):
    return np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])


def adjacency(quads, n):
    nb = [set() for _ in range(n)]
    for f in quads:
        for i in range(4):
            a, b = f[i], f[(i + 1) % 4]
            nb[a].add(b)
            nb[b].add(a)
    return nb


def ring_depth(mask, nb, maxd=6):
    """For vertices inside mask: how many edge rings in from the region's border (border = 0)."""
    depth = np.full(len(mask), -1)
    frontier = [v for v in np.nonzero(mask)[0] if any(not mask[u] for u in nb[v])]
    for v in frontier:
        depth[v] = 0
    d = 0
    while frontier and d < maxd:
        d += 1
        nxt = []
        for v in frontier:
            for u in nb[v]:
                if mask[u] and depth[u] < 0:
                    depth[u] = d
                    nxt.append(u)
        frontier = nxt
    depth[mask & (depth < 0)] = maxd
    return depth


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def paint(base, colour, w):
    """Blend colour into base by weight w (0..1 per vertex): soft edges instead of quad-shaped stair-steps."""
    return base * (1 - w[:, None]) + colour * w[:, None]


def dim(c, k):
    """Scale a colour's shade by k, leaving its alpha (the share of the second colour) alone."""
    c = c.copy()
    c[:, :3] *= k
    return c


def shade4(n, s=1.0, t=0.0):
    """n vertices of shade s (a number or an RGB) with t of the second colour."""
    out = np.zeros((n, 4))
    out[:, :3] = s
    out[:, 3] = t
    return out


def encode(target, a, b, t):
    """The vertex colour (shade, t) that makes mix(a, b, t) * shade come to target: so a default garment looks as it
    always did, and any other first colour keeps its seams and trim."""
    base = a * (1 - t[:, None]) + b * t[:, None]
    s = np.where(base > 1e-4, target / np.maximum(base, 1e-4), 1.0)
    return np.hstack([np.clip(s, 0, 1), t[:, None]])


def split_seams(pos, nrm, col, w, tris, corner_uv):
    """Give each vertex one place in the texture atlas: a vertex the atlas cuts through becomes one vertex a side, with
    everything else about it the same. corner_uv is per triangle corner, (len(tris), 3, 2). The last thing done to a part,
    after its smoothing and normals, so a cut never opens or shades differently."""
    key = np.round(corner_uv.reshape(-1, 2) * 65535).astype(np.int64)
    flat = tris.reshape(-1)
    _, first, back = np.unique(np.column_stack([flat, key]), axis=0, return_index=True, return_inverse=True)
    v = flat[first]
    return pos[v], nrm[v], col[v], w[v], back.reshape(tris.shape), corner_uv.reshape(-1, 2)[first]


def subdivide(q, pos, nrm, w, quv=None):
    """Split every quad into four at its edge midpoints and centre, averaging positions, normals and weights, so a
    garment has the resolution for seams and a smooth edge where the body mesh is coarse. quv, the quads' corners in the
    texture atlas (len(q), 4, 2), is split along with them and returned last."""
    n, edges = len(pos), {}
    for f in q:
        for i in range(4):
            edges.setdefault((min(f[i], f[(i + 1) % 4]), max(f[i], f[(i + 1) % 4])), n + len(edges))
    E = np.array(list(edges), dtype=int).reshape(-1, 2)
    mid = lambda a, b: edges[(min(a, b), max(a, b))]
    out = []
    for i, (a, b, c, d) in enumerate(q):
        ab, bc, cd, da, ce = mid(a, b), mid(b, c), mid(c, d), mid(d, a), n + len(E) + i
        out += [[a, ab, ce, da], [ab, b, bc, ce], [ce, bc, c, cd], [da, ce, cd, d]]
    grow = lambda x: np.vstack([x, x[E].mean(1), x[q].mean(1)])
    nn = grow(nrm)
    res = np.array(out), grow(pos), nn / np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-12), grow(w)
    if quv is None:
        return res
    a, b, c, d = quv.transpose(1, 0, 2)
    ab, bc, cd, da, ce = (a + b) / 2, (b + c) / 2, (c + d) / 2, (d + a) / 2, (a + b + c + d) / 4
    luv = np.stack([np.stack(k, 1) for k in ((a, ab, ce, da), (ab, b, bc, ce), (ce, bc, c, cd), (da, ce, cd, d))], 1)
    return *res, luv.reshape(-1, 4, 2)


def hull_reach(xz, angles):
    """How far a taut line round these 2D points stands from the origin (which it must enclose) at each angle, measured
    from the second axis toward the first: atan2(x, z)."""
    pts = xz[np.lexsort((xz[:, 1], xz[:, 0]))]

    def half(ps):
        h = []
        for q in ps:
            while len(h) > 1 and (h[-1][0] - h[-2][0]) * (q[1] - h[-2][1]) - (h[-1][1] - h[-2][1]) * (q[0] - h[-2][0]) <= 0:
                h.pop()
            h.append(q)
        return h[:-1]

    H = np.array(half(pts) + half(pts[::-1]))
    d, best = np.stack([np.sin(angles), np.cos(angles)], 1), np.zeros(len(angles))
    for a, b in zip(H, np.roll(H, -1, 0)):
        e = b - a
        den = d[:, 0] * e[1] - d[:, 1] * e[0]
        with np.errstate(divide="ignore", invalid="ignore"):
            t, u = (a[0] * e[1] - a[1] * e[0]) / den, (a[0] * d[:, 1] - a[1] * d[:, 0]) / den
        best = np.where((t > 0) & (u >= -1e-6) & (u <= 1 + 1e-6), np.maximum(best, t), best)
    return best


def hang(cloud, axis, top, bottom, taper, step=0.01, spokes=72):
    """The surface cloth makes as it hangs round a limb or the trunk. Each slice of the body (cloud, its points) has a taut
    line drawn round it, and no slice is tighter than the one above less taper (metres in per metre down; below nought the
    cloth flares). axis(heights) gives the middle, (x, z), to measure from. Returns rho_at(points) -> (the middle at each
    point's height, the point from there, how far that is, how far out the cloth hangs that way)."""
    hs = np.arange(top, bottom - step, -step)
    angles, mid, R = np.arange(spokes) * 2 * np.pi / spokes, axis(hs), []
    for h, o in zip(hs, mid):
        rho = hull_reach(cloud[np.abs(cloud[:, 1] - h) < 0.018][:, [0, 2]] - o, angles)
        R.append(np.maximum(rho, R[-1] - taper * step) if R else rho)
    R = np.array(R)
    for _ in range(3):  # round the corners off, outward only
        R = np.maximum(R, (np.roll(R, 1, 1) + R + np.roll(R, -1, 1)) / 3)

    def rho_at(p):
        o = axis(p[:, 1])
        d = p[:, [0, 2]] - o
        a = np.mod(np.arctan2(d[:, 0], d[:, 1]), 2 * np.pi) / (2 * np.pi) * spokes
        f = np.clip((top - p[:, 1]) / step, 0, len(hs) - 1.001)
        i, k = f.astype(int), a.astype(int)
        u, v, at = f - i, a - k, lambda ii, kk: R[ii, kk % spokes]
        return o, d, np.linalg.norm(d, axis=1), (at(i, k) * (1 - v) + at(i, k + 1) * v) * (1 - u) + (at(i + 1, k) * (1 - v) + at(i + 1, k + 1) * v) * u

    return rho_at


def stand_off(points, cloth, normals, clear):
    """Points pushed out until they stand at least clear above the cloth they lie on."""
    points = points.copy()
    for _ in range(4):
        k = ((points[:, None] - cloth[None]) ** 2).sum(2).argmin(1)
        points += normals[k] * np.maximum(0, clear - ((points - cloth[k]) * normals[k]).sum(1))[:, None]
    return points


def largest_component(mask, quads):
    """Keep the biggest connected patch of the quads that lie wholly inside mask (drops stray islands)."""
    q = quads[mask[quads].all(1)]
    parent = {v: v for v in np.unique(q)}

    def find(v):
        while parent[v] != v:
            parent[v] = parent[parent[v]]
            v = parent[v]
        return v

    for f in q:
        for v in f[1:]:
            parent[find(v)] = find(f[0])
    roots = np.array([find(v) for v in parent])
    keep = np.array(list(parent))[roots == collections.Counter(roots.tolist()).most_common(1)[0][0]]
    out = np.zeros_like(mask)
    out[keep] = True
    return out


def box(centre, ax, ay, half):
    """A flat-shaded box centred on centre, its edges along the unit vectors ax, ay and their cross product, with the
    given half sizes along each."""
    A = [ax, ay, np.cross(ax, ay)]
    pos, nrm, tris = [], [], []
    for i in range(3):
        du, dv = A[(i + 1) % 3] * half[(i + 1) % 3], A[(i + 2) % 3] * half[(i + 2) % 3]
        for s in (1, -1):
            c, k = centre + A[i] * s * half[i], len(pos)
            pos += [c - du - dv, c + du - dv, c + du + dv, c - du + dv]
            nrm += [A[i] * s] * 4
            tris += [[k, k + 1, k + 2], [k, k + 2, k + 3]] if s > 0 else [[k, k + 2, k + 1], [k, k + 3, k + 2]]
    return np.array(pos), np.array(nrm), np.array(tris)


def complexion(pos, normal, eye, head, which, features=True):
    """Paint in bind space, relative to each face. Skin swatches scale the result together. features: the beard, lips and
    brows too (tools/rider_textures.py paints its own, finer)."""
    x, y, z = pos.T
    u, v = np.abs(x), y - eye[1]
    def spot(cx, cy, sx, sy):
        return np.exp(-((u - cx) / sx)**2 - ((v - cy) / sy)**2)

    face = smoothstep(eye[2] - 0.02, eye[2] + 0.005, z)
    col = np.tile(SKIN, (len(y), 1))
    # Warmth at the cheeks, nose, ears and joints. Deeper colour at the eye sockets and under the chin.
    flush = spot(0.047, -0.024, 0.022, 0.023) + spot(0, -0.039, 0.014, 0.013)
    flush += spot(0.078, -0.014, 0.016, 0.035)
    for joint in ('lowerarm_l', 'calf_l', 'hand_l'):
        j = head[joint]
        flush += 0.66 * np.exp(-((u-j[0])**2 + (y-j[1])**2 + (z-j[2])**2) / 0.005)
    col *= 1 + flush[:, None] * np.array([0.045, -0.15, -0.13])
    shade = 1 - 0.38 * face * spot(eye[0], 0.001, 0.025, 0.014)
    shade -= 0.32 * spot(0, -0.117, 0.063, 0.027)
    shade -= 0.25 * np.exp(-((y - head["calf_l"][1] - 0.06) / 0.04)**2)
    shade -= 0.31 * np.exp(-((y - 0.23) / 0.038)**2)
    col *= shade[:, None]
    if not features:
        return col * (0.91 + 0.09*normal[:, 1:2])
    # A cool five o'clock shadow, tapering down from the sideburns.
    if which == 'A':
        beard = smoothstep(-0.042 + 0.45*u, -0.077 + 0.45*u, v) * smoothstep(-0.131, -0.108, v)
        col = paint(col, col * [0.56, 0.63, 0.75], beard * face * (0.61 + 0.06*np.sin(4000*u+732*v)))
    lip_y = -0.068 if which == 'A' else -0.061
    lip = spot(0, lip_y, 0.023, 0.007) * face
    col = paint(col, col * [0.9, 0.49, 0.58], lip)
    brow_y = 0.014 + 0.005 * np.cos(75*(u-0.036))
    brow = np.exp(-((v-brow_y)/0.004)**2) * smoothstep(0.008, 0.017, u) * smoothstep(0.056, 0.043, u)
    col = paint(col, srgb('#291b19'), np.minimum(1, brow*1.35)*face)
    return col * (0.91 + 0.09*normal[:, 1:2])


def wake_boot(add, head, bix, side, sole, length):
    """Cross sections in mm from the heel to the toe. The sole follows the plate rigidly.
    Blend the tongue, straps and cuff up the shin together, with a return inside the liner."""
    foot = head['foot_'+side]
    forward = head['ball_'+side] - foot
    forward[1] = 0
    forward /= np.linalg.norm(forward)
    right = np.cross([0., 1., 0.], forward)
    centre = foot + forward * length
    calf = head['calf_'+side]
    count = 24
    ang = np.arange(count) * (2*np.pi/count)
    rounded = lambda a: np.sign(a) * np.abs(a)**0.68
    x, z = rounded(np.sin(ang)), rounded(np.cos(ang))
    # height, half-width, rear, front, colour. Finer rings give the sole and ankle bands a crisp edge.
    profile = [
        (0,58,-145,145,'13171b'),(5,63,-150,150,'111316'),(12,64,-151,151,'343b41'),
        (14,64,-151,151,'a5bc71'),(17,64,-151,151,'a5bc71'),(20,63,-150,150,'16191c'),
        (33,63,-149,149,'24282c'),(39,62,-148,147,'111519'),(48,60,-147,144,'15191d'),
        (61,58,-146,132,'454c52'),(71,56,-145,103,'24272a'),(85,55,-143,55,'24282b'),
        (95,56,-141,27,'101316'),(99,59,-143,24,'3c454b'),(123,58,-141,7,'30383e'),
        (126,55,-139,1,'101316'),(141,55,-138,-1,'13161a'),(152,57,-139,-2,'242a30'),
        (156,60,-142,1,'14181a'),(181,61,-142,0,'24272a'),(184,59,-139,-2,'0d1114'),
        (190,57,-137,-4,'465056'),(197,63,-143,2,'191c20'),(209,64,-144,3,'13171a'),
        (216,57,-137,-4,'222932'),(218,53,-134,-7,'889d50'),(218,48,-129,-12,'17191b'),
        (204,44,-125,-16,'0b0d10'),(136,40,-121,-20,'08090a')]
    rows, weights, colours, faces = [], [], [], []
    for j,(h,w,back,front,colour) in enumerate(profile):
        Y = h/1000 - sole
        f = smoothstep(0.035, 0.176, Y)
        offset = (calf-foot) * ((Y-foot[1])/(calf[1]-foot[1]))
        offset[1] = 0
        mid = (back+front)/2000
        p = (centre + f*(offset - forward*(mid+length)) + [0,Y-foot[1],0]
             + np.outer(x*w/1000, right) + np.outer(mid+z*(front-back)/2000, forward))
        wt = np.zeros((count, len(bix)))
        wt[:, bix['foot_'+side]], wt[:, bix['calf_'+side]] = 1-f, f
        c = np.tile(srgb('#'+colour), (count, 1))
        if 8 <= j < 22:
            if j in (13,14,18,19):
                c[(z > 0.34) & (np.abs(x) > 0.8)] = srgb('#80868c')
                c[(z > 0.95)] = srgb('#52585d')
            else:
                c[z > 0.72] = srgb('#111316')
                c[z < -0.95] = srgb('#373e43')
        if j in (21,22,23):
            c[z < -0.98] = BOOT_TRIM
        rows.append(p)
        weights.append(wt)
        colours.append(c)
        if j:
            for i in range(count):
                a, b = (j-1)*count+i, (j-1)*count+(i+1)%count
                faces.extend([[a,b,a+count],[b,b+count,a+count]])
    faces.extend([[0,i+1,i] for i in range(1,count-1)])

    outer = np.array([q[:4] for q in profile[:24]], float)

    def skin_of_boot(h, a, out):
        """Points on the boot's outside (h mm up, at angles a from the toe), stood off by out mm; and their weights."""
        w, back, front = (np.interp(h, outer[:, 0], outer[:, i]) for i in (1, 2, 3))
        X, Z, Y = rounded(np.sin(a)), rounded(np.cos(a)), h/1000 - sole
        f = smoothstep(0.035, 0.176, Y)
        offset = (calf-foot) * ((Y-foot[1])/(calf[1]-foot[1]))
        offset[1] = 0
        mid = (back+front)/2000
        q = (centre + f*(offset - forward*(mid+length)) + [0,Y-foot[1],0]
             + np.outer(X*(w+out)/1000, right) + np.outer(mid+Z*(front-back+2*out)/2000, forward))
        wt = np.zeros((len(a), len(bix)))
        wt[:, bix['foot_'+side]], wt[:, bix['calf_'+side]] = 1-f, f
        return q, wt

    def patch(grid, wts, colour, closed=False):
        """Rows of points, outside facing away from the boot, as faces."""
        base, n = sum(len(q) for q in rows), len(grid[0])
        for q, wt in zip(grid, wts):
            rows.append(q)
            weights.append(wt)
            colours.append(np.tile(srgb(colour), (n, 1)))
        for j in range(len(grid) - (0 if closed else 1)):
            for i in range(n - 1):
                a, b = base + j*n + i, base + (j+1) % len(grid) * n + i
                faces.extend([[a, a+1, b], [a+1, b+1, b]])

    # two webbing straps over the instep and the shin, each with a plastic ladder where it closes
    for low, high, reach in ((104, 124, 2.0), (160, 180, 2.2)):
        a = np.linspace(-reach, reach, 15)
        lines = [skin_of_boot(h, a, out) for h, out in ((low, 0.5), (low+1.5, 5), (high-1.5, 5), (high, 0.5))]
        patch([q for q, _ in lines], [w for _, w in lines], '#4d555c')
        a = np.linspace(0.75, 1.25, 4) * (1 if side == 'l' else -1)
        a = np.sort(a)
        lines = [skin_of_boot(h, a, out) for h, out in ((low-3, 1), (low-2, 9), (high+2, 9), (high+3, 1))]
        patch([q for q, _ in lines], [w for _, w in lines], '#15181b')
    # the tongue: up out of the cuff at the front, a hand's width, curving with the shin
    a = np.linspace(-0.85, 0.85, 7)
    lines = []
    for h, out, lift in ((206, -5, 0), (222, 1, 0), (240, 5, 0), (247, 3, 0), (246, -3, 0), (232, -8, 0), (212, -13, 0)):
        q, wt = skin_of_boot(min(h, 210), a, out)
        q = q + [0, max(h - 210, 0)/1000, 0] - [0, 0.012, 0] * (np.abs(a[:, None])/0.85)**3 * (h > 215)
        lines.append((q, wt))
    patch([q for q, _ in lines], [w for _, w in lines], '#24292e')
    p, tri = np.vstack(rows), np.array(faces)
    add('boots', p, vertex_normals(p, tri), np.vstack(colours), np.vstack(weights), tri)


# ------------------------------------------------------------------ build
def lobster_eyewear(add, eye, ear, joint, bones, style):
    """Reference silhouettes from Lobster Eyewear. Work in mm about the midpoint of the eyes."""
    sport = style in ("Sport", "Quest")
    round_lens = style == "Round"
    half = style == "Quest"
    # Fit the frame to each head. Both bodies have similar eye spacing but different ear depths.
    ex, ey, ez = (ear - eye) * 1000
    width = ex - 7
    depth = 33 if ex > 78 else 36
    wrap = 36 if sport else 11
    hinge = depth - wrap
    arm_y = 10 if sport else 12
    parts = {"frame": ([], [], []), "lens": ([], [], [])}

    def front(x, y, offset=0):
        t = x / width
        return [x, y, depth - wrap * (0.72*t*t + 0.28*t**4) - 0.0015*y*y + offset]

    def surface(name, rings, mix, loop=False, cap=False):
        # Join cross-sections without splitting the normals at the seam.
        points, faces, masks = parts[name]
        start, count, size = len(points), len(rings), len(rings[0])
        for i, ring in enumerate(rings):
            points.extend(ring)
            masks.extend([mix[i]]*size)
            if i or loop:
                for j in range(size):
                    a = start + ((i-1) % count)*size
                    b = start + i*size
                    k = (j+1) % size
                    faces.extend([[a+j, a+k, b+j], [a+k, b+k, b+j]])
        if cap:
            end = start + (count-1)*size
            for j in range(1, size-1):
                faces.extend([[start, start+j+1, start+j], [end, end+j, end+j+1]])

    temples = []

    def bar(path, loop=False, temple=False):
        # Each station is (centre, half-height in the front plane, half-depth, rubber mask).
        rings = []
        centres = np.array([p[0] for p in path], dtype=float)
        for i, (p, h, d, _) in enumerate(path):
            tangent = centres[(i+1) % len(path) if loop else min(i+1,len(path)-1)] - centres[i-1 if i or loop else 0]
            tangent /= np.linalg.norm(tangent)
            # Keep the ear pieces upright even as they curve down behind the ears.
            axis = np.array([1,0,0]) if temple else np.array([0,0,1])
            up = np.cross(axis, tangent)
            up /= np.linalg.norm(up)
            side = np.cross(tangent, up)
            bevel = [(1,.62),(.7,1),(-.7,1),(-1,.62),(-1,-.62),(-.7,-1),(.7,-1),(1,-.62)]
            rings.append([p + up*(h*u) + side*(d*v) for u,v in bevel])
        if temple:
            start = len(parts["frame"][0])
            temples.extend(range(start,start+len(rings)*len(rings[0])))
        surface("frame", rings, [p[3] for p in path], loop, not loop)

    if sport:
        # Swept cylindrical shield with nose cut-out. The Quest has an open lower edge.
        xs = [0, 4, 7, 9, 12, 15, 18, 22, 28, 35, 42, 49, 55, 60, 63, 66, 68, 70, 71, 72]
        lower = [-1,-1,-3,-7,-17,-26,-29,-30,-30,-30,-30,-29,-28,-27,-26,-25,-24,-21,-13,11]
        upper = [24,24,24,24,24,24,24,24,24,24,24,23,23,22,21,19,16,14,13,12]
        cols = list(zip(xs,lower,upper))
        cols = [(-x,y,z) for x,y,z in cols[:0:-1]] + cols
        cols = [(x*width/72, y, z) for x,y,z in cols]
        pts, tris, mask = parts["lens"]
        for i,(x,lo,hi) in enumerate(cols):
            for j in range(5):
                y = lo + (hi-lo)*j/4
                pts.append(front(x,y))
                mask.append(0)
                if i and j:
                    a = len(pts)-7
                    tris.extend([[a,a+5,a+6],[a,a+6,a+1]])
        bar([(front(x,hi,0.5),1.65 if half else 2.1,2.4,0) for x,lo,hi in cols])
        brow_end = len(parts["frame"][0])
        bar([(front(x,lo),2.1 if abs(x)<17 else 1.45,2,1)
             for x,lo,hi in cols if not half or abs(x)<17])
    else:
        # A rounded square with flared outer corners, or a circular panto lens.
        for sign in (-1,1):
            contour = []
            for angle in np.linspace(0, 2*np.pi, 36, endpoint=False):
                c,s = np.cos(angle),np.sin(angle)
                if round_lens:
                    x,y = 36 + 25*c, -4 + 24*s
                else:
                    power = lambda v: np.sign(v)*abs(v)**0.71
                    x = 37 + 27*power(c)*(1+0.105*s) + 2*s
                    y = -4 + 23*power(s) + 1.8*c
                contour.append((x*sign,y))
            bar([(front(x,y), 2.0 if round_lens else 2.5+0.85*max(0,y/19), 2.5,0)
                 for x,y in contour], loop=True)
            # Recessed, slightly convex mirror with a shared centre and concentric rings.
            pts, tris, mask = parts["lens"]
            centre = (36 if round_lens else 37)*sign
            start = len(pts)
            pts.append(front(centre,-4,1.4))
            mask.append(0)
            for k,r in enumerate([.33,.66,.985]):
                base = len(pts)
                for j,(x,y) in enumerate(contour):
                    pts.append(front(centre+(x-centre)*r, -4+(y+4)*r, 1.4-2.1*r*r))
                    mask.append(0)
                    a,b = base+j, base+(j+1)%len(contour)
                    if sign<0:
                        a,b = b,a
                    if not k:
                        tris.append([start,a,b])
                    else:
                        n = len(contour)
                        tris.extend([[a-n,a,b],[a-n,b,b-n]])
        bar([(front(x, 10 - 0.023*x*x, -0.8), 2.8 if round_lens else 4, 2.6, 0)
             for x in [-13,-10,-6,0,6,10,13]])

    for sign in (-1,1):
        # The return on the bridge reaches back to rest on the side of the nose.
        bar([(front(sign*x,y,z-2.3 if sport else z),r,2.3,int(sport)) for x,y,z,r in
             [(9,1,-1,2.3),(10,-3,-4,2.8),(11,-7,-6,2.5),(12,-10,-6,1.7)]])
        # Hinges, tapered arms, then soft hooked tips. Rest each temple just above the ear.
        if not sport:
            at = 55 if round_lens else 62
            bar([(front(sign*x, y), h, 2.7, 0) for x,y,h in
                 [(at,10,3),(at+4,11,3.8),(width-3,12,4.3),(width,12,4)]])
        sections = [(width,arm_y,hinge+2,4.6), (width+1,arm_y,hinge-4,5.2),
                    (width+2,arm_y,hinge-12,5), (ex-3,arm_y-1,ez+39,4.4),
                    (ex-3,ey+25,ez+18,3.5), (ex-4,ey+23,ez,3.3),
                    (ex-5,ey+19,ez-9,3.2), (ex-6,ey+9,ez-19,3.4),
                    (ex-6,ey+4,ez-24,2.8), (ex-6,ey+3,ez-25,1.6)]
        bar([([sign*x,y,z],h,2.1 if i<4 else 1.8, int(sport and i>=4))
             for i,(x,y,z,h) in enumerate(sections)], temple=True)

    for kind,(points,faces,masks) in parts.items():
        p,tri = np.array(points),np.array(faces)
        if kind == "lens":
            # Blue sky along the brow, warmer water below, and an edge shift in the mirror coating.
            masks = np.clip(0.38 + p[:,1]*0.018 + 0.37*(p[:,0]/width)**2,0,1)
        colours = shade4(len(p))
        colours[:,3] = masks
        if kind == "frame" and half:
            # The yellow Afternoon Side Quest has a red brow over yellow arms.
            colours[:brow_end,:3] = [1,0.05,0.12]
        weights = np.zeros((len(p),bones))
        weights[:,joint] = 1
        add(kind+style, eye+p/1000, vertex_normals(p,tri), colours, weights, tri)
        if kind == "frame":
            # Both outside faces read left-to-right. No UVs cross the bridge.
            x,y,z = p[temples].T
            uv = np.full((len(p),2), -1.0, dtype=np.float32)
            uv[temples,0] = 0.5 - np.sign(x)*(z-hinge+20)/26
            uv[temples,1] = 0.5 + (y-arm_y+0.4)/4.93
    return uv


def base_body(mpfb, which="A", **macro):
    """The bare body at rest, in metres with its soles on the ground, before any part of it is hidden: every vertex of the
    base mesh, the body's own quads and their corners in the texture atlas, then all the quads and their group names. macro: sliders to change."""
    data = pathlib.Path(mpfb) / "src" / "mpfb" / "data"
    V, quads, fgroup, atlas, uv_quads = load_obj(data / "3dobjs" / "base.obj")
    for name, w in macro_targets(data, dict(BODIES[which], **macro)):
        idx, off = load_target(data, name)
        if len(idx):  # the all-average target is empty: it moves nothing
            V[idx] += w * off
    P = V * 0.1  # decimetres -> metres; base mesh is Y up, facing +Z, like glTF
    body_q = quads[fgroup == "body"]
    body_uv = atlas[uv_quads[fgroup == "body"]] * [1, -1] + [0, 1]  # the atlas's v runs up, glTF's down
    body_v = np.unique(body_q)
    P[:, 1] -= P[body_v, 1].min()  # soles on y = 0
    P[:, 0] -= P[body_v, 0].mean()
    return P, body_q, body_uv, quads, fgroup


def skeleton(data, P, quads, fgroup):
    """The rig on this body: its bones (parents first), their definitions, where each starts, and the vertices of each group."""
    # joints: centre of each helper cube, or the mean of listed vertices
    gverts = collections.defaultdict(set)
    for f, g in zip(quads, fgroup):
        gverts[g].update(f.tolist())

    def joint(spec):
        if spec["strategy"] == "CUBE":
            return P[sorted(gverts[spec["cube_name"]])].mean(0)
        if spec["strategy"] == "MEAN":
            return P[spec["vertex_indices"]].mean(0)
        return P[spec["vertex_index"]]

    rig = json.loads((data / "rigs" / "standard" / "rig.game_engine.json").read_text())
    order, seen = [], set()

    def visit(b):
        if b in seen:
            return
        if rig[b]["parent"]:
            visit(rig[b]["parent"])
        seen.add(b)
        order.append(b)

    for b in sorted(rig):
        visit(b)
    head = {b: joint(rig[b]["head"]) for b in order}
    return order, rig, head, gverts


def build(mpfb, which="A"):
    fit = FITS[which]
    VEST_FIT = fit["vest"]
    data = pathlib.Path(mpfb) / "src" / "mpfb" / "data"
    P, body_q, body_uv, quads, fgroup = base_body(mpfb, which)
    body_v = np.unique(body_q)

    order, rig, head, gverts = skeleton(data, P, quads, fgroup)
    bix = {b: i for i, b in enumerate(order)}

    # skin weights: per vertex, by bone
    wjson = json.loads((data / "rigs" / "standard" / "weights.game_engine.json").read_text())["weights"]
    W = np.zeros((len(P), len(order)), dtype=np.float32)
    for b, lst in wjson.items():
        for v, w in lst:
            W[v, bix[b]] += w
    s = W.sum(1)
    head_only = s < 1e-6
    W[head_only, bix["head"]] = 1.0  # eye helpers carry no weights: they ride on the head
    W /= W.sum(1, keepdims=True)

    def wsum(*names):
        return sum(W[:, bix[n]] for n in names)

    tris_all = quads_to_tris(body_q)
    N = vertex_normals(P, tris_all)
    nb = adjacency(body_q, len(P))

    y = P[:, 1]
    knee_y = head["calf_l"][1]
    ankle_y = head["foot_l"][1]
    waist_y = head["spine_01"][1] + 0.02
    neck_y = head["neck_01"][1]
    in_body = np.zeros(len(P), bool)
    in_body[body_v] = True

    # ---- regions, decided per vertex from bone weights and height ----
    hem_y = knee_y + 0.06
    shorts = in_body & (wsum("pelvis", "thigh_l", "thigh_r", "spine_01") > 0.5) & (y > hem_y) & (y < waist_y + 0.03)
    arm = wsum("upperarm_l", "upperarm_r", "lowerarm_l", "lowerarm_r", "hand_l", "hand_r")
    # the impact vest is a gilet: broad straps over the shoulders, a round neck that dips at the front, a deep armhole
    # each side, and the hem over the top of the shorts. The neck opening is an ellipse round the neck, cut above a
    # neckline that drops toward the front; each armhole is an oval on the side of the chest round the arm's root
    nck = head["neck_01"]
    dz = P[:, 2] - nck[2]
    neck_line = nck[1] - VEST_FIT["neck_back"] - VEST_FIT["neck_drop"] * smoothstep(-0.02, 0.07, dz)
    in_neck = ((P[:, 0] / VEST_FIT["neck_w"]) ** 2 + (dz / np.where(dz > 0, VEST_FIT["neck_front"], 0.075)) ** 2 < 1) & (y > neck_line)
    sh = head["upperarm_l"]
    ay = y - (sh[1] - VEST_FIT["arm_drop"])
    in_arm = (np.abs(P[:, 0]) > VEST_FIT["arm_x"]) & (
        (ay / np.where(ay > 0, VEST_FIT["arm_up"], VEST_FIT["arm_down"])) ** 2 + ((P[:, 2] - sh[2]) / VEST_FIT["arm_z"]) ** 2 < 1)
    vest = largest_component(in_body & (y > waist_y - 0.07) & ~in_neck & ~in_arm & (arm < 0.45)
                             & (wsum("neck_01", "head") < 0.6) & (wsum("thigh_l", "thigh_r") < 0.3), body_q)
    boots = in_body & (wsum("foot_l", "foot_r", "ball_l", "ball_r", "calf_l", "calf_r") > 0.5) & (y < ankle_y + 0.2)

    # skin hidden under clothing goes; keep a few rings inside each opening so no gap shows
    hidden = np.zeros(len(P), bool)
    for region, keep_rings in ((shorts, 3), (vest, 3), (boots, 2)):
        hidden |= region & (ring_depth(region, nb) >= keep_rings)
    seen_q = ~hidden[body_q].all(1)
    skin_q = body_q[seen_q]
    eye_q = quads[np.isin(fgroup, ["helper-l-eye", "helper-r-eye"])]

    parts = {}  # material -> [positions, normals, colours, weights, triangles, places in the body's atlas or None]

    def add_part(mat, pos, nrm, col, w, tris, corner_uv=None):
        uv = None
        if corner_uv is not None:
            pos, nrm, col, w, tris, uv = split_seams(pos, nrm, col, w, tris, corner_uv)
        if mat in parts:
            p0, n0, c0, w0, t0, u0 = parts[mat]
            assert (uv is None) == (u0 is None), f"{mat}: all of a part is in the atlas or none of it"
            parts[mat] = [np.vstack([p0, pos]), np.vstack([n0, nrm]), np.vstack([c0, col]), np.vstack([w0, w]),
                          np.vstack([t0, tris + len(p0)]), None if uv is None else np.vstack([u0, uv])]
        else:
            parts[mat] = [pos, nrm, col, w, tris, uv]

    def submesh(quads_sel, pos=None, col=None):
        """Re-index a set of base-mesh quads into a compact mesh (positions/normals/weights from the base mesh)."""
        used = np.unique(quads_sel)
        remap = -np.ones(len(P), dtype=int)
        remap[used] = np.arange(len(used))
        tris = quads_to_tris(remap[quads_sel])
        pp = (P if pos is None else pos)[used]
        return used, pp, tris

    leye = P[sorted(gverts["joint-l-eye"])].mean(0)
    # body skin (and eyeballs behind the glasses)
    used, pp, tris = submesh(skin_q)
    add_part("skin", pp, N[used], complexion(pp, N[used], leye, head, which), W[used], tris, quads_to_tris(body_uv[seen_q]))
    used, pp, tris = submesh(eye_q)
    # Subdivide the eyeballs only. The concentric colour bands sit behind the eyelids and scale with the eye.
    eq = np.searchsorted(used, eye_q)
    ew = W[used]
    eq, pp, _, ew = subdivide(eq, pp, vertex_normals(pp, quads_to_tris(eq)), ew)
    tris = quads_to_tris(eq)
    eye = pp[pp[:, 0] > 0].mean(0)
    ex, ey, ez = np.abs(pp[:, 0])-eye[0], pp[:, 1]-eye[1], pp[:, 2]-eye[2]
    radius = np.hypot(ex, ey)
    ec = np.tile(EYE, (len(pp),1)) * (0.76 - 0.38*smoothstep(0, 0.006, ey))[:,None]
    for r, colour in [(0.0066,'#2c201b'), (0.005,'#70482e'), (0.0036,'#130f0e')]:
        ec[(radius < r) & (ez > 0)] = srgb(colour)
    eyes = (pp, vertex_normals(pp, tris), ec, ew, tris)

    # ---- clothing shells: the body surface pushed out along its normals, smoothed, with a thick rim ----
    def shell(region, thickness, colour_fn, mat, smooth_iters, subdiv=0, detail=None, rim_colour=None, stiff=0, info=None, hung=None, weigh=None, settle=3, bead=0):
        """colour_fn(skin position, skin normal, garment position) colours each vertex. subdiv splits each quad that
        many times first. stiff shrink-wraps it that many times (plain smoothing, held off the
        skin), so it bridges the hollows like stiff foam instead of showing the muscles under it. detail(base, normal)
        gives how far to press each vertex back in after smoothing (seams, quilting). rim_colour, if given, colours the
        folded edge of every opening. A tinted garment's colour_fn (and rim_colour) give four numbers per vertex: the
        shade, and the share of the second colour (see TINTED). info, if given, is filled with the opening's edge
        positions, for the hats' brims. hung(skin position, skin normal, garment position) moves cloth that hangs loose out to
        where it hangs, after the smoothing. weigh(skin position, weights) changes what the cloth follows. bead rolls every opening's edge outward by that
        much, with a crease behind it."""
        inside = region[body_q].all(1)
        q, quv = body_q[inside], body_uv[inside]
        used = np.unique(q)
        remap = -np.ones(len(P), dtype=int)
        remap[used] = np.arange(len(used))
        lq = remap[q]
        base, n0, wts = P[used], N[used], W[used]
        for _ in range(subdiv):
            lq, base, n0, wts, quv = subdivide(lq, base, n0, wts, quv)
        # edges: interior ones are shared by two quads, the opening's edge loops by one
        edges, directed, edge_uv = collections.Counter(), {}, {}
        for f, fuv in zip(lq, quv):
            for i in range(4):
                a, b = f[i], f[(i + 1) % 4]
                edges[(min(a, b), max(a, b))] += 1
                directed[(min(a, b), max(a, b))] = (a, b)  # as the (only) face on an open edge winds it
                edge_uv[(min(a, b), max(a, b))] = (fuv[i], fuv[(i + 1) % 4])
        E = np.array(list(edges))
        loop = collections.defaultdict(list)
        for (a, b), c in edges.items():
            if c == 1:
                loop[a].append(b)
                loop[b].append(a)
        border = np.zeros(len(base), bool)
        border[list(loop)] = True
        both = np.vstack([E, E[:, ::-1]])
        deg = np.bincount(both[:, 0], minlength=len(base))[:, None]
        t = thickness(base, n0)
        pos = base + n0 * t[:, None]
        # 1) iron each opening's edge loop into a smooth curve (selecting whole quads leaves stair-steps)
        for _ in range(30 * 4 ** subdiv):
            new = pos.copy()
            for v, r in loop.items():
                if len(r) == 2:
                    new[v] = 0.5 * pos[v] + 0.25 * (pos[r[0]] + pos[r[1]])
            pos = new
        # 2) Taubin smoothing of the inside (shrink, then un-shrink) so fabric skims over muscle and toes
        for _ in range(smooth_iters):
            for lam in (0.5, -0.53):
                avg = np.zeros_like(pos)
                np.add.at(avg, both[:, 0], pos[both[:, 1]])
                step = lam * (avg / np.maximum(deg, 1) - pos)
                step[border] = 0
                pos = pos + step
        # 3) shrink-wrap: smooth without un-shrinking, but never closer to the skin than the thickness
        for _ in range(stiff):
            avg = np.zeros_like(pos)
            np.add.at(avg, both[:, 0], pos[both[:, 1]])
            step = 0.5 * (avg / np.maximum(deg, 1) - pos)
            step[border] = 0
            pos = pos + step
            pos += n0 * np.maximum(0, t - ((pos - base) * n0).sum(1))[:, None]
        # 4) nowhere closer to the skin than most of the requested thickness, so nothing pokes through
        d = ((pos - base) * n0).sum(1)
        pos += n0 * np.maximum(0, 0.85 * t - d)[:, None]
        if hung is not None:
            pos = hung(base, n0, pos)
            for _ in range(settle):  # and settle it
                avg = np.zeros_like(pos)
                np.add.at(avg, both[:, 0], pos[both[:, 1]])
                step = 0.4 * (avg / np.maximum(deg, 1) - pos)
                step[border] = 0
                pos = pos + step
        if weigh is not None:
            wts = weigh(base, wts)
        if detail is not None:  # seams pressed in after the smoothing, so they stay crisp
            pos -= n0 * (detail(base, n0) * (~border if bead else 1))[:, None]
        if bead:
            behind = np.zeros(len(pos), bool)
            behind[both[border[both[:, 0]], 1]] = True
            pos += n0 * (bead * border - 0.25 * bead * (behind & ~border))[:, None]
        tris = quads_to_tris(lq)
        nrm = vertex_normals(pos, tris)
        col = colour_fn(base, n0, pos)
        # rim: fold each opening back toward the skin so the fabric shows its thickness. The rim gets its own
        # vertices facing out of the opening, so it shades as one smooth band
        rv = sorted(loop)
        nbr = collections.defaultdict(list)
        for a, b in E:
            nbr[a].append(b)
            nbr[b].append(a)
        out_dir = np.array([pos[v] - pos[[u for u in nbr[v] if not border[u]] or nbr[v]].mean(0) for v in rv])
        out_dir -= n0[rv] * (out_dir * n0[rv]).sum(1, keepdims=True)
        out_dir /= np.maximum(np.linalg.norm(out_dir, axis=1, keepdims=True), 1e-9)
        at = {v: i for i, v in enumerate(rv)}
        for _ in range(4 * 2 ** subdiv):  # even them out along the edge, so the band doesn't shade in streaks
            out_dir = np.array([0.5 * out_dir[i] + 0.25 * out_dir[[at[u] for u in loop[v]]].sum(0) * 2 / max(len(loop[v]), 1)
                                for i, v in enumerate(rv)])
            out_dir /= np.maximum(np.linalg.norm(out_dir, axis=1, keepdims=True), 1e-9)
        omap = {v: len(pos) + i for i, v in enumerate(rv)}
        imap = {v: len(pos) + len(rv) + i for i, v in enumerate(rv)}
        inner = pos[rv] - n0[rv] * (t[rv] * 0.8)[:, None]
        rim, rim_uv = [], []
        for key, c in edges.items():
            if c == 1:
                a, b = directed[key]  # walk the edge against its face's winding so the rim faces the same way
                rim += [[omap[b], omap[a], imap[a]], [omap[b], imap[a], imap[b]]]
                ua, ub = edge_uv[key]
                rim_uv += [[ub, ua, ua], [ub, ua, ub]]
        pos = np.vstack([pos, pos[rv], inner])
        nrm = np.vstack([nrm, out_dir, out_dir])
        if rim_colour is None:
            rc = (dim(col[rv], 0.75), dim(col[rv], 0.6))
        else:
            rc = (np.tile(rim_colour, (len(rv), 1)),) * 2
        if info is not None:
            info["rim"] = pos[rv].copy()
            info["rim_n"] = n0[rv].copy()
        col = np.vstack([col, *rc])
        corner_uv = quads_to_tris(quv)
        if rim:
            tris = np.vstack([tris, np.array(rim, dtype=int)])
            corner_uv = np.concatenate([corner_uv, rim_uv])
        add_part(mat, pos, nrm, col, np.vstack([wts, wts[rv], wts[rv]]), tris, corner_uv if mat in MAPPED else None)

    # ---- cloth that hangs ----
    # what it hangs on: the body without its arms or its fingers (at rest the hands are beside the hips, and a tee hung
    # round them is a tutu)
    fingers = sum(W[:, i] for b, i in bix.items() if b.split("_")[0] in ("index", "middle", "ring", "pinky", "thumb"))
    trunk_v = in_body & (arm + fingers < 0.3)
    crotch_y = P[trunk_v & (np.abs(P[:, 0]) < 0.008) & (y > knee_y + 0.1) & (y < waist_y), 1].min()
    trunk = hang(P[trunk_v & (wsum("neck_01", "head") < 0.3)],
                 lambda h: np.stack([0 * h, np.interp(h, [neck_y - 0.39, neck_y - 0.09], [0.0, -0.02])], 1), neck_y - 0.13, hem_y, 0.10)

    def leg_axis(side):
        k, t = head["calf_" + side], head["thigh_" + side]
        return lambda h: np.stack([np.interp(h, [k[1], t[1]], [k[i], t[i]]) for i in (0, 2)], 1)

    legs = {sg: hang(P[trunk_v & (P[:, 0] * sg > 0.004)], leg_axis(side), crotch_y - 0.01, hem_y - 0.02, 0.02) for side, sg in (("l", 1), ("r", -1))}

    def move_out(p, o, d, r0, rn):
        q = p.copy()
        q[:, [0, 2]] = o + d * (rn / np.maximum(r0, 1e-9))[:, None]
        return q

    def shorts_thickness(p, n):
        return 0.009 - 0.003 * smoothstep(waist_y - 0.16, waist_y - 0.10, p[:, 1])   # close at the hips, where a top hangs over them

    def shorts_hung(p, n, pos):
        """Each leg hangs from its own thigh, loose to the hem; much fuller and the two legs run into each other in a tuck."""
        # the seat and the front go straight across, from hip to hip
        o, d, r0, rho = trunk(pos)
        out = move_out(pos, o, d, r0, r0 + np.maximum(rho + 0.004 - r0, 0) * smoothstep(crotch_y - 0.02, crotch_y + 0.05, pos[:, 1])
                       * smoothstep(waist_y - 0.06, waist_y - 0.12, pos[:, 1]))   # but under a top they lie close
        for sg in (1, -1):
            k = np.nonzero(p[:, 0] * sg >= 0)[0]
            at = out[k]
            o, d, r0, rho = legs[sg](at)
            w = smoothstep(crotch_y, crotch_y - 0.105, at[:, 1])
            folds = 0.004 * np.sin(5 * np.arctan2(d[:, 0], d[:, 1]) + 30 * at[:, 1])
            inner = smoothstep(0.0, 0.05, at[:, 0] * sg)  # the seam between the legs stays put, so they do not meet between the thighs
            out[k] = move_out(at, o, d, r0, r0 + np.maximum(rho + 0.006 + folds * w - r0, 0) * w * inner)
        return out

    def trunk_hung(clear, hem, flare=0.010, close=0.0):
        """A top hangs from the chest and the shoulder blades, clear of the body, to a hem that is level all round."""
        def f(p, n, pos):
            o, d, r0, rho = trunk(pos)
            a, low = np.arctan2(d[:, 0], d[:, 1]), smoothstep(neck_y - 0.29, neck_y - 0.54, pos[:, 1])
            folds = low * (0.0045 * (1 + np.sin(6 * a + 9 * pos[:, 1])) + 0.002 * np.sin(11 * a - 14 * pos[:, 1]))   # outward only: a fold never reaches in to the shorts
            w = smoothstep(neck_y - 0.19, neck_y - 0.31, pos[:, 1]) * smoothstep(0.21, 0.17, np.abs(p[:, 0]))
            # under the arms, where they press against it, it lies closer
            w = w * (1 - close * smoothstep(0.6, 0.85, np.abs(np.sin(a))) * smoothstep(waist_y - 0.02, waist_y + 0.06, pos[:, 1]))
            # and down the front no further off than a tee's centimetre: cloth further out folds through the stomach in a crouch
            off = clear - max(clear - 0.010, 0) * smoothstep(0.0, 0.5, np.cos(a)) * smoothstep(waist_y + 0.22, waist_y + 0.12, pos[:, 1])
            q = move_out(pos, o, d, r0, r0 + np.maximum(rho + off + flare * low + folds - r0, 0) * w)
            # the cut follows the body's quads up and down: straighten it, taking the last of the cloth with it
            edge = (q[:, 1] < hem + 0.06) & (np.abs(p[:, 0]) < 0.25)
            bins = np.linspace(-np.pi, np.pi, 41)
            which_bin = np.digitize(a, bins) - 1
            floor = np.array([q[edge & (which_bin == b), 1].min(initial=np.inf) for b in range(40)])
            there = np.isfinite(floor)   # (a coarse mesh can leave a direction with no point near the hem)
            at = np.interp(a, ((bins[:-1] + bins[1:]) / 2)[there], floor[there], period=2 * np.pi)
            q[:, 1] += (hem - at) * smoothstep(hem + 0.10, hem + 0.02, q[:, 1]) * (np.abs(p[:, 0]) < 0.25)
            return q
        return f

    def off_the_thighs(p, w):
        """A top's hem hangs from the hips: a raised knee pushes it, but does not carry a corner of it up."""
        w, k = w.copy(), 0.4 * smoothstep(waist_y + 0.02, waist_y - 0.08, p[:, 1])
        for b in ("thigh_l", "thigh_r"):
            w[:, bix["pelvis"]] += w[:, bix[b]] * k
            w[:, bix[b]] *= 1 - k
        return w

    def shorts_colour(p, n, q):
        x, y, z = q.T
        h = y-hem_y
        # A diagonal colour block on one leg, with a smaller return on the other.
        line = h - 0.42*p[:, 2] - np.where(p[:, 0] > 0, 0.078, 0.022)   # by the thigh under it: straighter than by the folds
        panel = smoothstep(0.016, -0.012, line)
        band = smoothstep(waist_y - 0.012, waist_y - 0.006, y)
        seams = 0.25*np.exp(-((y-waist_y+0.009)/0.004)**2) + 0.32*np.exp(-((line-0.025)/0.016)**2) + 0.43*np.exp(-(h/0.012)**2)
        shade = (0.94 - seams) * (1-0.5*smoothstep(waist_y-0.12,waist_y-0.035,y))
        return shade4(len(p), (shade + 0.35*band)[:,None], panel)

    # the vest: closed-cell foam panels in neoprene, thickest front and back, thinner down the sides and over the
    # shoulders. A smooth yoke over the chest and shoulders, then three quilted rows to the hem, side panels in a darker
    # colour, a zip up the front and dark binding round every edge
    chest_y, hem_v = head["spine_03"][1] + 0.11, waist_y - 0.07
    rows = chest_y - (chest_y - hem_v) * np.arange(3) / 3  # the seam above each row

    def vest_thickness(p, n):
        return 0.027 - 0.008 * smoothstep(0.55, 0.85, np.abs(n[:, 0])) - 0.009 * smoothstep(0.45, 0.85, n[:, 1])

    def vest_seams(p, n):
        """0..1 per vertex: how much each is on a stitched seam (the rows, the side panels' edges, the zip)."""
        row = np.max([np.exp(-((p[:, 1] - r) / 0.008) ** 2) for r in rows], axis=0) * (p[:, 1] < chest_y + 0.01)
        side = np.exp(-((np.abs(n[:, 0]) - 0.7) / 0.05) ** 2) * (p[:, 1] < chest_y + 0.06)
        zip_ = np.exp(-(p[:, 0] / 0.007) ** 2) * (n[:, 2] > 0.3)
        return np.max([row, side, 0.6 * zip_], axis=0)

    def vest_grooves(p, n):  # a centimetre and more deep, but never down to the shorts it hangs over
        return np.minimum(0.013 * vest_seams(p, n), vest_thickness(p, n) - 0.007 - 0.008 * smoothstep(waist_y + 0.05, waist_y + 0.02, p[:, 1]))

    def vest_colour(p, n, q):
        ws, zw = smoothstep(0.66, 0.74, np.abs(n[:, 0])), smoothstep(0.012, 0.006, np.abs(p[:, 0])) * (n[:, 2] > 0.3)
        # Broad contrasting shoulder yoke, side panels and a reinforced lower belt.
        height = (q[:,1]-hem_v)/(neck_y-hem_v)
        yoke = smoothstep(0.68, 0.72, height - 0.45*np.abs(q[:,0]))
        belt = smoothstep(0.125, 0.098, height)
        ws = np.maximum.reduce([ws, yoke, belt])
        c = paint(np.tile(VEST, (len(p), 1)), VEST_SIDE, ws)
        c = paint(c, VEST_SEAM, 0.75 * vest_seams(p, n) * smoothstep(0.75, 0.6, np.abs(n[:, 0])))
        c = paint(c, VEST_TRIM, zw)  # zip tape
        return encode(c, VEST, VEST_SIDE, ws + (1 - ws) * zw)   # the side panels and the tape are the dark second colour

    shell(shorts, shorts_thickness, shorts_colour, "shorts", 6, subdiv=1, hung=shorts_hung, settle=10)
    # a drawcord: two flat ends hanging from the waistband, long enough to show below a top
    sp, _, _, sw = parts["shorts"][:4]
    for sg in (1, -1):
        line = []
        for i, t in enumerate(np.linspace(0, 1, 7)):
            x, h = sg * (0.006 + 0.016 * t + 0.003 * np.sin(5 * t)), waist_y - 0.01 - (0.155 if sg > 0 else 0.135) * t
            near_front = sp[:, 2] + 0 * h
            k = np.argmin((sp[:, 0] - x) ** 2 + (sp[:, 1] - h) ** 2 + 100 * (near_front < 0))
            line.append((np.array([x, h, sp[k, 2] + 0.0035]), sw[k]))
        ring = np.array([[1, 0, 0], [0, 0, 0.8], [-1, 0, 0], [0, 0, -0.8]]) * 0.0032
        cp = np.concatenate([c + ring * (1.35 if i == len(line) - 1 else 1) for i, (c, _) in enumerate(line)])
        ct = [[4 * i + a, 4 * i + 4 + b, 4 * i + b] if f else [4 * i + a, 4 * i + 4 + a, 4 * i + 4 + b]
              for i in range(len(line) - 1) for a, b in ((0, 3), (3, 2), (2, 1), (1, 0)) for f in (0, 1)]
        e = 4 * (len(line) - 1)
        ct = np.array(ct + [[e, e + 2, e + 1], [e, e + 3, e + 2]])
        # one plain spot of the atlas: a cord has no creases painted on it
        add_part("shorts", cp, vertex_normals(cp, ct), shade4(len(cp), 1.0, 1.0), np.repeat([w for _, w in line], 4, 0), ct, np.tile([0.5, 0.004], (len(ct), 3, 1)))
    shell(vest, vest_thickness, vest_colour, "vest", 4, subdiv=1, stiff=60, detail=vest_grooves, bead=0.004,
          rim_colour=np.append(VEST_TRIM / VEST_SIDE, 1.0))
    lie_on = lambda pts, on, clear: stand_off(pts, parts[on][0][:n_main[on]], parts[on][1][:n_main[on]], clear)
    n_main = {"vest": len(parts["vest"][0])}

    def spot(shape, u0, v0, u1, v1):
        """Places in an empty corner of the atlas for a grid of that many rows and columns."""
        g = np.stack(np.meshgrid(np.linspace(u0, u1, shape[1]), np.linspace(v0, v1, shape[0])), -1)
        return g.reshape(-1, 2)

    def sheet(mat, grid, on, colour, uv, wrap=False, soften=0):
        """A grid of points (rows, columns, 3) as part of a garment, moving as the cloth nearest to it does."""
        nr, nc = grid.shape[:2]
        pts = grid.reshape(-1, 3)
        d2 = ((pts[:, None] - parts[on][0][:n_main[on]][None]) ** 2).sum(2)
        near = np.argsort(d2, axis=1)[:, :4]
        share = 1 / (np.take_along_axis(d2, near, 1) + 1e-6)
        w = (parts[on][3][near] * (share / share.sum(1, keepdims=True))[..., None]).sum(1).reshape(nr, nc, -1)
        for _ in range(soften):
            w = (w + np.concatenate([w[:1], w[:-1]]) + np.concatenate([w[1:], w[-1:]]) + np.concatenate([w[:, :1], w[:, :-1]], 1)
                 + np.concatenate([w[:, 1:], w[:, -1:]], 1)) / 5
        t = np.array([f for j in range(nr - 1) for i in range(nc - 1) for a in [j * nc + i]
                      for f in ([a, a + 1, a + nc], [a + 1, a + nc + 1, a + nc])])
        nrm = vertex_normals(pts, t)
        if wrap:  # the last column is the first again: shade across the join
            g = nrm.reshape(nr, nc, 3)
            g[:, 0] = g[:, -1] = (g[:, 0] + g[:, -1]) / np.maximum(np.linalg.norm(g[:, 0] + g[:, -1], axis=1, keepdims=True), 1e-9)
        add_part(mat, pts, nrm, colour, w.reshape(-1, w.shape[-1]), t, uv[t])

    # two webbing belts round the vest, pulled taut over the foam, each with a buckle at the front
    vp = parts["vest"][0]
    for high in (rows[1] - (rows[0] - rows[1]) / 2, rows[2] - (rows[0] - rows[1]) / 2):
        turn = np.linspace(-np.pi, np.pi, 29)
        near = vp[np.abs(vp[:, 1] - high) < 0.02]
        mid = np.array([0, near[:, 2].mean()])
        rho = hull_reach(near[:, [0, 2]] - mid, turn)
        ring = lambda h, out, a, rr: np.stack([mid[0] + np.sin(a) * (rr + out), np.full(len(a), high + h), mid[1] + np.cos(a) * (rr + out)], 1)
        belt = np.stack([ring(h, out, turn, rho) for h, out in ((0.0135, -0.004), (0.0125, 0.0025), (-0.0125, 0.0025), (-0.0135, -0.004))])
        sheet("vest", belt[::-1], "vest", shade4(belt.shape[0] * belt.shape[1], 0.55, 1.0), spot(belt.shape[:2], 0.005, 0.585, 0.11, 0.60), wrap=True)
        a = np.linspace(-0.026, 0.026, 6) / rho[14]
        rr = np.full(6, rho[14])
        clip = np.stack([ring(h, out, a, rr) for h, out in ((0.019, -0.002), (0.017, 0.0095), (0.006, 0.0115), (-0.006, 0.0115), (-0.017, 0.0095), (-0.019, -0.002))])
        clip[:, 0] -= [0, 0, 0.006]
        clip[:, -1] -= [0, 0, 0.006]
        sheet("vest", clip[::-1], "vest", shade4(36, np.where(np.isin(np.arange(36) // 6, (2, 3)), 0.6, 0.3)[:, None], 1.0), spot((6, 6), 0.005, 0.605, 0.05, 0.65))
    # Preserve the original plate contact height: part of the pose solver's contract.
    sole = {"A": 0.035545936830229954, "B": 0.035214321222797704}[which]
    fl = in_body & (wsum("foot_l", "ball_l") > 0.5)
    fwd = P[fl, 2] - head["foot_l"][2]
    for side in ("l", "r"):
        wake_boot(add_part, head, bix, side, sole, (fwd.max() + fwd.min())/2)

    # ---- helmet: the scalp pushed out and smoothed into a shell, dark liner above the brow, lower at the back ----
    reye = P[sorted(gverts["joint-r-eye"])].mean(0)
    eye_c = (leye + reye) / 2
    headw = W[:, bix["head"]]
    rim_y = lambda z: eye_c[1] + 0.045 - 0.075 * smoothstep(eye_c[2], eye_c[2] - 0.16, z)  # lower toward the back
    scalp = in_body & (headw > 0.9) & (y > rim_y(P[:, 2]))
    shell(scalp, lambda p, n: np.full(len(p), 0.024), lambda p, n, q: shade4(len(p)), "helmet", 40,
          rim_colour=np.array([0.013, 0.013, 0.015, 0.0]))

    # Inset-look vent trim. Project each oval onto the actual shell, including on the smaller head.
    # They belong to the helmet mesh, sharing its draw call, head weights and swatch.
    hp, _, _, _, ht, _ = parts["helmet"]
    origin = np.array([0, eye_c[1]+0.026, eye_c[2]-0.079])
    ha, hb, hc = hp[ht].transpose(1, 0, 2) - origin
    edge1, edge2 = hb-ha, hc-ha
    plane = np.cross(edge1, edge2)
    dot = lambda a,b: np.sum(a*b, axis=-1)

    def project(d):
        dist = dot(plane, ha) / (plane @ d + 1e-15)
        delta = dist[:,None]*d - ha
        u = dot(plane, np.cross(delta, edge2))
        v = dot(plane, np.cross(edge1, delta))
        hit = (u >= 0) & (v >= 0) & (u+v <= dot(plane,plane)) & (dist > 0)
        return origin + d*dist[hit].max()

    def vent(ray, along, width, height):
        axis = np.array(ray)/np.linalg.norm(ray)
        across = np.cross(axis,along)
        across /= np.linalg.norm(across)
        tangent = np.cross(across,axis)
        ring = 12
        pts, faces, shade = [project(axis)+0.0014*axis], [], [0.006]
        for i, (radius, lift, tone) in enumerate([(0.78,0.0019,0.006),(1,0.0008,0.13)]):
            for j in range(ring):
                a = j*np.pi*2/ring
                d = axis + radius*(width*np.cos(a)*tangent + height*np.sin(a)*across)
                pts.append(project(d)+lift*axis)
                shade.append(tone)
                k, m = 1+i*ring+j, 1+i*ring+(j+1)%ring
                if i:
                    faces.extend([[k-ring,k,m],[k-ring,m,m-ring]])
                else:
                    faces.append([0,k,m])
        pts, faces = np.array(pts), np.array(faces)
        w = np.zeros((len(pts), len(order)))
        w[:,bix['head']] = 1
        add_part('helmet', pts, vertex_normals(pts,faces), shade4(len(pts),np.array(shade)[:,None]), w, faces)

    for sign in (1,-1):
        for z in (-0.48,0.16):
            vent([sign,0.36,z], [0,0,1], 0.155,0.067)
        for z in (-0.42,0.46):
            vent([sign*0.38,1,z], [0,0,1], 0.19,0.072)
        vent([sign*0.32,0.23,-1], [1,0,0], 0.145,0.065)

    # ---- chin strap: black webbing in a Y round each ear (one strap in front of it, one behind) meeting at a slider
    #      under the lobe, then down along the jaw to a side-release buckle under the chin. The straps start up under
    #      the shell, so they come out of the helmet's rim. Every point is laid on the skin and takes the skin's own
    #      weights there, so the strap moves with the jaw and neck instead of cutting through them ----
    near = in_body & (wsum("head", "neck_01") > 0.5) & (y > neck_y - 0.06)
    band = near & (headw > 0.5) & (y > eye_c[1] - 0.07) & (y < eye_c[1] + 0.02) & (P[:, 0] > 0)
    ear = P[band & (P[:, 0] > P[band, 0].max() - 0.012)].mean(0)  # the left ear: the widest point of the head there
    on_ear = (np.abs(P[:, 0]) > ear[0] - 0.022) & (np.abs(P[:, 1] - ear[1] + 0.003) < 0.038) & (np.abs(P[:, 2] - ear[2] + 0.008) < 0.04)
    hidx = np.nonzero(near & ~on_ear & (headw > 0.35))[0]  # the straps go round the ears, so they never settle onto one
    hp, hn = P[hidx], N[hidx]
    mid = hp[(np.abs(hp[:, 0]) < 0.006) & (hp[:, 2] > eye_c[2] - 0.04) & (headw[hidx] > 0.5)]
    chin = mid[mid[:, 1].argmin()]  # the underside of the chin
    STRAP_W, STRAP_T, STRAP_GAP = 0.017, 0.0022, 0.0025

    def spline(ctrl, n):
        """Catmull-Rom through the control points, n samples per span."""
        c = np.array(ctrl, float)
        c = np.vstack([2 * c[0] - c[1], c, 2 * c[-1] - c[-2]])
        out = []
        for i in range(1, len(c) - 2):
            p0, p1, p2, p3 = c[i - 1:i + 3]
            for t in np.linspace(0, 1, n, endpoint=False):
                out.append(0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
        return np.array(out + [c[-2]])

    def lay(pts):
        """Settle a strap's centre line onto the skin: any point under the local surface (fitted to its nearest skin
        vertices) comes up onto it, points above it stay where they are (a taut strap bridges the hollows), with a
        little smoothing between passes. Returns positions, surface normals and skin weights."""
        for it in range(10):
            out, nrm, wts = [], [], []
            for c in pts:
                d2 = ((hp - c) ** 2).sum(1)
                k = np.argsort(d2)[:14]
                wk = 1 / (np.sqrt(d2[k]) + 0.003)
                m = (hp[k] * wk[:, None]).sum(0) / wk.sum()
                nn = (hn[k] * wk[:, None]).sum(0)
                nn /= np.linalg.norm(nn)
                out.append(c + nn * max(0, STRAP_GAP - (c - m) @ nn))
                nrm.append(nn)
                wts.append((W[hidx[k]] * wk[:, None]).sum(0) / wk.sum())
            pts = np.array(out)
            if it < 9:
                pts[1:-1] = 0.5 * pts[1:-1] + 0.25 * (pts[:-2] + pts[2:])
        return pts, np.array(nrm), np.array(wts)

    def ribbon(pts, nrm, wts):
        """A flat strap along pts: STRAP_W wide across the skin, STRAP_T thick, each face shaded flat across."""
        tan = np.gradient(pts, axis=0)
        tan /= np.linalg.norm(tan, axis=1, keepdims=True)
        side = np.cross(nrm, tan)
        side /= np.linalg.norm(side, axis=1, keepdims=True)
        corner = lambda s, o: pts + side * (s * STRAP_W / 2) + nrm * (o * STRAP_T)
        pos, nr, tr, n = [], [], [], len(pts)
        for (a, b, fn) in (((-1, 1), (1, 1), nrm), ((1, 0), (-1, 0), -nrm), ((1, 1), (1, 0), side), ((-1, 0), (-1, 1), -side)):
            k = len(pos) * n
            pos.append(np.vstack([corner(*a), corner(*b)]))
            nr.append(np.vstack([fn, fn]))
            for i in range(n - 1):
                t1, t2 = [k + i, k + n + i, k + n + i + 1], [k + i, k + n + i + 1, k + i + 1]
                p = pos[-1]
                face = np.cross(p[n + i] - p[i], p[n + i + 1] - p[i])
                tr += [t1, t2] if face @ fn[i] > 0 else [t1[::-1], t2[::-1]]
        pos = np.vstack(pos)
        add_part("strap", pos, np.vstack(nr), np.tile(STRAP, (len(pos), 1)), np.vstack([wts] * 8), np.array(tr))

    def fitting(centre, along, out, half, wts):
        p, n_, t = box(centre, along, out, half)
        add_part("strap", p, n_, np.tile(BUCKLE, (len(p), 1)), np.tile(wts, (len(p), 1)), t)

    for s in (1, -1):
        m = np.array([s, 1, 1])
        J = np.array([ear[0] - 0.004, ear[1] - 0.05, ear[2] + 0.004]) * m  # the slider, just under the lobe
        zf, zr = ear[2] + 0.048, ear[2] - 0.045
        front = lay(spline([np.array([ear[0], rim_y(zf) + 0.016, zf]) * m, np.array([ear[0], ear[1] + 0.005, zf - 0.006]) * m, J], 8))
        rear = lay(spline([np.array([ear[0], rim_y(zr) + 0.016, zr]) * m, np.array([ear[0], ear[1] - 0.01, zr + 0.01]) * m, J], 8))
        jaw = lay(spline([J, np.array([0.035 * s, chin[1] + 0.004, chin[2] - 0.035]), np.array([0, chin[1], chin[2] - 0.03])], 10))
        for strap in (front, rear, jaw):
            ribbon(*strap)
        tj = jaw[0][2] - jaw[0][0]
        tj /= np.linalg.norm(tj)
        fitting(jaw[0][0] + jaw[1][0] * 0.003, tj, jaw[1][0], np.array([0.009, 0.0035, 0.011]), jaw[2][0])
        if s > 0:  # the buckle sits under the chin where the two jaw straps meet
            tb = jaw[0][-1] - jaw[0][-3]
            tb /= np.linalg.norm(tb)
            fitting(jaw[0][-1] + jaw[1][-1] * 0.004 - tb * 0.006, tb, jaw[1][-1], np.array([0.019, 0.005, 0.012]), jaw[2][-1])

    # Face samples for the cap brim.
    face = P[body_v][headw[body_v] > 0.5]

    def furthest(along, at, axis, lo, hi, sign=1):
        """Furthest skin point along an axis (z: out from the face, x: out from the side of the head), sampled in a
        thin slice through `at` on the other horizontal axis and between heights lo..hi. None if the slice is empty."""
        other = 0 if axis == 2 else 2
        sel = face[(np.abs(face[:, other] - at) < 0.006) & (face[:, 1] > lo) & (face[:, 1] < hi)]
        return None if len(sel) == 0 else (sign * sel[:, axis]).max() * sign

    temple_uv = {}
    for style in EYEWEAR:
        temple_uv["frame"+style] = lobster_eyewear(add_part, eye_c, ear, bix["head"], len(order), style)

    # ================= v0.16: the rest of the wardrobe =================
    # Each of these grows out of the same body surface as the vest does, so it bends with the skin it covers. A top is
    # always a superset of the vest's patch of skin that is deleted, so whichever top is on, nothing shows through.
    thighs = wsum("thigh_l", "thigh_r")
    sgn_l = np.sign(head["upperarm_l"][0]) or 1.0

    def arm_along(p):
        """How far down the arm each point is: 0 at the shoulder joint, 1 at the elbow, 2 at the wrist."""
        def on(side):
            a, e, w = head["upperarm_" + side], head["lowerarm_" + side], head["hand_" + side]
            d1, d2 = e - a, w - e
            t1, t2 = (p - a) @ d1 / (d1 @ d1), (p - e) @ d2 / (d2 @ d2)
            return np.where(t1 < 1, np.maximum(t1, 0), 1 + np.clip(t2, 0, 1.5))
        return np.where(p[:, 0] * sgn_l > 0, on("l"), on("r"))

    t_arm = arm_along(P)
    armv = in_body & (arm >= 0.45)

    def neck_open(w, back, drop, front, rear=0.075):
        line = nck[1] - back - drop * smoothstep(-0.02, 0.07, dz)
        return ((P[:, 0] / w) ** 2 + (dz / np.where(dz > 0, front, rear)) ** 2 < 1) & (y > line)

    def top_region(hem, neck, cut, neck_w=0.6):
        m = in_body & (y > hem) & (wsum("neck_01", "head") < neck_w) & ~(armv & (t_arm >= cut))
        if neck is not None:
            m &= ~neck
        return largest_component(m, body_q)

    vest_hole = vest & (ring_depth(vest, nb) >= 3)
    hem_rim = np.array([0.8, 0.8, 0.8, 0.0])
    chest_y2 = head["spine_03"][1] + 0.11

    def cloth(p,n,q):
        shade = 0.9+0.08*np.sin(65*p[:,1]+24*p[:,0]+31*p[:,2])
        return shade4(len(p), shade[:,None])

    tee = top_region(waist_y - 0.112, neck_open(*fit["tee_neck"]), 0.59)
    shell(tee, lambda p, n: np.full(len(p), 0.008), cloth, "tee", 6, rim_colour=hem_rim, hung=trunk_hung(0.010, waist_y - 0.112), weigh=off_the_thighs)

    def wet_colour(p, n, q):
        side = smoothstep(0.6, 0.72, np.abs(n[:, 0])) * (p[:, 1] < chest_y2)
        under = smoothstep(-0.45, -0.7, n[:, 1]) * (np.abs(p[:, 0]) > 0.15)
        zip_ = np.exp(-(p[:, 0] / 0.006) ** 2) * (n[:, 2] > 0.3)
        seam = np.exp(-((p[:, 1] - (chest_y2 - 0.03)) / 0.005) ** 2) * (n[:, 2] > -0.2)
        out = shade4(len(p), (1 - 0.5 * zip_ - 0.3 * seam)[:, None])
        out[:, 3] = np.maximum(side, under)
        return out

    wetsuit = top_region(waist_y - 0.09, None, 1.93, neck_w=0.8)
    def tuck(p, n, pos):  # flat to the skin where the shorts go over it
        k = smoothstep(waist_y + 0.07, waist_y + 0.04, p[:, 1])[:, None]
        return pos * (1 - k) + (p + n * 0.003) * k

    shell(wetsuit, lambda p, n: np.full(len(p), 0.0055), wet_colour, "wetsuit", 6, stiff=12, rim_colour=hem_rim, hung=tuck)   # thin all the way, so it tucks into the shorts

    hoodie_hem = waist_y - 0.085
    hoodie = top_region(hoodie_hem, neck_open(*fit["hoodie_neck"]), 1.93)
    cuff = lambda p: smoothstep(1.70, 1.76, arm_along(p)) * (np.abs(p[:, 0]) > 0.2)   # the ribbed end of each sleeve
    ribbing = lambda p: np.maximum(cuff(p), smoothstep(hoodie_hem + 0.055, hoodie_hem + 0.045, p[:, 1]) * (np.abs(p[:, 0]) < 0.25))

    def hoodie_colour(p, n, q):
        return shade4(len(p), (1 - 0.14 * ribbing(p))[:, None])

    def fleece(p, n):
        sleeve, under = smoothstep(0.14, 0.20, np.abs(p[:, 0])), smoothstep(-0.2, -0.7, n[:, 1]) * smoothstep(0.13, 0.17, np.abs(p[:, 0]))
        return 0.012 - 0.005 * sleeve - 0.005 * under   # slim sleeves: in a crouch a fuller one goes through the stomach

    loose = trunk_hung(0.018, hoodie_hem, 0.008, close=0.8)

    def hoodie_hung(p, n, pos):
        """Fuller than the tee, and drawn back in by the ribbing at the hem, so it blouses over."""
        q = loose(p, n, pos)
        o, d, r0, rho = trunk(q)
        k = smoothstep(hoodie_hem + 0.075, hoodie_hem + 0.035, q[:, 1]) * (np.abs(p[:, 0]) < 0.25)
        return move_out(q, o, d, r0, r0 + (np.maximum(rho + 0.013, 0) - r0) * k)

    shell(hoodie, fleece, hoodie_colour, "hoodie", 6, rim_colour=hem_rim, hung=hoodie_hung, weigh=off_the_thighs)
    n_main["hoodie"] = len(parts["hoodie"][0])

    # the front pocket: a flat pouch across the stomach, its two top corners cut away for the hands
    v, u = np.meshgrid(np.linspace(0, 1, 7), np.linspace(-1, 1, 11), indexing="ij")
    half = 0.118 - 0.045 * smoothstep(0.4, 1.0, v)
    pocket = np.stack([u * half, hoodie_hem + 0.06 + 0.135 * v, 0 * u], -1)
    hp, hn = parts["hoodie"][0], parts["hoodie"][1]
    front = hn[:, 2] > 0.2
    for q in pocket.reshape(-1, 3):
        d2 = ((hp[front][:, :2] - q[:2]) ** 2).sum(1)
        k = np.argsort(d2)[:6]
        q[2] = (hp[front][k, 2] / (d2[k] + 1e-6)).sum() / (1 / (d2[k] + 1e-6)).sum()
    edge = (np.abs(u) > 0.99) | (v < 0.01) | (v > 0.99)
    pocket[..., 2] += np.where(edge, -0.003, 0.0085)
    sheet("hoodie", pocket, "hoodie", shade4(77, np.where(edge, 0.5, 0.96).reshape(-1, 1)), spot((7, 11), 0.005, 0.70, 0.11, 0.80))

    # the hood, down: an open pouch behind the neck. From the neckline it dips to the bottom of the pouch, comes up to a
    # rolled edge, goes over it and hangs down the back to a rounded point; round to the front it shrinks to a collar
    turn = np.linspace(-1.6, 1.6, 25)   # from behind the neck (0) round to each side of the throat
    full = smoothstep(1.6, 0.8, np.abs(turn))
    nw, nf = fit["hoodie_neck"][0], 0.075
    path = [(-0.004, -0.004, 0.0, 0.0), (0.006, 0.008, 0.016, -0.010), (0.010, 0.014, 0.034, -0.014), (0.012, 0.024, 0.046, 0.012), (0.013, 0.032, 0.054, 0.034),
            (0.017, 0.036, 0.062, 0.043), (0.023, 0.032, 0.070, 0.036), (0.027, 0.020, 0.074, 0.012), (0.029, 0.006, 0.070, -0.026),
            (0.029, -0.004, 0.062, -0.066), (0.027, -0.010, 0.050, -0.104), (0.022, -0.014, 0.034, -0.130), (0.012, -0.018, 0.018, -0.142)]   # out and up: at the throat, behind the neck
    rows_h = []
    for o0, h0, o1, h1 in path:
        out, up = o0 + (o1 - o0) * full, h0 + (h1 - h0) * full
        narrow = np.where(up < -0.02, 1 + 4.5 * (up + 0.02), 1.0)   # the pouch tapers as it hangs
        x = np.sin(turn) * (nw + out) * narrow
        z = nck[2] - 0.006 - np.cos(turn) * (nf + out)
        rows_h.append(np.stack([x, neck_y - 0.012 - 0.035 * smoothstep(1.3, 1.6, np.abs(turn)) + up, z], 1))
    hood = np.stack(rows_h)
    hood = stand_off(hood.reshape(-1, 3), P[in_body & (y > neck_y - 0.25)], N[in_body & (y > neck_y - 0.25)], 0.010).reshape(hood.shape)
    outside = hood[7:]
    hood[7:] = lie_on(outside.reshape(-1, 3), "hoodie", 0.010).reshape(outside.shape)
    hood[-1] = lie_on(hood[-1] + [0, 0, 0.03], "hoodie", 0.001)   # the bottom edge is sewn down
    for _ in range(2):
        hood[1:-1, 1:-1] = 0.5 * hood[1:-1, 1:-1] + 0.125 * (hood[:-2, 1:-1] + hood[2:, 1:-1] + hood[1:-1, :-2] + hood[1:-1, 2:])
    dark = np.interp(np.arange(len(path)), [0, 2, 5, 12], [0.6, 0.5, 1.0, 0.94])
    sheet("hoodie", hood[::-1, ::-1], "hoodie", shade4(hood.shape[0] * hood.shape[1], np.repeat(dark[::-1], hood.shape[1])[:, None]),
          spot(hood.shape[:2], 0.772, 0.008, 0.932, 0.166), soften=6)
    hood_drop = max(0.0, neck_y - 0.112 + 0.17 / 5.28 / 2 + 0.012 - hood[..., 1].min())   # the print on the back goes below it
    miss = {k: int((vest_hole & ~m).sum()) for k, m in (("tee", tee), ("wetsuit", wetsuit), ("hoodie", hoodie))}
    assert not any(miss.values()), f"a top leaves the vest's skin hole uncovered: {miss}"

    # ---- headwear. All of it is the scalp grown out into a shell, like the helmet, with the head bone's weights ----
    scalp_h = in_body & (headw > 0.9)
    hw0 = np.zeros((1, len(order)), np.float32)
    hw0[0, bix["head"]] = 1

    def on_head(mat, pos, tris, shade=1.0, t=0.0):
        pos, tris = np.asarray(pos, float), np.asarray(tris, int)
        add_part(mat, pos, vertex_normals(pos, tris), shade4(len(pos), shade, t), np.repeat(hw0, len(pos), 0), tris)

    # a cap: a close dome with the rim just above the brow and the ears, and a curved peak
    cap_rim = lambda z: eye_c[1] + 0.042 - 0.07 * smoothstep(eye_c[2] - 0.02, eye_c[2] - 0.16, z)
    cinfo = {}
    shell(largest_component(scalp_h & (y > cap_rim(P[:, 2])), body_q), lambda p, n: np.full(len(p), 0.011),
          lambda p, n, q: shade4(len(p)), "cap", 30, stiff=10, rim_colour=np.array([0.75, 0.75, 0.75, 0.0]), info=cinfo)
    fr = cinfo["rim"][np.abs(cinfo["rim"][:, 0]) < 0.012]
    f0 = fr[np.argmax(fr[:, 2])]
    us, vs = np.linspace(-1, 1, 15), np.linspace(0, 1, 6)
    bp, bt = [], []
    for v in vs:
        for u in us:
            x = u * 0.072
            zb = furthest(2, x, 2, f0[1] - 0.012, f0[1] + 0.01)
            zb = (f0[2] - 0.05 * u * u) if zb is None else zb
            bp.append([x * (1 + 0.1 * v), f0[1] + 0.004 - 0.02 * v * v - 0.008 * u * u * v, zb + 0.004 + 0.09 * v * (1 - 0.3 * u * u)])
    for j in range(len(vs) - 1):
        for i in range(len(us) - 1):
            a = j * len(us) + i
            bt += [[a, a + 1, a + len(us)], [a + 1, a + len(us) + 1, a + len(us)]]
    # the peak's underside is a sheet 3 mm below, so it has an edge
    n0 = len(bp)
    bp += [[q[0], q[1] - 0.003, q[2]] for q in bp]
    bt += [[a + n0, c + n0, b + n0] for a, b, c in bt[:]]
    on_head("cap", bp, bt, 0.85)

    # a bucket hat: a crown a little lower than the cap's, level all round, and a brim that droops
    hat_rim = lambda z: eye_c[1] + 0.034 - 0.045 * smoothstep(eye_c[2] - 0.02, eye_c[2] - 0.16, z)
    hinfo = {}
    shell(largest_component(scalp_h & (y > hat_rim(P[:, 2])), body_q), lambda p, n: np.full(len(p), 0.014),
          lambda p, n, q: shade4(len(p)), "hat", 30, stiff=10, rim_colour=np.array([0.8, 0.8, 0.8, 0.0]), info=hinfo)
    r = hinfo["rim"]
    ctr = np.array([r[:, 0].mean(), 0, r[:, 2].mean()])
    ang = np.arctan2(r[:, 0] - ctr[0], r[:, 2] - ctr[2])
    r = r[np.argsort(ang)]
    out_d = r - ctr
    out_d[:, 1] = 0
    out_d /= np.linalg.norm(out_d, axis=1, keepdims=True)
    droop = 0.006 + 0.012 * np.maximum(np.abs(out_d[:, 2]), 0.3 * np.abs(out_d[:, 0]))
    rin_t, rin_b = r + [0, 0.002, 0], r + [0, -0.004, 0]
    rout_t = r + out_d * 0.048 + np.stack([0 * droop, -droop, 0 * droop], 1)
    rout_b = rout_t + [0, -0.004, 0]
    m = len(r)
    bp = np.vstack([rin_t, rout_t, rout_b, rin_b])
    bt = []
    for k, sh in enumerate((1.0, 0.9, 0.7)):   # the top of the brim, its edge, its underside
        for i in range(m):
            a, b = k * m + i, k * m + (i + 1) % m
            bt += [[a, a + m, b], [b, a + m, b + m]] if k != 1 else [[a, b, a + m], [b, b + m, a + m]]
    on_head("hat", bp, bt, 1.0)

    # hair. The strands are a shade that runs in streaks
    rng = np.random.default_rng(16)

    def hair_shade(p, n, q):
        k = 0.74 + 0.26 * (0.5 + 0.5 * np.sin(p[:, 0] * 210 + p[:, 2] * 90)) + 0.08 * (rng.random(len(p)) - 0.5)
        return shade4(len(p), np.clip(k, 0, 1)[:, None])

    near_ear = (np.abs(P[:, 0]) > ear[0] - 0.03) & (np.abs(y - ear[1]) < 0.055) & (np.abs(P[:, 2] - ear[2]) < 0.055)
    # short hair: a hairline across the forehead that runs back and down at the temples, over the top of the ears, and
    # low at the nape
    scalp_hair = in_body & (headw > 0.5) & (y > eye_c[1] - 0.12)
    hair_rim = (lambda x, z: eye_c[1] + 0.052 - 0.07 * smoothstep(0.035, 0.07, np.abs(x)) - 0.11 * smoothstep(eye_c[2] - 0.02, eye_c[2] - 0.15, z))
    hair_edge = np.array([0.9, 0.9, 0.9, 0.0])
    shell(largest_component(scalp_hair & (y > hair_rim(P[:, 0], P[:, 2])) & ~near_ear, body_q), lambda p, n: 0.008 + 0.016*smoothstep(eye_c[1]+0.025, eye_c[1]+0.105, p[:,1]) + 0.004*np.sin(130*p[:,0]+85*p[:,2]),
          hair_shade, "hair", 20, stiff=5, rim_colour=hair_edge)
    # Part the long hair slightly higher, tucking it behind the ears.
    long_rim = (lambda x, z: eye_c[1] + 0.06 - 0.06 * smoothstep(0.04, 0.075, np.abs(x)) - 0.17 * smoothstep(eye_c[2] - 0.02, eye_c[2] - 0.16, z))
    shell(largest_component(scalp_hair & (y > long_rim(P[:, 0], P[:, 2])) & ~near_ear, body_q), lambda p, n: np.full(len(p), 0.017), hair_shade, "hairlong", 20,
          stiff=5, rim_colour=hair_edge)
    # Overlapping tapered locks blend from the head to the back of the neck and upper spine.
    # Keep the lower lengths separate so they can tuck into the hood.
    count = 7
    angles = np.arange(count)*2*np.pi/count
    for i in range(-5,6):
        phase = 1.8*i
        for name, start, stop in [('hairlong',0,0.44), ('hairtail',0.35,1)]:
            pts, wt, shade, faces = [], [], [], []
            for j,t in enumerate(np.linspace(start, stop, 7)):
                wave = np.sin(9*t + phase)
                length = 0.32 + 0.027*np.cos(phase) - 0.012*abs(i)
                height = eye_c[1]+0.005 - t*length
                back = np.interp(height-neck_y, [-0.22,-0.085,0.01,0.085,0.15],
                                 [-0.147,-0.128,-0.095,-0.071,-0.035])
                centre = [i*(0.014 + 0.002*t) + 0.005*wave, height,
                          back + 0.00155*i*i + 0.003*np.cos(phase + 6*t)]
                width = 0.017*(1-0.93*smoothstep(0.6,1,t))
                pts.extend(centre + np.stack([width*np.sin(angles), np.zeros(count), 0.87*width*np.cos(angles)],1))
                w = np.zeros((count,len(order)))
                w[:,bix['head']] = smoothstep(0.59,0.15,t)
                w[:,bix['spine_03']] = smoothstep(0.41,0.8,t)
                w[:,bix['neck_01']] = 1-w.sum(1)
                wt.append(w)
                shade.extend(0.66+0.17*np.cos(phase+angles*3)+0.12*wave)
                if j:
                    for k in range(count):
                        a,b = (j-1)*count+k, (j-1)*count+(k+1)%count
                        faces.extend([[a,a+count,b],[b,a+count,b+count]])
            pts, faces = np.array(pts), np.array(faces)
            add_part(name,pts,vertex_normals(pts,faces),shade4(len(pts),np.array(shade)[:,None]),np.vstack(wt),faces)
    add_part("eyes", *eyes)

    # numbers the game's pose code uses to put the soles on the board
    extras = {"eyeCentre": eye_c.tolist(), "ankleHeight": float(head["foot_l"][1]), "toeReach": float(fwd.max()), "heelReach": float(-fwd.min()),
              "hoodPrintDrop": round(hood_drop, 4),
              "soleDepth": float(-parts["boots"][0][:, 1].min()),  # how far the boots' soles stand below the feet
              "neckY": float(neck_y), "height": float(P[body_v, 1].max()), "body": which, "source": "MakeHuman base mesh (CC0) via MPFB2, built by tools/build_rider.py"}
    return order, rig, head, parts, extras, temple_uv


# ------------------------------------------------------------------ glTF writer
def hem_weights(mat, pos, head):
    """How the cloth swings (js/08-rider.js, HEM), for the garments that hang: how far each vertex goes with its hem, 0 on
    the body to 1 at the edge, and whose hem it is: 0 the trunk's, 0.5 the left leg's, 1 the right leg's. None: it does not."""
    x, y = pos[:, 0], pos[:, 1]
    low = y.min()
    if mat == "shorts":
        weight = smoothstep(head["thigh_l"][1] - 0.10, low + 0.02, y)
        return np.column_stack([weight, np.where(x > 0, 0.5, 1.0)])
    if mat not in ("tee", "hoodie"):
        return None
    trunk = smoothstep(0.30, 0.22, np.abs(x)) * smoothstep(head["spine_02"][1] + 0.04, low + (0.02 if mat == "tee" else 0.085), y)
    if mat == "hoodie":  # its ribbed hem grips the hips: the fleece above it swings
        trunk = trunk * smoothstep(low + 0.035, low + 0.085, y)
    return np.column_stack([trunk, np.zeros(len(y))])


def write_glb(path, order, rig, head, parts, extras, temple_uv):
    buf = bytearray()
    views, accessors = [], []

    def add(arr, ctype, typ, target=None, norm=False, minmax=False, stride=None):
        while len(buf) % 4:
            buf.append(0)
        off = len(buf)
        raw = arr.tobytes()
        buf.extend(raw)
        v = {"buffer": 0, "byteOffset": off, "byteLength": len(raw)}
        if target:
            v["target"] = target
        if stride:
            v["byteStride"] = stride
        views.append(v)
        a = {"bufferView": len(views) - 1, "componentType": ctype, "count": len(arr), "type": typ}
        if norm:
            a["normalized"] = True
        if minmax:
            a["min"] = arr.min(0).tolist()
            a["max"] = arr.max(0).tolist()
        accessors.append(a)
        return len(accessors) - 1

    nodes = [{"name": "Rider", "children": [], "extras": extras}]
    jnode = {}
    for b in order:
        parent = rig[b]["parent"]
        t = head[b] - (head[parent] if parent else 0)
        jnode[b] = len(nodes)
        nodes.append({"name": b, "translation": [float(x) for x in t]})
        if parent:
            nodes[jnode[parent]].setdefault("children", []).append(jnode[b])
        else:
            nodes[0]["children"].append(jnode[b])
    ibm = np.zeros((len(order), 16), dtype=np.float32)
    for i, b in enumerate(order):
        m = np.eye(4, dtype=np.float32)
        m[:3, 3] = -head[b]
        ibm[i] = m.T.reshape(-1)  # column-major
    skin = {"joints": [jnode[b] for b in order], "skeleton": jnode[order[0]],
            "inverseBindMatrices": add(ibm, 5126, "MAT4")}

    materials, meshes = [], []
    for mat, (pos, nrm, col, w, tris, uv) in parts.items():
        rough, metal, double = MATERIALS[mat]
        materials.append({"name": mat, "doubleSided": double,
                          "pbrMetallicRoughness": {"baseColorFactor": [1, 1, 1, 1], "roughnessFactor": rough, "metallicFactor": metal}})
        # four strongest bones per vertex, as bytes summing to exactly 255
        top = np.argsort(-w, axis=1, kind="stable")[:, :4]
        tw = np.take_along_axis(w, top, 1)
        tw = tw / tw.sum(1, keepdims=True)
        q = np.floor(tw * 255).astype(np.int32)
        q[:, 0] += 255 - q.sum(1)
        prim = {"attributes": {
            "POSITION": add(pos.astype(np.float32), 5126, "VEC3", 34962, minmax=True),
            # a signed byte a direction, padded to four: a third of the space of floats, and half a degree is plenty
            "NORMAL": add(np.pad(np.round(nrm * 127), ((0, 0), (0, 1))).astype(np.int8), 5120, "VEC3", 34962, norm=True, stride=4),
            "COLOR_0": add((np.clip(np.round(col * 255), 0, 255) if col.shape[1] == 4 else
                            np.hstack([np.clip(np.round(col * 255), 0, 255), np.full((len(col), 1), 255)])).astype(np.uint8),
                           5121, "VEC4", 34962, norm=True),
            "JOINTS_0": add(top.astype(np.uint8), 5121, "VEC4", 34962),
            "WEIGHTS_0": add(q.astype(np.uint8), 5121, "VEC4", 34962, norm=True)},
            "indices": add(tris.astype(np.uint16).reshape(-1), 5123, "SCALAR", 34963),
            "material": len(materials) - 1}
        if mat in temple_uv:
            prim["attributes"]["TEXCOORD_0"] = add(temple_uv[mat], 5126, "VEC2", 34962)
        elif uv is not None:
            prim["attributes"]["TEXCOORD_0"] = add(np.round(uv * 65535).astype(np.uint16), 5123, "VEC2", 34962, norm=True)
        hem = hem_weights(mat, pos, head)
        if hem is not None:
            prim["attributes"]["TEXCOORD_1"] = add(np.pad(np.round(hem * 254), ((0, 0), (0, 2))).astype(np.uint8), 5121, "VEC2", 34962, norm=True, stride=4)
        meshes.append({"name": mat, "primitives": [prim]})
        nodes.append({"name": mat, "mesh": len(meshes) - 1, "skin": 0})
        nodes[0]["children"].append(len(nodes) - 1)
    gltf = {"asset": {"version": "2.0", "generator": "wake-session tools/build_rider.py",
                      "copyright": "Body: MakeHuman base mesh and MPFB2 rig, CC0. Outfit: Thursday Yacht Club."},
            "extensionsUsed": ["KHR_mesh_quantization"], "extensionsRequired": ["KHR_mesh_quantization"],
            "scene": 0, "scenes": [{"nodes": [0]}], "nodes": nodes, "meshes": meshes, "materials": materials,
            "skins": [skin], "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(buf)}]}
    js = json.dumps(gltf, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    while len(buf) % 4:
        buf.append(0)
    glb = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(buf))
    glb += struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(buf), 0x004E4942) + bytes(buf)
    path.write_bytes(glb)
    return glb


# puff.c's inflate, in a few lines of JavaScript: the asset is stored deflated, and window.<var> hands out the glTF
# binary as base64 text (the boat's crew reads it that way, js/07-boat.js), inflated the first time it is read.
INFLATE_JS = r"""var LB=[3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258],LE=[0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0],
DB=[1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577],DE=[0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13],
CO=[16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];
function inflate(src,n){var out=new Uint8Array(n),op=0,ip=0,bb=0,bc=0,fl,fd;
function bits(k){while(bc<k){bb|=src[ip++]<<bc;bc+=8;}var v=bb&((1<<k)-1);bb>>>=k;bc-=k;return v;}
function build(l,m){var c=new Uint16Array(16),s=new Uint16Array(m),o=new Uint16Array(16),i;for(i=0;i<m;i++)c[l[i]]++;c[0]=0;for(i=1;i<15;i++)o[i+1]=o[i]+c[i];for(i=0;i<m;i++)if(l[i])s[o[l[i]]++]=i;return{c:c,s:s};}
function dec(h){var code=0,first=0,idx=0;for(var len=1;len<16;len++){code|=bits(1);var c=h.c[len];if(code-c<first)return h.s[idx+(code-first)];idx+=c;first+=c;first<<=1;code<<=1;}throw new Error('inflate');}
for(var last=0;!last;){last=bits(1);var t=bits(2),lh,dh,i,l,s;
if(t===0){bb=0;bc=0;var len=src[ip]|src[ip+1]<<8;ip+=4;while(len--)out[op++]=src[ip++];continue;}
if(t===1){if(!fl){l=new Uint8Array(288);for(i=0;i<144;i++)l[i]=8;for(;i<256;i++)l[i]=9;for(;i<280;i++)l[i]=7;for(;i<288;i++)l[i]=8;fl=build(l,288);fd=build(new Uint8Array(30).fill(5),30);}lh=fl;dh=fd;}
else{var nl=bits(5)+257,nd=bits(5)+1,nc=bits(4)+4;l=new Uint8Array(320);for(i=0;i<nc;i++)l[CO[i]]=bits(3);var ch=build(l.subarray(0,19),19);l=new Uint8Array(320);
for(i=0;i<nl+nd;){s=dec(ch);if(s<16)l[i++]=s;else{var pv=0,rp;if(s===16){pv=l[i-1];rp=3+bits(2);}else if(s===17)rp=3+bits(3);else rp=11+bits(7);while(rp--)l[i++]=pv;}}
lh=build(l.subarray(0,nl),nl);dh=build(l.subarray(nl,nl+nd),nd);}
for(;;){s=dec(lh);if(s<256)out[op++]=s;else if(s===256)break;else{s-=257;var ln=LB[s]+bits(LE[s]),ds=dec(dh),d=DB[ds]+bits(DE[ds]);while(ln--){out[op]=out[op-d];op++;}}}}
return out;}
"""


def write_js(path, var, glb, note):
    z = zlib.compressobj(9, zlib.DEFLATED, -15)
    packed = z.compress(glb) + z.flush()
    path.write_text(
        "// Generated by tools/build_rider.py: " + note + " Body: MakeHuman base mesh and MPFB2 rig (CC0).\n"
        "// Stored deflated; window." + var + " is the glTF binary as base64 text, inflated the first time it is read.\n"
        "(function(){\nvar Z='" + base64.b64encode(packed).decode() + "';\n" + INFLATE_JS +
        "var raw=null;\nObject.defineProperty(window,'" + var + "',{configurable:true,get:function(){if(raw===null){\n"
        "var b=inflate(Uint8Array.from(atob(Z),function(c){return c.charCodeAt(0);})," + str(len(glb)) + "),s='';\n"
        "for(var i=0;i<b.length;i+=8192)s+=String.fromCharCode.apply(null,b.subarray(i,i+8192));raw=btoa(s);}return raw;}});\n})();\n")
    return len(packed)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--mpfb", required=True, help="path to a clone of github.com/makehumancommunity/mpfb2")
    ap.add_argument("--out", default=str(ROOT / "assets"))
    ap.add_argument("--body", default="A", choices=sorted(BODIES), help="A is the crew's rider (assets/rider.js), B the second build (assets/rider-b.js)")
    args = ap.parse_args()
    out = pathlib.Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    order, rig, head, parts, extras, temple_uv = build(args.mpfb, args.body)
    stem, var = ("rider", "WAKE_RIDER_GLB") if args.body == "A" else ("rider-" + args.body.lower(), "WAKE_RIDER_GLB_" + args.body)
    glb = write_glb(out / (stem + ".glb"), order, rig, head, parts, extras, temple_uv)
    packed = write_js(out / (stem + ".js"), var, glb, "the rider model (assets/" + stem + ".glb), deflated and as base64,")
    tri = sum(len(p[4]) for p in parts.values())
    print(f"body {args.body}: {len(order)} bones, {tri} triangles, {len(glb) / 1024:.0f} KB glb, {packed / 1024:.0f} KB deflated; height {extras['height']:.2f} m")
    for k, p in parts.items():
        print(f"  {k:<8} {len(p[0]):>6} verts {len(p[4]):>6} tris")

"""Paint the rider's skin and cloth images and write assets/rider-tex.js (what each one holds: js/08a-rider-tex.js).

    uv run --no-project --with numpy==2.3.5 --with pillow==12.0.0 python tools/rider_textures.py --mpfb ../mpfb2

Everything is worked out from the body itself, the same one tools/build_rider.py builds: each texel of the atlas knows the
point of the body it lies on, and every colour and height is a function of that point, so nothing shows at the atlas's cuts.
No photographs, no other images. Both bodies and the crew share these: they are one mesh, so a brow is a brow on each.
"""
import argparse
import base64
import io
import json
import pathlib
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import build_rider as br  # noqa: E402

SIZE, TILE, GROW = 1024, 256, 8
STORE = 0.8       # skinC is a multiple of the default tone, stored at this so it can brighten as well
FOLDS = 2.3       # how deep the cloth folds, over the heights written below
SMOOTH = 0.7      # skinM's green for no change to the roughness
QUALITY = {"skinC": 93, "skinN": 92, "skinM": 90, "fold": 90, "fabric": 90, "pore": 88}
smoothstep = br.smoothstep


# ---------- the atlas ----------
def body_atlas(mpfb):
    """The body's triangles in the atlas: the corners' coordinates (T, 3, 2) and the vertices they are (T, 3)."""
    _, q, uv, _, _ = br.base_body(mpfb)
    return br.quads_to_tris(uv), br.quads_to_tris(q)


def atlas(size, uv, uv_faces, values):
    """Draw values given per vertex (N, k) into the atlas, straight across each triangle. Returns the image (size, size, k)
    and which texels a triangle covers."""
    image, covered = np.zeros((size, size, values.shape[1])), np.zeros((size, size), bool)
    for c, f in zip(uv * size - 0.5, uv_faces):
        x0, y0 = np.maximum(np.ceil(c.min(0) - 1e-6), 0).astype(int)
        x1, y1 = np.minimum(np.floor(c.max(0) + 1e-6), size - 1).astype(int)
        if x1 < x0 or y1 < y0:
            continue
        (ax, ay), (bx, by), (cx, cy) = c
        det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(det) < 1e-12:
            continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        a = ((by - cy) * (X - cx) + (cx - bx) * (Y - cy)) / det
        b = ((cy - ay) * (X - cx) + (ax - cx) * (Y - cy)) / det
        g = 1 - a - b
        on = (a >= -1e-6) & (b >= -1e-6) & (g >= -1e-6)
        image[Y[on], X[on]] = a[on, None] * values[f[0]] + b[on, None] * values[f[1]] + g[on, None] * values[f[2]]
        covered[Y[on], X[on]] = True
    return image, covered


def grow(image, covered, steps=GROW, rest=None):
    """Carry each island's edge outwards, so a filter or a small mip level finds the same colour there; rest: elsewhere."""
    image, have = image.copy(), covered.copy()
    if rest is not None:
        image[~have] = rest
    for _ in range(steps):
        total, n = np.zeros_like(image), np.zeros(have.shape)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                m = np.roll(have, (dy, dx), (0, 1))
                total += np.roll(image, (dy, dx), (0, 1)) * m[..., None]
                n += m
        new = ~have & (n > 0)
        image[new] = total[new] / n[new, None]
        have |= new
    return image


def cuts(uv, faces):
    """The edges of the body that lie in two places in the atlas: both places' ends, (E, 2, 2, 2) as edge, place, end, uv."""
    at = {}
    for c, f in zip(uv, faces):
        for i in range(3):
            j = (i + 1) % 3
            k, e = (f[i], f[j]), (c[i], c[j])
            if k[0] > k[1]:
                k, e = k[::-1], e[::-1]
            at.setdefault(k, []).append(np.array(e))
    return np.array([e for e in at.values() if len(e) == 2 and np.abs(e[0] - e[1]).max() > 1e-5])


def look(a, p):
    """The image at atlas coordinates p, between texels as the graphics card reads it."""
    p = p * a.shape[0] - 0.5
    i = np.clip(np.floor(p).astype(int), 0, a.shape[0] - 2)
    x, y, (u, v) = i[:, 0], i[:, 1], (p - i).T[..., None]
    return (a[y, x] * (1 - u) + a[y, x + 1] * u) * (1 - v) + (a[y + 1, x] * (1 - u) + a[y + 1, x + 1] * u) * v


def seam_steps(image, uv, faces):
    """At the middle of every cut edge, how far apart the colours of its two places are, of 255."""
    mid, a = cuts(uv, faces).mean(2), np.asarray(image).astype(float)
    return np.abs(look(a, mid[:, 0]) - look(a, mid[:, 1])).max(1)


def join(a, uv, faces, reach=4, times=8):
    """Bring the two sides of every cut together: half the difference to each, fading out over a few texels."""
    a, size, e = a.copy(), a.shape[0], cuts(uv, faces)
    ends = np.concatenate([e[:, :, 0] * (1 - t) + e[:, :, 1] * t for t in np.linspace(0, 1, 7)])  # (points, place, uv)
    dy, dx = (g.ravel() for g in np.mgrid[-reach:reach + 1, -reach:reach + 1])
    for _ in range(times):
        half = (look(a, ends[:, 1]) - look(a, ends[:, 0])) / 2
        push, weight, most = np.zeros_like(a), np.zeros((size, size)), np.zeros((size, size))
        for place, sign in ((0, 1), (1, -1)):
            p = ends[:, place] * size - 0.5
            near = np.round(p).astype(int)
            for oy, ox in zip(dy, dx):
                x, y = near[:, 0] + ox, near[:, 1] + oy
                ok = (x >= 0) & (y >= 0) & (x < size) & (y < size)
                w = np.exp(-((x - p[:, 0])**2 + (y - p[:, 1])**2) / 3.0)[ok]
                at = (y[ok], x[ok])
                np.add.at(push, at, sign * half[ok] * w[:, None])
                np.add.at(weight, at, w)
                np.maximum.at(most, at, w)
        a += push / np.maximum(weight, 1e-9)[..., None] * np.sqrt(most)[..., None]
    return a


# ---------- noise ----------
def _hash(*ints):
    h = np.zeros(np.broadcast(*ints).shape, np.uint32)
    with np.errstate(over="ignore"):
        for k, i in zip((0x9E3779B1, 0x85EBCA77, 0xC2B2AE3D, 0x27D4EB2F), ints):
            h = (h ^ (np.asarray(i).astype(np.int64) & 0xFFFFFFFF).astype(np.uint32)) * np.uint32(k)
            h ^= h >> np.uint32(15)
    return h / 4294967295.0


def noise(p, seed=0, wrap=None):
    """Smooth noise, 0..1, at points p (..., 2 or 3), one lump to a unit; wrap: it repeats after this many."""
    i = np.floor(p).astype(int)
    f = p - i
    f = f * f * (3 - 2 * f)
    out = 0
    for corner in np.ndindex(*(2,) * p.shape[-1]):
        c = np.array(corner)
        at = i + c
        if wrap:
            at = at % wrap
        out = out + np.prod(np.where(c, f, 1 - f), -1) * _hash(*np.moveaxis(at, -1, 0), seed)
    return out


def layers(p, seed, octaves=3, wrap=None):
    total = sum(noise(p * 2**o, seed + o, wrap and wrap * 2**o) * 0.5**o for o in range(octaves))
    return total / sum(0.5**o for o in range(octaves))


# ---------- the body, a point to a texel ----------
class Body:
    def __init__(self, mpfb):
        self.P, self.q, quv, quads, group = br.base_body(mpfb)
        self.uv, self.tris = br.quads_to_tris(quv), br.quads_to_tris(self.q)
        self.N = br.vertex_normals(self.P, self.tris)
        edges = np.unique(np.sort(np.concatenate([self.q[:, [i, (i + 1) % 4]] for i in range(4)]), 1), axis=0)
        count = np.maximum(np.bincount(edges.ravel(), minlength=len(self.P)), 1)

        def blur(x, times):   # over the mesh, each vertex with its neighbours
            for _ in range(times):
                x = 0.5 * x + 0.5 * (np.bincount(edges[:, 0], x[edges[:, 1]], len(x)) + np.bincount(edges[:, 1], x[edges[:, 0]], len(x))) / count
            return x
        self.blur = blur
        # which way the skin faces, smoothed: along a finger's edge it turns over inside a texel, and paint would show the cut
        self.F = np.column_stack([blur(self.N[:, k], 6) for k in range(3)])
        _, _, self.head, gverts = br.skeleton(pathlib.Path(mpfb) / "src" / "mpfb" / "data", self.P, quads, group)
        self.eye = self.P[sorted(gverts["joint-l-eye"])].mean(0)
        self.muscle = self._muscle(mpfb)
        P = self.P
        c, p = self.uv, P[self.tris]
        e, d = p[:, 1:] - p[:, :1], c[:, 1:] - c[:, :1]
        # how the atlas lies on the body: along which way in space u and v grow, and how fast (per metre)
        gram = np.einsum("tik,tjk->tij", e, e)
        area = np.linalg.norm(np.cross(e[:, 0], e[:, 1]), axis=1)
        inv = np.linalg.inv(gram + np.eye(2) * 1e-14)
        grad = np.einsum("tik,tij,tjx->tkx", d, inv, e)  # (T, u or v, xyz)
        fast = np.linalg.norm(grad, axis=2).max(1)
        self.fast = self._per_vertex(fast[:, None], area)
        values = np.hstack([P, self.F, self.muscle[:, None], self.fast])
        image, self.covered = atlas(SIZE, self.uv, self.tris, values)
        t = image[self.covered]
        self.p, self.n = t[:, :3], t[:, 3:6] / np.maximum(np.linalg.norm(t[:, 3:6], axis=1, keepdims=True), 1e-9)
        self.rate = t[:, 7]
        # drawn straight across each triangle it shows the mesh: smooth it out, a few millimetres each way
        m = grow(image[..., 6:7], self.covered, 24)
        for _ in range(5):
            for axis in (0, 1):
                m = (np.roll(m, 3, axis) + np.roll(m, 1, axis) + m + np.roll(m, -1, axis) + np.roll(m, -3, axis)) / 5
        self.m = m[self.covered][:, 0]

    def _per_vertex(self, values, weight):
        out, n = np.zeros((len(self.P), values.shape[1])), np.zeros(len(self.P))
        for k in range(3):
            np.add.at(out, self.tris[:, k], values * weight[:, None])
            np.add.at(n, self.tris[:, k], weight)
        return out / np.maximum(n, 1e-15)[:, None]

    def _muscle(self, mpfb):
        """How far the most muscular body's skin stands off ours (m), without the broad shape: the lines between muscles."""
        strong = br.base_body(mpfb, muscle=1.0, weight=0.25)[0]
        h = ((strong - self.P) * self.N).sum(1)
        return self.blur(h, 2) - self.blur(h, 60)

    def near(self, joint, size):
        """1 at a joint (either side), falling away over size metres."""
        j = self.head[joint]
        return np.exp(-((np.abs(self.p[:, 0]) - j[0])**2 + (self.p[:, 1] - j[1])**2 + (self.p[:, 2] - j[2])**2) / size**2)

    def image(self, values, rest):
        out = np.zeros((SIZE, SIZE, values.shape[1]))
        out[self.covered] = values
        return grow(out, self.covered, rest=rest)

    def relief(self, height):
        """The normal map of a height over the skin (m). Its green runs down the image, as v does."""
        h = self.image(height[:, None], 0)[..., 0]
        rate = self.image(self.rate[:, None], 1)[..., 0]
        du = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * SIZE / 2 * rate
        dv = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * SIZE / 2 * rate
        n = np.stack([-du, -dv, np.ones_like(h)], -1)
        n /= np.linalg.norm(n, axis=2, keepdims=True)
        n = grow(np.where(self.covered[..., None], n, [0, 0, 1]), self.covered, rest=[0, 0, 1])
        return n * 0.5 + 0.5


def gauss(x, c, s):
    return np.exp(-((x - c) / s)**2)


def to_srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * x**(1 / 2.4) - 0.055)


def picture(a):
    return Image.fromarray(np.round(np.clip(a, 0, 1) * 255).astype(np.uint8), "RGB")


# ---------- the skin ----------
def face_coords(b):
    """Across the face from its middle, up from the eyes, and 1 on its front."""
    return np.abs(b.p[:, 0]), b.p[:, 1] - b.eye[1], smoothstep(b.eye[2] - 0.02, b.eye[2] + 0.005, b.p[:, 2])


def brows(b):
    """Short strokes, lying outwards along the brow and up at its inner end; how much of each texel is hair."""
    u, v, face = face_coords(b)
    side = np.sign(b.p[:, 0])
    near = np.nonzero((face > 0) & (u < 0.066) & (np.abs(v - 0.016) < 0.02))[0]
    rng, out = np.random.default_rng(7), np.zeros(len(u))
    at = np.stack([u[near], v[near]], 1)
    for s in (-1, 1):
        mine = side[near] == s
        cover = np.zeros(len(near))
        for _ in range(150):
            t = rng.random()
            x = 0.011 + 0.044 * t
            thick = 0.0037 * smoothstep(-0.12, 0.2, t) * (1 - 0.72 * smoothstep(0.55, 1, t))
            y = 0.0125 + 0.0055 * np.sin(np.pi * min(1, t * 1.12) * 0.62) - 0.003 * smoothstep(0.7, 1, t) + thick * rng.uniform(-1, 1)
            lean = np.radians(np.interp(t, [0, 0.25, 0.7, 1], [68, 34, 10, -20]) + rng.uniform(-10, 10))
            a, d = np.array([x, y]), np.array([np.cos(lean), np.sin(lean)]) * rng.uniform(0.0045, 0.0075)
            w = np.clip(((at - a) @ d) / (d @ d), 0, 1)
            far = np.linalg.norm(at - a - w[:, None] * d, axis=1)
            cover = 1 - (1 - cover) * (1 - 0.62 * np.exp(-(far / (0.0007 * (1 - 0.4 * w)))**2))
        out[near[mine]] = np.maximum(out[near[mine]], cover[mine])
    return out * face * smoothstep(0.30, 0.55, b.n[:, 2])  # not round the temple, where a stroke would smear


def lips(b):
    """The lips with their edge: how much of a texel is lip, and the line between them."""
    u, v, face = face_coords(b)
    mid = -0.068
    top = mid + 0.0068 * smoothstep(0.025, 0.004, u) - 0.0014 * gauss(u, 0, 0.0035)
    low = mid - 0.0088 * np.sqrt(np.clip(1 - (u / 0.0245)**2, 0, 1))
    soft = 0.0011
    on = smoothstep(top + soft, top - soft, v) * smoothstep(low - soft, low + soft, v) * smoothstep(0.0285, 0.018, u) * face
    return on, gauss(v, mid, 0.0011) * smoothstep(0.026, 0.016, u) * face


def hands(b):
    """1 on the palms and the fingers' insides, and 1 over the back of each knuckle."""
    head, u = b.head, np.abs(b.p[:, 0])
    wrist, mid = head["hand_l"], head["middle_01_l"]
    q = np.column_stack([u, b.p[:, 1:]])
    n = np.column_stack([b.n[:, 0] * np.sign(b.p[:, 0]), b.n[:, 1:]])
    along = (mid - wrist) / np.linalg.norm(mid - wrist)
    palm = np.cross(along, head["pinky_01_l"] - head["index_01_l"])
    palm /= np.linalg.norm(palm)
    if (head["thumb_02_l"] - wrist) @ palm < 0:
        palm = -palm
    hand = smoothstep(0.0, 0.03, (q - wrist) @ along)
    knuckles = sum(np.exp(-((q - head[f"{f}_{k}_l"])**2).sum(1) / (0.0125 if k == "01" else 0.0085)**2)
                   for f in ("index", "middle", "ring", "pinky") for k in ("01", "02", "03"))
    facing = n @ palm
    return hand * smoothstep(-0.35, 0.65, facing), hand * np.minimum(knuckles, 1) * smoothstep(0.0, -0.5, facing)


def skin_colour(b, palm, knuckle):
    u, v, face = face_coords(b)
    col = br.complexion(b.p, b.n, b.eye, b.head, "A", features=False) / br.SKIN
    # blood and pigment under the skin: broad, soft patches and a finer mottle
    blood, fine = layers(b.p / 0.035, 11), layers(b.p / 0.007, 21, 2)
    col = col * (1 + ((blood - 0.5) * 0.22 + (fine - 0.5) * 0.10)[:, None] * np.array([0.35, -1.0, -0.85]))
    col = col * (1 + 0.09 * (layers(b.p / 0.012, 31, 2) - 0.5))[:, None]
    # freckles, faint, where the sun falls: the cheeks and nose, the shoulders
    sun = face * np.exp(-((v + 0.022) / 0.02)**2) * smoothstep(0.075, 0.03, u) + 0.6 * b.near("upperarm_l", 0.09) * smoothstep(0, 0.6, b.n[:, 1])
    spots = smoothstep(0.70, 0.82, noise(b.p / 0.0042, 41))
    col = col * (1 - (0.26 * sun * spots)[:, None] * np.array([0.7, 1.0, 1.15]))
    ears = np.exp(-((u - 0.078) / 0.014)**2 - ((v + 0.014) / 0.03)**2)
    col = col * (1 + ears[:, None] * np.array([0.03, -0.10, -0.08]))
    sole = smoothstep(0.02, 0.004, b.p[:, 1]) * smoothstep(-0.3, -0.7, b.n[:, 1])
    col = br.paint(col, col * [1.13, 1.17, 1.19], np.maximum(palm, sole))
    col = col * (1 + knuckle[:, None] * np.array([0.0, -0.20, -0.17]))
    on, line = lips(b)
    col = br.paint(col, col * np.array([0.92, 0.55, 0.62]), on)
    col = col * (1 - 0.45 * line[:, None])
    hair = brows(b)
    col = br.paint(col, br.srgb("#291b19") / br.SKIN, np.minimum(1, hair * 1.05))
    return col, on, hair


def skin_surface(b, palm, on, hair):
    u, v, face = face_coords(b)
    # stubble: follicles on the jaw, chin and upper lip, thick at the middle and thinning to the cheek and the neck
    area = smoothstep(-0.036 + 0.45 * u, -0.066 + 0.45 * u, v) * smoothstep(-0.150, -0.118, v) * smoothstep(b.eye[2] - 0.085, b.eye[2] - 0.03, b.p[:, 2])
    area = np.maximum(area, 0.9 * smoothstep(0.034, 0.024, u) * gauss(v, -0.052, 0.008) * face)
    dots = smoothstep(0.50, 0.74, noise(b.p / 0.0016, 51))
    stubble = area * (1 - on) * (0.42 + 0.58 * dots)
    oil = face * (np.exp(-(u / 0.016)**2 - ((v + 0.03) / 0.03)**2) + 0.75 * np.exp(-(u / 0.04)**2 - ((v - 0.045) / 0.022)**2))
    dry = np.minimum(1, b.near("lowerarm_l", 0.05) + b.near("calf_l", 0.065))
    rough = SMOOTH - 0.17 * oil + 0.14 * dry + 0.05 * palm - 0.22 * on + 0.1 * hair + 0.10 * (layers(b.p / 0.02, 61) - 0.5)
    bead = np.clip(0.55 + 0.45 * smoothstep(-0.2, 0.7, b.n[:, 1]) - 0.7 * on - 0.6 * palm, 0, 1) * (1 - hair)
    return np.stack([stubble, rough, bead], 1)


def skin_height(b, palm, knuckle, on, hair):
    """The skin's own relief (m): the muscles' edges, then the creases a mesh this size cannot hold."""
    u, v, face = face_coords(b)
    x, y, z = b.p.T
    body = 1 - smoothstep(b.eye[1] - 0.16, b.eye[1] - 0.11, y)     # the face has its shape already
    h = 2.2 * b.m * body * (1 - smoothstep(0.62, 0.70, u))
    # the collarbones: a ridge from the notch of the neck to the shoulder
    a, c = b.head["clavicle_l"], b.head["upperarm_l"]
    t = np.clip((u - 0.018) / (c[0] - 0.03), 0, 1)
    ridge = a[1] + 0.018 + (c[1] + 0.028 - a[1] - 0.018) * t + 0.006 * np.sin(t * np.pi * 2)
    h = h + (0.0028 * gauss(y, ridge, 0.0085) - 0.0022 * gauss(y, ridge + 0.021, 0.011)) * smoothstep(0, 0.12, t) * smoothstep(1, 0.8, t) * smoothstep(0.1, 0.6, b.n[:, 2])
    # knees and elbows: a few creases across the joint, and the kneecap's rim
    for joint, front, gap, depth in (("calf_l", 1, 0.011, 0.0007), ("lowerarm_l", -1, 0.007, 0.0006)):
        j = b.head[joint]
        near, d = b.near(joint, 0.055), y - j[1] + 0.35 * np.abs(u - j[0]) + 0.004 * (noise(b.p / 0.012, 71) - 0.5)
        h = h - depth * near * smoothstep(0.75, 1.0, np.cos(2 * np.pi * d / gap)) * smoothstep(-0.1, 0.5, front * b.n[:, 2])
    cap = b.head["calf_l"]
    far = np.hypot((u - cap[0]) / 0.030, (y - cap[1] - 0.012) / 0.036)
    h = h + 0.0022 * smoothstep(1.15, 0.8, far) * smoothstep(0.2, 0.7, b.n[:, 2])
    # knuckles stand up and wrinkle; the palm has its lines
    h = h + knuckle * (0.0010 - 0.0005 * smoothstep(0.5, 1, np.cos(2 * np.pi * u / 0.0032)))
    h = h - 0.0007 * palm * smoothstep(0.045, 0.0, np.abs(noise(b.p / 0.022, 81) - 0.5))
    # the lips' edge and their fine lines, the brows' hair
    h = h + on * (0.0007 - 0.00018 * np.cos(2 * np.pi * x / 0.0021)) + 0.0004 * hair
    return h + 0.00022 * (layers(b.p / 0.004, 91, 2) - 0.5)


# ---------- the cloth ----------
def fold_height(b):
    """How the cloth hangs and gathers (m): the shorts own the atlas below the waist, the tops above it."""
    x, y, z = b.p.T
    u, head = np.abs(x), b.head
    waist = head["spine_01"][1] + 0.02
    hip, crotch = head["thigh_l"], head["thigh_l"][1] - 0.09
    warp = layers(b.p / 0.09, 101) - 0.5
    front = np.sign(z - head["pelvis"][2])
    ridge = lambda phase: 0.5 + 0.5 * np.sin(phase) + 0.18 * np.sin(2 * phase + 1)   # noqa: E731  rounder on top than below
    # shorts: creases fanning from the crotch over each thigh, and gathers under the waistband
    fan = np.arctan2(y - crotch, u + 0.02)
    r = np.hypot(y - crotch, u + 0.02)
    shorts = 0.0030 * ridge(11 * fan + 5 * warp + 0.6 * front) * smoothstep(0.02, 0.07, r) * np.exp(-r / 0.16)
    shorts = shorts + 0.0022 * layers(np.column_stack([x / 0.030, y / 0.16, z / 0.030]), 111, 2) * smoothstep(waist - 0.30, waist - 0.02, y)
    shorts = shorts + 0.0040 * (layers(np.column_stack([x / 0.055, y / 0.17, z / 0.055]), 121, 2) - 0.5)
    # tops: long folds falling from the chest and the shoulder blades, growing towards the hem
    fall = smoothstep(head["spine_03"][1] + 0.12, waist, y)
    drape = layers(np.column_stack([(x + 0.05 * warp) / 0.045, y / 0.24, z / 0.045]), 131, 2) - 0.5
    tops = 0.0085 * drape * (0.25 + 0.75 * fall)
    # pulls fanning from each armpit, across the chest and into the sleeve
    pit = np.array([head["upperarm_l"][0] - 0.012, head["upperarm_l"][1] - 0.07])
    fan = np.arctan2(y - pit[1], u - pit[0])
    r = np.hypot(u - pit[0], y - pit[1])
    tops = tops + 0.0028 * ridge(9 * fan + 6 * warp + 0.8 * front) * smoothstep(0.015, 0.06, r) * np.exp(-r / 0.11)
    # sleeves: rings of cloth pushed up the arm, deepest at the elbow
    arm, el = head["hand_l"] - head["upperarm_l"], head["lowerarm_l"]
    arm = arm / np.linalg.norm(arm)
    s = (np.column_stack([u, y, z]) - el) @ arm
    sleeve = smoothstep(pit[0] + 0.02, pit[0] + 0.09, u)
    tops = tops * (1 - 0.8 * sleeve) + sleeve * (0.0026 * ridge(2 * np.pi * (s + 0.09 * warp + 0.014 * np.sin(z / 0.024)) / 0.056) * np.exp(-(s / 0.075)**2)
                                       + 0.0050 * (layers(np.column_stack([s / 0.05, y / 0.05, z / 0.03]), 141, 2) - 0.5))
    k = smoothstep(waist - 0.045, waist + 0.03, y)
    return FOLDS * ((shorts - 0.0016) * (1 - k) + tops * k)


# ---------- the tiles ----------
def tile_grid():
    c = (np.arange(TILE) + 0.5) / TILE
    return np.meshgrid(c, c)


def unit(h):
    lo, hi = np.percentile(h, [0.5, 99.5])
    return np.clip((h - lo) / (hi - lo), 0, 1)


def fabric():
    u, v = tile_grid()
    p = np.stack([u, v], -1)
    yarn = 0.75 + 0.5 * noise(p * 32, 201, 32)
    # knit: columns of little Vs
    c = (u * 18) % 1
    knit = np.abs(np.sin(np.pi * c))**0.6 * (0.62 + 0.38 * np.cos(2 * np.pi * (v * 22 + 0.9 * np.abs(c - 0.5)))) * yarn
    # woven: one thread over, one under
    n = 26
    a, d = u * n, v * n
    over = (np.floor(a) + np.floor(d)) % 2
    warp = np.sin(np.pi * (a % 1)) * (0.55 + 0.45 * np.sin(np.pi * (d % 1)))
    weft = np.sin(np.pi * (d % 1)) * (0.55 + 0.45 * np.sin(np.pi * (a % 1)))
    woven = np.where(over == 1, warp, weft) * yarn
    # neoprene: a fine smooth jersey over foam that is not quite flat
    neo = 0.55 * np.abs(np.sin(np.pi * u * 40)) * (0.7 + 0.3 * np.cos(2 * np.pi * v * 40)) + 0.9 * layers(p * 8, 211, 3, 8)
    return np.stack([unit(knit), unit(woven), unit(neo)], -1)


def pore():
    """The skin's grain: lumps with a net of fine lines between them. At seventeen times the size its tops are the beads."""
    u, v = tile_grid()
    p = np.stack([u, v], -1) * 14
    cell, near, second = np.floor(p).astype(int), np.full(u.shape, 9.0), np.full(u.shape, 9.0)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            c = cell + [dx, dy]
            w = c % 14
            at = c + np.stack([_hash(w[..., 0], w[..., 1], 221), _hash(w[..., 0], w[..., 1], 222)], -1) * 0.8 + 0.1
            size = 0.55 + 0.75 * _hash(w[..., 0], w[..., 1], 223)
            d = np.linalg.norm(p - at, axis=-1) / size
            second = np.minimum(second, np.maximum(near, d))
            near = np.minimum(near, d)
    h = np.clip(1 - near, 0, 1)**0.8 * 0.85 + 0.15 * smoothstep(0, 0.35, second - near)
    return np.repeat(unit(h)[..., None], 3, -1)


# ---------- all of it ----------
def paint_all(mpfb):
    b = Body(mpfb)
    palm, knuckle = hands(b)
    colour, on, hair = skin_colour(b, palm, knuckle)
    return {
        "skinC": picture(join(to_srgb(b.image(colour * STORE, [STORE] * 3)), b.uv, b.tris)),
        "skinN": picture(b.relief(skin_height(b, palm, knuckle, on, hair))),
        "skinM": picture(b.image(skin_surface(b, palm, on, hair), [0, SMOOTH, 0])),
        "fold": picture(b.relief(fold_height(b))),
        "fabric": picture(fabric()),
        "pore": picture(pore()),
    }


def js_text(images):
    urls = {}
    for name, im in images.items():
        f = io.BytesIO()
        im.save(f, "WEBP", quality=QUALITY[name], method=6, use_sharp_yuv=True)
        urls[name] = "data:image/webp;base64," + base64.b64encode(f.getvalue()).decode()
    return ("// Generated by tools/rider_textures.py: the rider's skin and cloth, painted from the body itself (what each image holds:\n"
            "// js/08a-rider-tex.js). Body: MakeHuman base mesh (CC0). Fetched once the game is up.\n"
            "window.WAKE_RIDER_TEX=" + json.dumps(urls, separators=(",", ":")) + ";\n")


def write_js(path, images):
    text = js_text(images)
    pathlib.Path(path).write_text(text)
    return len(text)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--mpfb", required=True, help="path to a clone of github.com/makehumancommunity/mpfb2")
    ap.add_argument("--out", default=str(br.ROOT / "assets" / "rider-tex.js"))
    ap.add_argument("--png", help="also save each image here, to look at")
    args = ap.parse_args()
    made = paint_all(args.mpfb)
    if args.png:
        pathlib.Path(args.png).mkdir(parents=True, exist_ok=True)
        for k, im in made.items():
            im.save(pathlib.Path(args.png) / (k + ".png"))
    print(f"{write_js(args.out, made) / 1000:.0f} kB")

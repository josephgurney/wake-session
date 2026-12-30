"""Tests of the rider's build tools (tools/build_rider.py, tools/rider_textures.py). Plain unittest, about half a minute:

    uv run --no-project --with numpy==2.3.5 --with pillow==12.0.0 python tools/test_rider_build.py --mpfb ../mpfb2

Both bodies are built once, side by side, and every test reads the same parts. Nothing is written to assets/.
"""
import argparse
import concurrent.futures
import pathlib
import sys
import unittest

import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import build_rider as br  # noqa: E402

MPFB = None
BUILT = {}
MAPPED = ("skin", "shorts", "vest", "tee", "wetsuit", "hoodie")

# the measurements the pose code reads, as v0.17.3 shipped them: these never move
KNOWN_EXTRAS = {
    "A": {"eyeCentre": [-1.734723475976807e-17, 1.6255134781250002, 0.12736944749999998],
          "ankleHeight": 0.07162455562500014, "toeReach": 0.19661325937500002, "heelReach": 0.06270462562500001, "soleDepth": 0.035545936830229954,
          "neckY": 1.48823693625, "height": 1.7340644900000002, "body": "A", "source": "MakeHuman base mesh (CC0) via MPFB2, built by tools/build_rider.py"},
    "B": {"eyeCentre": [0.0, 1.5425369238914477, 0.112982186129208],
          "ankleHeight": 0.0692805433095316, "toeReach": 0.17349748562494755, "heelReach": 0.0415114112418165, "soleDepth": 0.035214321222797704,
          "neckY": 1.3970314012608678, "height": 1.649603237431772, "body": "B", "source": "MakeHuman base mesh (CC0) via MPFB2, built by tools/build_rider.py"}}


def built(which):
    return which, br.build(MPFB, which)


def setUpModule():
    with concurrent.futures.ProcessPoolExecutor(2, initializer=set_mpfb, initargs=(MPFB,)) as pool:
        BUILT.update(pool.map(built, "AB"))


def set_mpfb(path):
    global MPFB
    MPFB = path


class Helpers(unittest.TestCase):
    P4 = np.array([[0., 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]])
    TRIS = np.array([[0, 1, 2], [0, 2, 3]])
    # the atlas cuts along the edge the two triangles share
    CUT_UV = np.array([[[.1, .1], [.2, .1], [.2, .2]], [[.6, .6], [.7, .7], [.6, .7]]])

    def split(self, uv):
        n = len(self.P4)
        return br.split_seams(self.P4, np.tile([0., 0, 1], (n, 1)), np.ones((n, 4)), np.ones((n, 1)), self.TRIS, uv)

    def test_split_seams_keeps_the_surface(self):
        pos, nrm, col, w, tris, uv = self.split(self.CUT_UV)
        self.assertEqual(len(pos), 6)  # only the two vertices on the cut double
        self.assertEqual({len(x) for x in (pos, nrm, col, w, uv)}, {6})
        np.testing.assert_allclose(pos[tris], self.P4[self.TRIS])
        np.testing.assert_allclose(uv[tris], self.CUT_UV)

    def test_split_seams_leaves_an_uncut_mesh_alone(self):
        flat = self.P4[:, :2][self.TRIS]
        pos, _, _, _, tris, _ = self.split(flat)
        np.testing.assert_array_equal(pos, self.P4)
        np.testing.assert_array_equal(tris, self.TRIS)

    def test_subdivide_carries_the_corners(self):
        q = np.array([[0, 1, 2, 3]])
        quv = self.P4[None, :, :2] * 0.5
        lq, pos, _, _, luv = br.subdivide(q, self.P4, np.tile([0., 0, 1], (4, 1)), np.ones((4, 1)), quv)
        np.testing.assert_allclose(luv, pos[lq][:, :, :2] * 0.5)


class Hanging(unittest.TestCase):
    """The cloth that hangs: a taut line round each slice of the body, and never tighter than the slice above."""

    def test_hull_reach_bridges_a_hollow(self):  # a square with a dent in its front, z = 1
        dented = np.array([[-1., -1], [1, -1], [1, 1], [0, 0.4], [-1, 1]])
        self.assertAlmostEqual(br.hull_reach(dented, np.array([0.0]))[0], 1.0, places=6)
        self.assertAlmostEqual(br.hull_reach(dented, np.array([np.pi / 2]))[0], 1.0, places=6)

    def test_cloth_never_pulls_in_faster_than_its_taper(self):
        a = np.linspace(0, 2 * np.pi, 48, endpoint=False)
        cloud = np.concatenate([np.stack([r * np.sin(a), np.full(48, h), r * np.cos(a)], 1)
                                for h in np.arange(0.9, 1.4, 0.01) for r in [0.2 if h > 1.25 else 0.1]])
        rho = br.hang(cloud, lambda h: np.zeros((len(h), 2)), 1.35, 0.95, 0.10)
        r = [rho(np.array([[0.2, y, 0.0]]))[3][0] for y in (1.3, 1.2, 1.1)]
        self.assertGreaterEqual(r[1], r[0] - 0.1 * 0.10 - 1e-9)
        self.assertGreaterEqual(r[2], r[1] - 0.1 * 0.10 - 1e-9)
        self.assertGreater(r[2], 0.15)  # the cloth falls from the chest, not down to the waist


class Bodies(unittest.TestCase):
    def both(self):
        for which in "AB":
            order, rig, head, parts, extras, _ = BUILT[which]
            yield which, parts, extras, head

    def test_every_mapped_part_has_uv_in_range(self):
        for _, parts, _, _ in self.both():
            for name in MAPPED:
                uv = parts[name][5]
                self.assertIsNotNone(uv, name)
                self.assertEqual(len(uv), len(parts[name][0]), name)
                self.assertTrue(((uv >= 0) & (uv <= 1)).all(), name)

    def test_neighbours_are_close_in_the_atlas(self):  # no triangle strung across the atlas: every seam was split
        for _, parts, _, _ in self.both():
            for name in MAPPED:
                t = parts[name][5][parts[name][4]]
                self.assertLess(np.abs(t - t[:, [1, 2, 0]]).max(), 0.08, name)

    def test_measurements_are_unchanged(self):
        for which, _, extras, _ in self.both():
            for k, v in KNOWN_EXTRAS[which].items():
                self.assertEqual(extras[k], v, k)

    def test_tee_hem_is_level(self):
        for which, parts, _, _ in self.both():
            self.assertLess(np.ptp(hem_loop(parts["tee"])[:, 1]), 0.012, which)

    def test_tee_clears_the_stomach(self):  # bridged, not shrink-wrapped
        for which, parts, _, head in self.both():
            w = head["spine_01"][1]
            self.assertGreater(median_gap(which, parts["tee"], w - 0.02, w + 0.12), 0.012, which)

    def test_wetsuit_stays_under_the_shorts(self):
        for which, parts, _, head in self.both():
            w = head["spine_01"][1]
            self.assertEqual(points_outside(which, parts["wetsuit"], parts["shorts"], w - 0.07, w + 0.02), 0, which)

    def test_tops_cover_the_shorts(self):  # from a hand above the hem up to the waistband
        for which, parts, _, _ in self.both():
            for top in ("vest", "tee", "hoodie"):
                hem = hem_loop(parts[top])[:, 1].max()
                self.assertEqual(points_outside(which, parts["shorts"], parts[top], hem + 0.015, hem + 0.2), 0, f"{which} {top}")

    def test_shorts_hem_stands_off_the_leg(self):
        for which, parts, _, head in self.both():
            k = head["calf_l"][1]
            self.assertGreater(median_gap(which, parts["shorts"], k + 0.05, k + 0.09, front=False), 0.018, which)

    def test_shorts_triangles(self):
        for which, parts, _, _ in self.both():
            self.assertLessEqual(len(parts["shorts"][4]), 7800, which)

    def test_vest_foam_depth(self):  # raised blocks with real grooves between them
        for which, parts, _, head in self.both():
            w = head["spine_01"][1]
            self.assertTrue(0.020 <= median_gap(which, parts["vest"], w + 0.08, w + 0.28) <= 0.030, which)
            self.assertGreaterEqual(groove_depth(which, parts["vest"], w, w + 0.22), 0.010, which)

    def test_print_clears_the_hood(self):
        for which, parts, extras, _ in self.both():
            neck_y = {"A": 1.488, "B": 1.397}[which]  # as js/08-rider.js hands it to the print's shader
            hood = max(pieces(parts["hoodie"]), key=lambda p: p[:, 1].mean())
            self.assertLess(len(hood), len(parts["hoodie"][0]) / 2, "found the hoodie, not its hood")
            top = neck_y - 0.112 - extras["hoodPrintDrop"] + 0.17 / 5.28 / 2
            self.assertLess(top, hood[:, 1].min(), which)

    def test_hood_lies_on_the_back(self):  # an open pouch behind the neck: it stands off the back and does not sink into it
        for which, parts, _, head in self.both():
            hood = max(pieces(parts["hoodie"]), key=lambda p: p[:, 1].mean())
            neck = head["neck_01"]
            self.assertGreater(neck[2] - hood[:, 2].min(), 0.11, which)
            self.assertLess(neck[1] - hood[:, 1].min(), 0.20, which)

    def test_triangle_budgets(self):
        for which, parts, _, _ in self.both():
            worn = ("skin", "eyes", "shorts", "vest", "boots", "helmet", "strap", "frame", "lens")
            self.assertLessEqual(sum(len(parts[k][4]) for k in worn), 47400, which)
            self.assertLessEqual(len(parts["hoodie"][4]), 9000, which)
            self.assertLessEqual(len(parts["boots"][4]), 2732 + 900, which)
            self.assertLessEqual(len(parts["vest"][4]), 9872 + 1200, which)


def pieces(part):
    """The separate pieces a garment is made of, as their points."""
    pos, tris = part[0], part[4]
    _, first, weld = np.unique(np.round(pos, 5), axis=0, return_index=True, return_inverse=True)
    t = weld.reshape(-1)[tris]
    label = np.arange(len(first))
    while True:
        low = label.copy()
        m = label[t].min(1)
        for i in range(3):
            np.minimum.at(low, t[:, i], m)
        if (low == label).all():
            break
        label = low
    return [pos[first[label == k]] for k in np.unique(label[t[:, 0]])]


def groove_depth(which, vest, lo, hi):
    """The front of the vest, off to the side of the zip: how much closer to the body it comes in its grooves."""
    P, body_q = br.base_body(MPFB, which)[:2]
    on = np.unique(body_q)
    N = br.vertex_normals(P, br.quads_to_tris(body_q))
    p, n = vest[0], vest[1]
    x = np.abs(p[:, 0])
    p = p[(n[:, 2] > 0.3) & (x > 0.025) & (x < 0.075) & (p[:, 1] > lo) & (p[:, 1] < hi)]
    k = on[nearest(p, P[on])]
    gap = ((p - P[k]) * N[k]).sum(1)
    row = np.floor((p[:, 1] - lo) / 0.008).astype(int)
    level = np.array([np.median(gap[row == i]) for i in np.unique(row) if (row == i).sum() > 3])
    return np.percentile(level, 85) - level.min()


def hem_loop(part):
    """The points of a garment's lowest opening round the trunk (its folded edge, the last thing before the inside)."""
    pos, tris = part[0], part[4]
    _, first, weld = np.unique(np.round(pos, 5), axis=0, return_index=True, return_inverse=True)
    t = weld.reshape(-1)[tris]
    e = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), axis=1)
    e, n = np.unique(e, axis=0, return_counts=True)
    e = e[n == 1]
    label = np.arange(len(first))
    while True:
        low = label.copy()
        np.minimum.at(low, e[:, 0], label[e[:, 1]])
        np.minimum.at(low, e[:, 1], label[e[:, 0]])
        if (low == label).all():
            break
        label = low
    loops = [pos[first[np.unique(e[label[e[:, 0]] == k])]] for k in np.unique(label[e[:, 0]])]
    return min((p for p in loops if len(p) > 12 and abs(p[:, 0].mean()) < 0.03), key=lambda p: p[:, 1].mean())


def nearest(points, cloud):
    return np.concatenate([((points[i:i + 512, None] - cloud[None]) ** 2).sum(2).argmin(1) for i in range(0, len(points), 512)])


def median_gap(which, part, lo, hi, front=True):
    """How far a garment stands off the bare body between two heights (down the front, or all round)."""
    P, body_q, _ = br.base_body(MPFB, which)[:3]
    tris = br.quads_to_tris(body_q)
    N, on = br.vertex_normals(P, tris), np.unique(body_q)
    p, n = part[0], part[1]
    sel = (p[:, 1] > lo) & (p[:, 1] < hi) & (((n[:, 2] > 0.5) & (np.abs(p[:, 0]) < 0.08)) if front else (n[:, 1] > -0.5))
    k = on[nearest(p[sel], P[on])]
    return np.median(((p[sel] - P[k]) * N[k]).sum(1))


def points_outside(which, inner, outer, lo, hi):
    """How many of one garment's points stand more than 2 mm outside another that should cover them. Measured from the
    covering garment's upright outside only: its lining faces the other way and the floor of a groove faces down, so a point
    safely within reads as outside them."""
    P, body_q = br.base_body(MPFB, which)[:2]
    on = np.unique(body_q)
    N = br.vertex_normals(P, br.quads_to_tris(body_q))[on]
    out = ((outer[1] * N[nearest(outer[0], P[on])]).sum(1) > 0) & (np.abs(outer[1][:, 1]) < 0.7)
    face, way = outer[0][out], outer[1][out]
    p = inner[0][(inner[0][:, 1] > lo) & (inner[0][:, 1] < hi)]
    k = nearest(p, face)
    return int((((p - face[k]) * way[k]).sum(1) > 0.002).sum())


class Hems(unittest.TestCase):
    def test_hem_weights(self):
        """The shorts' legs, the tee and the hoodie swing from the hem up; a ribbed hem and a waistband hold still."""
        for which in "AB":
            head, parts = BUILT[which][2], BUILT[which][3]
            for mat in ("shorts", "tee", "hoodie"):
                y, h = parts[mat][0][:, 1], br.hem_weights(mat, parts[mat][0], head)
                self.assertEqual(h.shape, (len(y), 2))
                self.assertTrue((h[y > head["spine_02"][1] + 0.05, 0] == 0).all(), mat)
                self.assertGreater(h[:, 0].max(), 0.95, mat)
            x, h = parts["shorts"][0], br.hem_weights("shorts", parts["shorts"][0], head)
            self.assertEqual(set(np.unique(h[h[:, 0] > 0, 1])), {0.5, 1.0})
            self.assertTrue((x[(h[:, 0] > 0) & (h[:, 1] == 0.5), 0] > 0).all())  # the left leg is the rig's left
            self.assertTrue((h[x[:, 1] > head["thigh_l"][1], 0] == 0).all())
            x, h = parts["hoodie"][0], br.hem_weights("hoodie", parts["hoodie"][0], head)
            self.assertTrue((h[x[:, 1] < x[:, 1].min() + 0.03, 0] == 0).all())
            self.assertIsNone(br.hem_weights("vest", parts["vest"][0], head))


class Textures(unittest.TestCase):
    """The painted images (tools/rider_textures.py)."""
    @classmethod
    def setUpClass(cls):
        import rider_textures as rt
        cls.rt = rt
        cls.images = rt.paint_all(MPFB)

    def test_atlas_interpolates(self):
        uv = np.array([[[.1, .1], [.9, .1], [.1, .9]]])
        image, covered = self.rt.atlas(64, uv, np.array([[0, 1, 2]]), np.array([[0.], [1.], [1.]]))
        at = int((1.1 / 3) * 64)
        self.assertTrue(covered[at, at])
        self.assertAlmostEqual(image[at, at, 0], 2 / 3, delta=0.02)
        self.assertFalse(covered[60, 60])

    def test_no_seam_shows(self):
        """The colour is the same on both sides of every cut in the atlas."""
        uv, faces = self.rt.body_atlas(MPFB)
        self.assertLess(self.rt.seam_steps(self.images["skinC"], uv, faces).max(), 4)  # of 255

    def test_tiles_wrap(self):
        for name in ("fabric", "pore"):
            a = np.asarray(self.images[name]).astype(float)
            for t in (a, a.transpose(1, 0, 2)):
                inner = np.abs(np.diff(t, axis=0)).mean()
                self.assertLess(np.abs(t[0] - t[-1]).mean(), 1.5 * inner, name)

    def test_the_layout(self):
        self.assertEqual({k: v.size for k, v in self.images.items()},
                         {"skinC": (1024, 1024), "skinN": (1024, 1024), "skinM": (1024, 1024), "fold": (1024, 1024), "fabric": (256, 256), "pore": (256, 256)})

    def test_size_and_repeatability(self):
        js = self.rt.js_text(self.images)
        self.assertLessEqual(len(js), 1_000_000)
        self.assertEqual(js, self.rt.js_text(self.rt.paint_all(MPFB)))
        self.assertEqual(js, (br.ROOT / "assets" / "rider-tex.js").read_text(), "assets/rider-tex.js is not what the tool writes: run it again")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--mpfb", required=True)
    args, rest = ap.parse_known_args()
    MPFB = args.mpfb
    unittest.main(argv=[sys.argv[0], *rest])

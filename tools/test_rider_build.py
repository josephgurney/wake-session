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


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--mpfb", required=True)
    args, rest = ap.parse_known_args()
    MPFB = args.mpfb
    unittest.main(argv=[sys.argv[0], *rest])

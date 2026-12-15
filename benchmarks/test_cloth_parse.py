"""Unit tests for cloth_parse.py with mocked logits (no ONNX weights, no network).

Run from the repo root:  python -m unittest benchmarks/test_cloth_parse.py
Contract under test:
  classify(bgr) -> (18, H, W) logits (TTA mean with left/right class swap)
  parse(bgr)    -> dict(model, width, height, classes=b64(uint8 HxW), counts[18])
  attach(result, frame) -> sets result['clothParse'] or result['vigilModel']['parseSkip']
No test is skipped: a missing module or dependency is a failure.
"""
import base64
import importlib.util
import unittest
from pathlib import Path
from unittest import mock

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
CANDIDATES = (ROOT/'services/engine-api/pipeline/analysis/cloth_parse.py', ROOT/'cloth_parse.py')


def load():
    path = next((p for p in CANDIDATES if p.exists()), None)
    if path is None:
        raise AssertionError(f'cloth_parse.py not found in {CANDIDATES}')
    spec = importlib.util.spec_from_file_location('cloth_parse_under_test', path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)  # ImportError (cv2 etc.) fails the test run
    return mod


cp = load()
N = 18
STRONG = 10.0


def logits(regions, shape=(32, 32)):
    """Background (class 0) everywhere; regions = {class: (r0, r1, c0, c1)}."""
    z = np.zeros((N,) + shape, np.float32)
    z[0] = STRONG
    for c, (r0, r1, c0, c1) in regions.items():
        z[0, r0:r1, c0:c1] = 0
        z[c, r0:r1, c0:c1] = STRONG
    return z


def decode(out):
    raw = base64.b64decode(out['classes'])
    return np.frombuffer(raw, np.uint8).reshape(out['height'], out['width'])


def image(h=64, w=48):
    img = np.full((h, w, 3), 30, np.uint8)
    img[h//4:3*h//4, w//4:3*w//4] = (40, 120, 200)
    return img


class ParseTest(unittest.TestCase):
    def run_parse(self, bgr, z):
        spy = mock.Mock(return_value=z)
        with mock.patch.object(cp, 'classify', spy), \
             mock.patch.object(cp, 'network', side_effect=AssertionError('weights must not load')):
            out = cp.parse(bgr)
        spy.assert_called_once()
        self.assertIs(spy.call_args.args[0], bgr)  # classify gets the original frame
        return out

    def check_contract(self, out, w, h):
        self.assertEqual(set(out), {'model', 'width', 'height', 'classes', 'counts'})
        self.assertEqual(out['model'], 'SegFormer-B2-clothes')
        self.assertEqual((out['width'], out['height']), (w, h))
        labels = decode(out)
        self.assertEqual(len(out['counts']), N)
        self.assertTrue(all(isinstance(c, int) for c in out['counts']))
        self.assertEqual(sum(out['counts']), w*h)
        self.assertEqual(out['counts'], np.bincount(labels.ravel(), minlength=N).tolist())
        self.assertLess(int(labels.max()), N)
        self.assertEqual(out['counts'][15], 0, 'right-arm id 15 must be merged into 14')
        return labels

    def test_labels_follow_logits(self):
        out = self.run_parse(image(), logits({4: (8, 24, 8, 24)}))
        labels = self.check_contract(out, 48, 64)
        self.assertEqual(labels[32, 24], 4)   # centre = upper clothes
        self.assertEqual(labels[0, 0], 0)     # corner = background
        self.assertEqual(labels[63, 47], 0)
        self.assertEqual(set(np.unique(labels).tolist()), {0, 4})
        self.assertGreater(out['counts'][4], 0.15*48*64)

    def test_arm_ids_merged_to_14(self):
        z = logits({4: (4, 28, 10, 22), 14: (6, 26, 2, 8), 15: (6, 26, 24, 30)})
        out = self.run_parse(image(), z)
        labels = self.check_contract(out, 48, 64)
        self.assertGreater(out['counts'][14], 0)
        self.assertEqual(labels[32, 7], 14)   # left arm (logit cols 2:8 -> px 3..12)
        self.assertEqual(labels[32, 40], 14)  # right arm, merged (px 36..45)
        self.assertEqual(labels[32, 24], 4)

    def test_large_frame_is_downscaled_to_768(self):
        out = self.run_parse(image(1536, 1024), logits({4: (8, 24, 8, 24)}))
        labels = self.check_contract(out, 512, 768)
        self.assertEqual(labels[384, 256], 4)

    def test_small_frame_not_upscaled(self):
        out = self.run_parse(image(20, 10), logits({4: (8, 24, 8, 24)}))
        self.check_contract(out, 10, 20)

    def test_deterministic(self):
        z = logits({4: (4, 28, 10, 22), 14: (6, 26, 2, 8), 15: (6, 26, 24, 30)})
        a = self.run_parse(image(), z)
        b = self.run_parse(image().copy(), z.copy())
        self.assertEqual(a, b)

    def test_broken_logits_raise(self):
        with mock.patch.object(cp, 'classify', return_value=np.zeros((N, 0, 0), np.float32)):
            with self.assertRaises(Exception):
                cp.parse(image())


class ClassifyTest(unittest.TestCase):
    def test_tta_mean_swaps_left_right_classes(self):
        const = np.broadcast_to(np.arange(N, dtype=np.float32)[:, None, None], (N, 4, 4)).copy()
        net = mock.Mock()
        net.get_inputs.return_value = [mock.Mock(name='inp')]
        net.get_inputs.return_value[0].name = 'pixel_values'
        net.run.side_effect = lambda _, feed: [const[None].copy()]
        with mock.patch.object(cp, 'network', return_value=net):
            out = cp.classify(image())
        self.assertEqual(net.run.call_count, 2)
        for call in net.run.call_args_list:
            x = call.args[1]['pixel_values']
            self.assertEqual(x.shape, (1, 3, 512, 512))
            self.assertEqual(x.dtype, np.float32)
        self.assertEqual(out.shape, (N, 4, 4))
        expect = np.arange(N, dtype=np.float32)
        for a, b in ((9, 10), (12, 13), (14, 15)):
            expect[a] = expect[b] = (a + b) / 2
        np.testing.assert_allclose(out[:, 0, 0], expect)

    def test_mirror_input_is_flipped(self):
        seen = []
        net = mock.Mock()
        net.get_inputs.return_value = [mock.Mock()]
        net.get_inputs.return_value[0].name = 'x'
        def run(_, feed):
            seen.append(feed['x'])
            return [np.zeros((1, N, 4, 4), np.float32)]
        net.run.side_effect = run
        img = image()
        img[:, :8] = 255  # asymmetric
        with mock.patch.object(cp, 'network', return_value=net):
            cp.classify(img)
        np.testing.assert_array_equal(seen[1], seen[0][:, :, :, ::-1])


class AttachTest(unittest.TestCase):
    def result(self):
        return {'clothParse': 'stale', 'vigilModel': {'models': ['Base']}}

    def test_attach_success(self):
        parsed = {'model': 'SegFormer-B2-clothes'}
        r = self.result()
        with mock.patch.object(cp, 'parse', return_value=parsed) as p:
            cp.attach(r, 'frame')
        p.assert_called_once_with('frame')
        self.assertIs(r['clothParse'], parsed)
        self.assertEqual(r['vigilModel']['models'], ['Base', 'SegFormer-B2-clothes'])
        self.assertNotIn('parseSkip', r['vigilModel'])

    def test_attach_failure_records_skip_and_drops_stale(self):
        r = self.result()
        with mock.patch.object(cp, 'parse', side_effect=RuntimeError('boom')):
            cp.attach(r, 'frame')
        self.assertNotIn('clothParse', r)
        self.assertEqual(r['vigilModel']['parseSkip'], 'RuntimeError')
        self.assertEqual(r['vigilModel']['models'], ['Base'])

    def test_attach_failure_when_weights_missing(self):
        r = self.result()
        with mock.patch.object(cp, 'classify', side_effect=FileNotFoundError('onnx')):
            cp.attach(r, image())
        self.assertNotIn('clothParse', r)
        self.assertEqual(r['vigilModel']['parseSkip'], 'FileNotFoundError')
        self.assertEqual(r['vigilModel']['models'], ['Base'])


if __name__ == '__main__':
    unittest.main()

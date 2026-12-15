import json
import unittest

import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'services/engine-api/pipeline/analysis'))
from garment_graph import build_graph


def region(conf, material='cloth', source='pose'):
    return {'confidence': conf, 'material': material, 'source': source}


BASE = {
    'zones': {'figure': {}, 'waist': {}, 'lapels': {}},
    'details': {'belt': 'knotted', 'hanging': 'viewer_right', 'frontLayers': 'overlap'},
    'relations': {'closure': 'wrap', 'waistTie': 'knot', 'pendantSide': 'right',
                  'sleeveBalance': 'even'},
    'regionAtlas': {'regions': {'outer': region(.6), 'inner': region(.4), 'belt': region(.5),
                                'accessories': region(.3, 'metal', 'contrast'),
                                'buttons': {'confidence': 0, 'source': 'unresolved'}}},
}


def variant(**changes):
    p = json.loads(json.dumps(BASE))
    for path, value in changes.items():
        section, key = path.split('__')
        p[section][key] = value
    return p


class GarmentGraphTest(unittest.TestCase):
    def test_shape_and_determinism(self):
        g = build_graph(BASE)
        self.assertEqual(g, build_graph(BASE))
        self.assertEqual(g['version'], 1)
        self.assertEqual(set(g['decisions']), {'closure', 'waistTie', 'pendantSide', 'sleeveBalance'})
        json.dumps(g)

    def test_unresolved_region_not_a_node(self):
        ids = {n['id'] for n in build_graph(BASE)['nodes']}
        self.assertNotIn('buttons', ids)

    def test_correlated_agreement_is_bounded(self):
        d = build_graph(BASE)['decisions']['waistTie']
        self.assertEqual(d['value'], 'knot')
        self.assertLess(d['confidence'], .85)  # not naive 1-(.3*.5)
        self.assertGreater(d['confidence'], build_graph(variant(details__belt=None))
                           ['decisions']['waistTie']['confidence'])

    def test_contradiction_penalized(self):
        g = build_graph(variant(details__hanging='viewer_left'))
        self.assertTrue(any('pendantSide' in c for c in g['conflicts']))
        self.assertLess(g['decisions']['pendantSide']['confidence'], .3)

    def test_missing_is_unknown(self):
        g = build_graph({})
        for d in g['decisions'].values():
            self.assertEqual((d['value'], d['confidence']), ('unknown', 0.0))
        self.assertEqual((g['nodes'], g['edges']), ([], []))

    def test_hidden_zone_penalized(self):
        hidden = variant(details__leftPose='hidden')
        self.assertLess(build_graph(hidden)['decisions']['sleeveBalance']['confidence'],
                        build_graph(BASE)['decisions']['sleeveBalance']['confidence'])
        p = variant()
        p['missingZones'] = ['waist']
        self.assertIn('hidden', build_graph(p)['decisions']['waistTie']['reason'])

    def test_edges_need_existing_nodes(self):
        rels = {(e['from'], e['to'], e['relation']) for e in build_graph(BASE)['edges']}
        self.assertIn(('outer', 'inner', 'overlaps'), rels)
        self.assertIn(('belt', 'accessories', 'suspends'), rels)
        self.assertNotIn(('buttons', 'outer', 'fastens'), rels)


    def test_flip_bias(self):
        p = variant()
        p['relations']['sleeveBalance']='left_long'
        p['mirrorRelations']={'sleeveBalance':'left_long'}
        self.assertEqual(build_graph(p)['decisions']['sleeveBalance']['value'],'unknown')
        p['sleeveEvidence']={'value':'right_long','support':.9}
        self.assertEqual(build_graph(p)['decisions']['sleeveBalance']['value'],'right_long')

    def test_no_stone_from_tie(self):
        g=build_graph(variant(details__ornament='none'))
        self.assertFalse(any(e['relation']=='suspends' for e in g['edges']))

class TestSleeves(unittest.TestCase):
    def test_contrast_and_flip(self):
        import numpy as np
        from sleeve_evidence import sleeves
        mask = np.zeros((500, 200), bool)
        mask[:, 40:160] = True
        image = np.zeros((500, 200, 3), np.uint8)
        self.assertEqual(sleeves(image, mask)["value"], "even")
        mask[260:340, 160:184] = True
        self.assertEqual(sleeves(image, mask), {})
        image[150:235, 40:60] = (100, 135, 173)
        result = sleeves(image, mask)
        self.assertEqual(result["value"], "right_long")
        self.assertAlmostEqual(result["shortHem"], .3, delta=.01)
        self.assertEqual(sleeves(image[:, ::-1], mask[:, ::-1])["value"], "left_long")
        self.assertEqual(sleeves(image, mask & False), {})


if __name__ == '__main__':
    unittest.main()

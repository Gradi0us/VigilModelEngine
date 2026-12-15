"""Offline unit tests for pose-clipped region evidence."""
import base64
import json
from pathlib import Path
import sys
import unittest

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'services/engine-api/pipeline/analysis'))
from region_atlas import atlas


class Regions(unittest.TestCase):
    def setUp(self):
        self.frame = np.zeros((400,200,3),np.uint8)
        self.mask = np.zeros((400,200),bool)
        self.mask[8:395,12:184] = True
        self.depth = np.full(self.mask.shape,.375,np.float32)
        self.pose = np.ones((17,3),np.float32)
        self.pose[[0,3,4,5,6,9,10,11,12],:2] = [
            [100,35],[81,32],[119,32],[55,72],[145,72],[35,180],[165,180],[60,192],[140,192]]
        self.hand = np.int32([[35,180]]+[[23+6*i,190+4*j] for i in range(5) for j in range(4)])

    def run_scan(self, details):
        data = atlas(self.frame,self.mask,self.pose,self.depth,details,
                     lambda *_: [(9,self.hand)])
        return json.loads(json.dumps(data))['regions']

    def test_clip_and_depth(self):
        data = self.run_scan({'outerMaterial':'satin','leftThumb':'bent','leftCover':'skin'})
        self.assertEqual(data['outer']['material'],'satin')
        self.assertEqual(data['leftThumb']['hint'],'bent')
        self.assertGreater(data['leftThumb']['confidence'],0)
        self.assertEqual(data['rightThumb']['confidence'],0)
        for item in data.values():
            if item['box'] is None:
                self.assertIsNone(item['depth'])
                continue
            x,y,w,h = item['box']
            bits = np.frombuffer(base64.b64decode(item['maskPng']),np.uint8)
            mask = cv2.imdecode(bits,0)>0
            self.assertEqual(mask.shape,(h,w))
            self.assertFalse((mask&~self.mask[y:y+h,x:x+w]).any())
            self.assertEqual(item['depth'],.375)

    def test_hidden(self):
        data = self.run_scan({'leftThumb':'hidden','frontLayers':'single','leftEar':'covered'})
        for key in ['leftThumb','leftEar','inner','buttons','motif']:
            self.assertIsNone(data[key]['maskPng'])
        self.assertIsNotNone(data['leftIndex']['maskPng'])


if __name__=='__main__':
    unittest.main()

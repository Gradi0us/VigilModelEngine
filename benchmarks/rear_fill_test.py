import sys
from pathlib import Path
from unittest.mock import patch
import unittest
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'services/engine-api/pipeline/analysis'))
import rear_fill

class TestFill(unittest.TestCase):
    def test_scale_and_lock(self):
        image = np.full((512,512,4), 104, np.uint8)
        image[:,252:260,3] = 0
        with patch.object(rear_fill,'session') as mock:
            mock.return_value.run.return_value = [np.full((1,3,512,512),121.5,np.float32)]
            rgb = np.frombuffer(rear_fill.repair(image.tobytes()),np.uint8).reshape(512,512,3)
            self.assertTrue((rgb[image[:,:,3]!=0]==104).all())
            self.assertTrue((rgb[image[:,:,3]==0]==122).all())
        image[:,:,3] = 0
        with self.assertRaises(ValueError):
            rear_fill.repair(image.tobytes())

if __name__ == '__main__':
    unittest.main()

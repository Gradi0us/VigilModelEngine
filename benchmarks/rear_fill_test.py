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
        with patch.object(rear_fill,'MI_PATH') as path, patch.object(rear_fill,'session') as mock:
            path.is_file.return_value=False
            mock.return_value.run.return_value = [np.full((1,3,512,512),121.5,np.float32)]
            rgb = np.frombuffer(rear_fill.repair(image.tobytes()),np.uint8).reshape(512,512,3)
            self.assertTrue((rgb[image[:,:,3]!=0]==104).all())
            self.assertTrue((rgb[image[:,:,3]==0]==122).all())
        image[:,:,3] = 0
        with self.assertRaises(ValueError):
            rear_fill.repair(image.tobytes())

    def test_choose_by_probe_and_lock(self):
        image=np.full((512,512,4),104,np.uint8)
        image[:,220:292,3]=0
        with patch.object(rear_fill,'MI_PATH') as path, patch.object(rear_fill,'session') as first, patch.object(rear_fill,'second_model') as second:
            path.is_file.return_value=True
            first.return_value.run.return_value=[np.full((1,3,512,512),115,np.float32)]
            for value,model in [(106,'MI-GAN'),(139,'LaMa')]:
                second.return_value.run.return_value=[np.full((1,3,512,512),value,np.uint8)]
                raw,selected=rear_fill.restore(image.tobytes())
                self.assertEqual(selected,model)
                out=np.frombuffer(raw,np.uint8).reshape(512,512,3)
                self.assertTrue((out[image[:,:,3]!=0]==104).all())
                self.assertEqual(out[0,230,0],min(115,value))

if __name__ == '__main__':
    unittest.main()

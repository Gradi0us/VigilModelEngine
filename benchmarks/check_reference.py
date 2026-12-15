"""Regression gate for the studio fixture only, after rendering and measurement."""
import json
from pathlib import Path
import sys


def validate(folder):
    def read(name):
        return json.loads((folder / name).read_text(encoding='utf8'))

    scores = read('silhouette.json')['results']
    old, new = scores['Xianxia-V55'], scores['Xianxia-V56']
    for region in ['body', 'head', 'upper', 'skirt', 'foot']:
        assert new[region]['iou'] >= old[region]['iou'], region
        print(region, old[region]['meanOuterEdgeErrorPx'], new[region]['meanOuterEdgeErrorPx'])
    assert new['body']['meanOuterEdgeErrorPx'] < old['body']['meanOuterEdgeErrorPx']
    colors = read('color.json')
    for name in ['face', 'hair', 'tunic', 'skirt', 'boots', 'all']:
        region = colors[name]
        assert region['pixels'] > 500, name
        assert region['v5.6']['rgbMAE'] < region['v5.5']['rgbMAE'], name
    geometry = read('qa/geometry.json')
    assert geometry['gapSamples'] >= 100 and geometry['belowLining'] == 0
    assert geometry['overDouble'] == 0 and len(geometry['frames']) >= 40
    print('PASS studio reference comparison')


if __name__ == '__main__':
    validate(Path(sys.argv[1]))

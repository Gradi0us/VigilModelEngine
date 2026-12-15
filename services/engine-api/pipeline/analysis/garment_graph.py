"""Offline deterministic garment relationship graph (stdlib only).

Combines the Gemma `relations` pass with earlier `details` votes. Both come from
the same model on the same photo, so agreement is discounted as correlated
evidence. Sides are viewer (screen) coordinates.
"""
RELATIONS = {
    'closure': ('wrap', 'open', 'closed'),
    'waistTie': ('knot', 'buckle', 'none'),
    'pendantSide': ('left', 'right', 'both', 'none'),
    'sleeveBalance': ('left_long', 'right_long', 'even'),
}
# detail value -> relation value (supporting, correlated evidence)
DETAIL_MAP = {
    'waistTie': ('belt', {'knotted': 'knot', 'buckle': 'buckle', 'plain': 'none'}),
    'pendantSide': ('hanging', {'viewer_left': 'left', 'viewer_right': 'right',
                                'both': 'both', 'none': 'none'}),
    'closure': ('frontLayers', {'overlap': 'wrap', 'double': 'wrap'}),
}
ZONE = {'closure': 'lapels', 'waistTie': 'waist', 'pendantSide': 'waist',
        'sleeveBalance': 'figure'}
PRIMARY, SUPPORT, CORRELATION = .7, .5, .6  # CORRELATION: share of support that is redundant
EDGES = (  # (decision, accepted values, from, to, relation)
    ('closure', ('wrap',), 'outer', 'inner', 'overlaps'),
    ('closure', ('closed',), 'buttons', 'outer', 'fastens'),
    ('waistTie', ('knot', 'buckle'), 'belt', 'outer', 'cinches'),
    ('pendantSide', ('left', 'right', 'both'), 'belt', 'accessories', 'suspends'),
)


def _get(obj, key, default=None):
    value = obj.get(key) if isinstance(obj, dict) else None
    return default if value is None else value


def _hidden(profile, key, details):
    zone = ZONE[key]
    zones = _get(profile, 'zones', {})
    if zone in _get(profile, 'missingZones', []) or (zones and zone not in zones):
        return True
    if key == 'sleeveBalance':
        return 'hidden' in (details.get('leftPose'), details.get('rightPose'))
    return False


def _decide(key, profile, details, relations, conflicts):
    raw = relations.get(key)
    primary = raw if raw in RELATIONS[key] else None
    support = None
    if key in DETAIL_MAP:
        field, mapping = DETAIL_MAP[key]
        support = mapping.get(details.get(field))
    hidden = _hidden(profile, key, details)
    if primary is None and support is None:
        why = 'hidden zone' if hidden else ('reported unknown' if raw == 'unknown' else 'no evidence')
        return {'value': 'unknown', 'confidence': 0.0, 'reason': why}
    if primary and support and primary != support:
        conflicts.append(f'{key}: relations={primary} vs details={support}')
        value, conf, reason = primary, PRIMARY * .4, 'contradictory evidence'
    elif primary and support:
        # correlated sources: only the independent share of support adds belief
        conf = 1 - (1 - PRIMARY) * (1 - SUPPORT * (1 - CORRELATION))
        value, reason = primary, 'relations agree with details (correlated)'
    elif primary:
        value, conf, reason = primary, PRIMARY * .85, 'relations only'
    else:
        value, conf, reason = support, SUPPORT * .8, 'details only'
    if hidden:
        conf *= .5
        reason += '; zone hidden'
    return {'value': value, 'confidence': round(conf, 3), 'reason': reason}


def build_graph(profile):
    profile = profile if isinstance(profile, dict) else {}
    details = _get(profile, 'details', {})
    relations = _get(profile, 'relations', {})
    regions = _get(_get(profile, 'regionAtlas', {}), 'regions', {})
    nodes = []
    for name in sorted(regions):
        r = regions[name] if isinstance(regions[name], dict) else {}
        conf = float(_get(r, 'confidence', 0) or 0)
        if conf <= 0 or r.get('source') == 'unresolved':
            continue  # never fabricate nodes without a resolved mask
        nodes.append({'id': name, 'confidence': round(conf, 3),
                      'source': _get(r, 'source', 'unknown'), 'material': _get(r, 'material', 'unknown')})
    conflicts = []
    decisions = {k: _decide(k, profile, details, relations, conflicts) for k in RELATIONS}
    if decisions['closure']['value'] == 'wrap' and details.get('frontLayers') == 'single':
        conflicts.append('closure: wrap vs frontLayers=single')
        decisions['closure']['confidence'] = round(decisions['closure']['confidence'] * .5, 3)
    mirror = _get(profile, 'mirrorRelations', {})
    reverse = {'left':'right','right':'left','left_long':'right_long','right_long':'left_long'}
    for key, d in decisions.items():
        check = mirror.get(key)
        if not check:
            continue
        if check == 'unknown':
            d['confidence'] = round(d['confidence']*.7,3)
            d['reason'] += '; mirror uncertain'
        elif d['value'] != reverse.get(check,check):
            conflicts.append(f'{key}: inconsistent after horizontal flip')
            d.update(value='unknown',confidence=0.,reason='mirror mismatch')
    cue = profile.get('sleeveEvidence') or {}
    if cue.get('value') in RELATIONS['sleeveBalance'] and cue.get('support',0) >= .75:
        d = decisions['sleeveBalance']
        if d['value'] not in ('unknown',cue['value']):
            conflicts.append('sleeveBalance: contour disagrees with classifier')
        d.update(value=cue['value'], confidence=round(.55+.32*cue['support'],3),
                 reason='foreground and forearm checks')
    if details.get('ornament') == 'none' and decisions['pendantSide']['value'] in ('left','right','both'):
        conflicts.append('pendantSide: hanging fabric or jewellery uncertain')
        decisions['pendantSide'].update(value='unknown', confidence=0.,reason='no hard ornament confirmed')
    byid = {n['id']: n for n in nodes}
    edges = []
    for key, values, src, dst, rel in EDGES:
        d = decisions[key]
        if d['confidence'] >= .55 and d['value'] in values and src in byid and dst in byid:
            conf = min(d['confidence'], byid[src]['confidence'], byid[dst]['confidence'])
            edges.append({'from': src, 'to': dst, 'relation': rel, 'confidence': round(conf, 3)})
    return {'version': 1, 'nodes': nodes, 'edges': edges,
            'decisions': decisions, 'conflicts': conflicts}

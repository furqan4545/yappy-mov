"""Teaches hear.py which sounds a person calls the same, and measures how well it knows. Not part of the app: run it here, once, after a
change to hear.py or with a new earshot.

    export PYTHONPATH=<folder with earshot/ in it>    # the clean one, see SOURCE.md: ~/.yapperboard/ear/earshot-7a7f7c5 for example
    export EARSHOT_HOME=<folder with hf/ in it>       # it never downloads anything: without the models it stops
    P=<a Python that has everything in requirements-listens.txt>
    $P calibrate.py render WORK         # each short sound of the catalogue, four takes (a minute)
    $P calibrate.py teach WORK          # layers whose truth is known, then alike.npz (ten minutes, most of it the listening model)
    $P calibrate.py measure WORK        # the numbers in README.md: without the listening model (`plain` behind it: only that, a minute and a half)
                                        # and with it (`model`, seven minutes)
    $P calibrate.py feels WORK          # what each mood sounds like, measured on the music of the kit: feels.npz (a minute)
    $P calibrate.py shorter             # how the music library is made smaller for the app: shorter.i8. After every change of library.json (a second)

The catalogue's families are split: four fifths are for learning, the rest for measuring. The 18 sounds of kit/stage/sounds are never learned from.
"""
import functools
import glob
import hashlib
import json
import os
import sys
import time
from multiprocessing import Pool

import numpy as np

# Before anything of earshot is loaded, also in the processes that are started from here: nothing is fetched by accident.
os.environ.update(EARSHOT_OFFLINE='1', HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1')
os.environ.setdefault('EARSHOT_THREADS', '2')

import hear  # noqa: E402

SR = hear.SR
KIT = os.path.join(hear.HERE, '..', 'kit', 'stage', 'sounds')
WORK = os.path.abspath(sys.argv[2]) if len(sys.argv) > 2 else '.'
# Forty that nobody would mix up, chosen by reading the names.
FAR = '''paper/rip door/shut glass/cheers coins/handful keys/bunch dog/bark cat/meow camera/shutter whoosh/heavy bell/desk note/marimba zipper/jacket water/drop
splash/big typewriter/key laugh/person cough/person heart/beat car_horn/honk bicycle_bell/ring cork/bottle match/strike stapler/desk boom/deep egg/crack
crow/caw frog/croak whip/crack knock/wood page/turn laser/pulse glitch/data snare/tight riser/tone elevator/ding toy/squeak spray_can/spray anvil/strike spoon/stir cow/moo'''.split()
BEDS = 'rain/window cafe/busy wind/trees fire/camp city/street waves/sand night/crickets room_tone/quiet drone/dark stream/brook'.split()


# ------------------------------------------------------------------------------------------------------------ the material
def _render(ask):
    from earshot.make import make
    i, seed, dur = ask
    f = os.path.join(WORK, 'beds' if dur else 'takes', f"{i.replace('/', '__')}.{seed}.wav")
    if os.path.exists(f):
        return True
    t = make(sound=i, out=f, seed=seed, bits=16, dur=dur)['takes'][0]
    if not dur and (t.get('loop') or t['dur_s'] > 6):
        os.remove(f)
        return False
    return True


def render():
    from earshot.sounds import registry
    for d in ('takes', 'beds'):
        os.makedirs(os.path.join(WORK, d), exist_ok=True)
    ids = registry.ids()
    with Pool(3) as p:
        short = [i for i, ok in zip(ids, p.map(_render, [(i, 0, None) for i in ids], chunksize=8)) if ok]
        p.map(_render, [(i, s, None) for i in short for s in (1, 2, 3)] + [(b, 0, 16.0) for b in BEDS], chunksize=8)
    print(len(short), 'short sounds,', len(BEDS), 'beds')


@functools.lru_cache(maxsize=4000)
def sound(f):
    return hear.read(f)


def takes():
    out = {}
    for f in sorted(glob.glob(os.path.join(WORK, 'takes', '*.wav'))):
        out.setdefault(os.path.basename(f).rsplit('.', 2)[0].replace('__', '/'), []).append(f)
    return out


def kit():
    """(file, what it is): the tile at three pitches is one sound, and so is the tick"""
    return [(os.path.join(KIT, s['file']), s['name'][:3] if s['name'][:3] in ('pop', 'tic') else s['name']) for s in json.load(open(os.path.join(KIT, 'sounds.json')))['sounds']]


def is_for(design):
    h = int(hashlib.md5(design.split('/')[0].encode()).hexdigest(), 16) % 100
    return 'learn' if h < 82 else 'measure'


def lay(items, seconds, r, bed=None, bed_db=-20, wide=0.0):
    """Lays (file, time, what) out as a film would: each as loud as it happens to be, up to 3 % higher or lower, left or right."""
    out, truth = np.zeros((int(seconds * SR), 2), 'f4'), []
    for f, at, what in items:
        x = sound(f)
        x = x / (np.abs(x).max() + 1e-9) * .126
        p = 1 + r.uniform(-.03, .03) if r.random() >= wide else 2 ** (r.uniform(-4, 4) / 12)
        t = np.arange(int(len(x) / p)) * p
        i = np.minimum(t.astype(int), len(x) - 2)
        x = x[i] * (1 - (t - i)[:, None].astype('f4')) + x[i + 1] * (t - i)[:, None].astype('f4')
        side = r.uniform(-1, 1)
        x = x * 10 ** (r.uniform(-10, 4) / 20) * np.array([1 - max(0, side) * .28, 1 + min(0, side) * .28], 'f4')
        a = int(at * SR)
        n = min(len(x), len(out) - a)
        out[a:a + n] += x[:n]
        e = np.abs(x).max(1)[:len(x) // 48 * 48].reshape(-1, 48).max(1)
        truth.append({'from': at, 'at': at + int(np.argmax(e >= .1 * e.max())) / 1000, 'to': at + len(x) / SR, 'peak': at + int(np.argmax(e)) / 1000, 'what': what, 'file': os.path.basename(f)})
    if bed:
        b = np.tile(sound(bed), (int(np.ceil(seconds / 16)), 1))[:len(out)]
        out[:len(b)] += b / np.sqrt((b ** 2).mean()) * 10 ** (bed_db / 20) * .126
    return out, sorted(truth, key=lambda t: t['at'])


def layer(kind, seed):
    """a layer of about 70 sounds: from the learning part, the measuring part, the kit, or the forty that are far apart"""
    r = np.random.default_rng(seed * 7 + sum(map(ord, kind)))
    D = takes()
    if kind == 'kit':
        some = kit() * 4
    elif kind == 'far':
        some = [(D[d][r.integers(len(D[d]))], d) for d in FAR + list(r.choice(FAR, 30, replace=False))]
    else:
        some = [(D[d][r.integers(len(D[d]))], d) for d in np.repeat(r.choice([d for d in D if is_for(d) == kind], 18, replace=False), 4)]
    r.shuffle(some)
    gap, t, items = (.25, .5, .9, 1.6)[seed % 4], .3, []
    for f, what in some:
        items.append((str(f), t, str(what)))
        t += gap * r.uniform(.6, 1.5)
    bed = os.path.join(WORK, 'beds', BEDS[r.integers(len(BEDS))].replace('/', '__') + '.0.wav') if seed % 8 >= 4 else None
    x, truth = lay(items, t + 2, r, bed, r.uniform(-28, -16), .25 if kind == 'learn' else 0)
    return x, truth, gap, bool(bed)


def match(ks, truth):
    """which moment is which sound: {moment: truth}"""
    out = {}
    for q in truth:
        near = [(abs(k * .005 - q['at']), n) for n, k in enumerate(ks) if n not in out and q['from'] - .02 < k * .005 < q['at'] + .06]
        if near:
            out[min(near)[1]] = q
    return out


# ------------------------------------------------------------------------------------------------------------ learning
def _embed(x, ks, room, who):
    from earshot.models import clap
    return clap.get().embed_audio([hear.excerpt(x, ks[w], room[w]) for w in who])


def _taught_by(ask):
    kind, seed = ask
    x, truth, gap, bed = layer(kind, seed)
    P = hear.picture(x)
    ks, _ = hear.moments(P)
    who = match(ks, truth)
    of = np.array(sorted(who))
    D = hear.describe(P, ks)
    I, J = hear.all_pairs(len(of))
    X = hear.features(D, of[I], of[J])
    E = _embed(x, ks, D[3], of)
    what = [who[k]['what'] for k in of]
    y = np.array([1 if what[i] == what[j] else 0 for i, j in zip(I, J)])
    return X.astype('f2'), (E[I] * E[J]).sum(1), y, [(what[i], what[j]) for i, j in zip(I, J)]


def teach(layers=100):
    import torch
    from earshot import config
    t = time.time()
    with Pool(3) as p:
        R = p.map(_taught_by, [('learn', s) for s in range(layers)], chunksize=1)
    X, cos, y = np.concatenate([r[0] for r in R]).astype('f4'), np.concatenate([r[1] for r in R]), np.concatenate([r[2] for r in R])
    # Two designs that the listening model finds much alike may well be the same to a person: nothing is learned from those.
    with np.load(os.path.join(config.DATA_DIR, 'sounds_atlas.npz')) as z:
        V = dict(zip(z['ids'], z['vecs'].astype('f4')))
    sure = np.array([a == b or V[a] @ V[b] < .7 for r in R for a, b in r[3]])
    X, cos, y = X[sure], cos[sure].astype('f4'), y[sure]
    print(f'{len(y)} pairs, {y.sum()} of them the same, {time.time() - t:.0f} s', flush=True)
    out = {}
    for name, x in (('plain_', X), ('clap_', np.concatenate([X, cos[:, None] * 5, np.maximum(cos[:, None] - .6, 0) * 10], 1))):
        torch.manual_seed(0)
        mean, spread = x.mean(0), x.std(0) + .05
        a, b = torch.tensor((x - mean) / spread), torch.tensor(y, dtype=torch.float32)
        net = torch.nn.Sequential(torch.nn.Linear(a.shape[1], 32), torch.nn.ReLU(), torch.nn.Dropout(.2), torch.nn.Linear(32, 1))
        opt = torch.optim.AdamW(net.parameters(), 2e-3, weight_decay=1e-2)
        for _ in range(12):
            for i in torch.randperm(len(a)).split(2048):
                loss = torch.nn.functional.binary_cross_entropy_with_logits(net(a[i])[:, 0], b[i], weight=1 + 5 * b[i])
                opt.zero_grad()
                loss.backward()
                opt.step()
        first, last = net[0], net[3]
        out.update({name + k: v.astype('f2') for k, v in {'mean': mean, 'spread': spread, 'a': first.weight.detach().numpy().T, 'b': first.bias.detach().numpy(),
                                                          'c': last.weight.detach().numpy()[0], 'd': last.bias.detach().numpy()}.items()})
        print(name, 'done', f'{time.time() - t:.0f} s', flush=True)
    np.savez_compressed(os.path.join(hear.HERE, 'alike.npz'), **out)


# ------------------------------------------------------------------------------------------------------------ moods
# Three sentences for each mood, about things one can hear. The same ones as in dev/ear/music.py, which describes the pieces of the library.
FEELS = {
    'sad': ['sad and melancholic music', 'a slow lonely piano in a minor key', 'mournful strings, music for a loss'],
    'calm': ['calm and relaxing music', 'peaceful ambient music', 'quiet music for meditation'],
    'hopeful': ['uplifting and hopeful music', 'inspiring music that slowly builds', 'optimistic music for a new beginning'],
    'happy': ['happy cheerful music', 'bright upbeat music for a sunny day', 'joyful light-hearted music'],
    'excited': ['energetic and driving music', 'epic trailer music with big drums', 'fast exciting music for sport'],
    'romantic': ['romantic music', 'tender music for two people in love', 'a warm slow dance'],
    'tense': ['dark and tense music', 'suspenseful music for a thriller', 'scary music from a horror film'],
    'angry': ['aggressive angry music', 'furious battle music with pounding drums', 'heavy distorted guitars'],
    'funny': ['playful and quirky music', 'silly music for a cartoon', 'comedy music with a tuba and plucked strings'],
}


def pieces():
    """(file, the mood somebody gave it): sixteen pieces of kit/music and two of kit/stage/sounds"""
    m = os.path.join(KIT, '..', '..', 'music')
    out = [(os.path.join(m, t['file']), 'excited' if t['mood'] == 'epic' else t['mood']) for t in json.load(open(os.path.join(m, 'manifest.json')))['tracks']]
    return out + [(os.path.join(KIT, t['file']), t['moods'][0]) for t in json.load(open(os.path.join(KIT, 'sounds.json')))['music']]


def feels():
    from earshot import vocab
    from earshot.models import clap
    import music
    c, say = clap.get(), vocab.load_vocab()['templates']
    words = np.stack([np.mean([c.embed_text([t.format(q) for q in FEELS[m]]).mean(0) for t in say], 0) for m in music.MOODS])
    all_, near = pieces(), []
    for f, _ in all_:
        n = c.embed_audio(music.windows(hear.read(f))) @ words.T
        near.append((n - n.mean(1, keepdims=True)).mean(0))
    near = np.array(near)

    def right(z, mood, most):
        return mood in [music.MOODS[i] for i in np.argsort(-z)[:most]]
    whole = [(near[i] - near.mean(0)) / near.std(0) for i in range(len(all_))]
    # The same, but nothing about a piece was known when it was judged. (Two of them are the same music twice: both are left out.)
    name = [os.path.basename(f).replace('happy-', '').replace('-96', '')[:9] for f, _ in all_]
    others = [[k for k in range(len(all_)) if name[k] != name[i]] for i in range(len(all_))]
    alone = [(near[i] - near[o].mean(0)) / near[o].std(0) for i, o in enumerate(others)]
    for title, z in (('as it is used', whole), ('each one judged by the others', alone)):
        print(f'{title}: the right mood is first {sum(right(v, m, 1) for v, (_, m) in zip(z, all_))} times, among the first two {sum(right(v, m, 2) for v, (_, m) in zip(z, all_))} times, of {len(all_)}')
    for (f, m), v in zip(all_, whole):
        print(f'  {os.path.basename(f):36} {m:9} heard as', ', '.join(f'{music.MOODS[i]} {v[i]:.1f}' for i in np.argsort(-v)[:3]))
    np.savez_compressed(os.path.join(hear.HERE, 'feels.npz'), words=words.astype('f4'), mean=near.mean(0).astype('f4'), spread=near.std(0).astype('f4'))


def shorter(numbers=96):
    """The directions in which the windows of the library differ most. What is left out of them is 2 % and hardly ever another piece."""
    import music
    heard = np.concatenate([t['heard'] for t in music.library(os.path.join(KIT, '..', '..', 'music', 'library.json'))])
    V = np.linalg.svd(heard, full_matrices=False)[2][:numbers]
    np.round(V / np.abs(V).max(1, keepdims=True) * 127).astype(np.int8).tofile(os.path.join(hear.HERE, 'shorter.i8'))


# ------------------------------------------------------------------------------------------------------------ measuring
def _clap(on):
    if not on:
        return None
    from earshot.models import clap
    return clap.get().embed_audio


def judged(x, truth, clap):
    """(sounds that come back, how many of those were found, pairs that were called the same and are not, which)"""
    groups, sounds, _ = hear.repeats(x, clap)
    comes_back = [q for q in truth if sum(o['what'] == q['what'] for o in truth) > 1]
    found, wrong = set(), []
    for g in groups:
        of = []
        # As the studio does it (sound/listen.ts): a moment belongs to the sound that is nearest with its beginning or its loudest moment.
        for t in g['times']:
            near = [q for q in truth if q['from'] - .25 <= t <= q['to'] + .15]
            if near:
                of.append(min(near, key=lambda q: min(abs(t - q['peak']), abs(t - q['at']))))
        of = list({id(q): q for q in of}.values())
        for i, q in enumerate(of):
            for o in of[:i]:
                if o['what'] == q['what'] and o is not q:
                    found.update((id(o), id(q)))
                elif o is not q:
                    wrong.append(tuple(sorted((o['what'], q['what']))))
    return len(comes_back), sum(id(q) in found for q in comes_back), wrong, sounds, groups


def _one(ask):
    kind, seed, clap = ask
    if kind in ('kit', 'measure', 'learn', 'far'):
        x, truth, gap, bed = layer(kind, seed)
        name = f'{gap} s apart' + (', in a place' if bed else '')
    else:
        r, D, bed = np.random.default_rng(seed), takes(), None
        if kind == 'takes':        # three takes of twelve designs, in any order
            what = [(f, d) for d in r.choice([d for d in D if is_for(d) == 'measure' and len(D[d]) > 2], 12, replace=False) for f in D[d][:3]]
            r.shuffle(what)
            name, gap = 'three takes of the same design', 1.5
        elif kind == 'rip':
            what = [(f, 'paper/rip') for f in D['paper/rip'][:3]] + [(D[d][0], d) for d in FAR[1:12]]
            r.shuffle(what)
            name, gap = 'paper/rip, takes 0, 1 and 2', 1.5
        elif kind == 'forty':
            what = [(D[d][seed % len(D[d])], d) for d in FAR]
            r.shuffle(what)
            name, gap = 'forty different ones', 1.5
        elif kind == 'near':
            f, d = kit()[seed % 18]
            what, name, gap = [(f, d)] * 2, 'the same twice, 0.5 s apart', .5
        else:                       # a few sounds of the kit over a place
            what = kit() * 2
            r.shuffle(what)
            bed = os.path.join(WORK, 'beds', kind.replace('/', '__') + '.0.wav')
            name, gap = 'over a place', 1.2
            kind = 'place'
        items, at = [], .5
        for f, d in what:
            items.append((str(f), at, str(d)))
            at += gap if gap < 1.5 else max(gap, len(sound(str(f))) / SR + .3)       # one after the other, unless it says otherwise
        x, truth = lay(items, at + 2, r, bed, -22)
    t = time.time()
    back, found, wrong, sounds, groups = judged(x, truth, _clap(clap))
    return kind, name, back, found, wrong, len(truth), sounds, time.time() - t, len(x) / SR


def _alone(ask):
    """nothing but a place that goes on, for 40 seconds"""
    b, clap = ask
    x = np.tile(sound(os.path.join(WORK, 'beds', b.replace('/', '__') + '.0.wav')), (3, 1))[:40 * SR] * .1
    groups, sounds, _ = hear.repeats(x, _clap(clap))
    return b, len(groups), sounds


def measure():
    for clap in {'plain': (False,), 'model': (True,)}.get(sys.argv[-1], (False, True)):
        print('\nWITH THE LISTENING MODEL' if clap else 'WITHOUT ANY MODEL')
        asks = [(k, s, clap) for k, n in (('kit', 16), ('measure', 24), ('far', 16), ('takes', 8), ('rip', 6), ('forty', 8), ('near', 18)) for s in range(n)] + [(b, s, clap) for b in BEDS for s in range(2)]
        with Pool(3) as p:
            R = p.map(_one, asks, chunksize=2)
            alone = p.map(_alone, [(b, clap) for b in BEDS])
        rows = {}
        for kind, name, back, found, wrong, laid, sounds, took, long in R:
            q = rows.setdefault((kind, name), [0, 0, [], 0, 0, 0, 0, 0])
            for i, v in enumerate((back, found, wrong, laid, sounds, took, long, 1)):
                q[i] = q[i] + v
        for (kind, name), (back, found, wrong, laid, sounds, took, long, n) in sorted(rows.items()):
            most = sorted({w: wrong.count(w) for w in wrong}.items(), key=lambda w: -w[1])[:3]
            print(f'{kind:12} {name:34} found {found:4} of {back:4}' + (f' ({100 * found / back:3.0f} %)' if back else ' ' * 8) + f'  wrong pairs {len(wrong) / n:5.1f} a layer, {laid} laid, {sounds} heard, {60 * took / long:.1f} s a minute',
                  ', '.join(f'{a} = {b} {c}x' for (a, b), c in most))
        print('places alone (name, repeats, sounds):', *alone)


if __name__ == '__main__':
    {'render': render, 'teach': teach, 'measure': measure, 'feels': feels, 'shorter': shorter}[sys.argv[1]]()

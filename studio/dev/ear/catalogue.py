"""Makes studio/kit/ear/catalogue.json: every sound of earshot that is good enough for a film, rendered, measured and
listened to. See README.md for how to run it.

    make    three takes of each design, as files, and what can be measured in them
    hear    what the two listening models say about every take
    write   sorts out what is bad, finds what sounds alike, feelings and moods, writes the catalogue
    all     the three, one after the other
    look    the groups that sound alike, and pairs near the limit, to judge the limit by
    find    the sounds that fit some words
"""
import argparse
import os
import sys

import numpy as np

import common

common.ready()
TAKES = os.path.join(common.WORK, 'takes')
SEEDS = (0, 1, 2)


def name(id):
    return os.path.join(TAKES, id.replace('/', '__'))


def designs():
    from earshot.sounds import registry
    return registry.load()


# ------------------------------------------------------------------------------------------------------------ make
def make(args):
    import soundfile
    from earshot.make import take
    import sounds
    os.makedirs(TAKES, exist_ok=True)

    def do(ids):
        for id in ids:
            rows, shapes = [], []
            for seed in SEEDS:
                y, meta = take(id, seed, {})
                y = np.asarray(y, float)
                y = np.stack([y, y], 1) if y.ndim == 1 else y
                m, s = sounds.measure(y)
                m.update(seconds=round(len(y) / sounds.SR, 3), lufs=meta['lufs_max'], peak_db=meta['peak_dbfs'], wrong=[w['code'] for w in meta['checks']['warnings']], member=(meta.get('member') or {}).get('n'))
                rows.append(m)
                shapes.append(s)
                soundfile.write(f'{name(id)}.{seed}.flac', np.clip(y, -1, 1), sounds.SR, subtype='PCM_16')
            np.savez_compressed(name(id) + '.shape.npz', shape=np.stack(shapes))
            common.write(name(id) + '.json', rows)
    common.piece(list(designs()), lambda id: os.path.exists(name(id) + '.json'), args.part, args.seconds, do)


# ------------------------------------------------------------------------------------------------------------ hear
def spaced(x):
    """A short sound once a second: the model repeats what is shorter than 10 s, and a click repeated at once is a buzz."""
    return np.pad(x, (0, max(0, 48000 - len(x))))


def hear(args):
    import soundfile
    from earshot import realness
    from earshot.models import ast, clap

    def do(ids):
        xs = [soundfile.read(f'{name(id)}.{seed}.flac', dtype='float32')[0].mean(1) for id in ids for seed in SEEDS]
        C = clap.get().embed_audio([spaced(x) for x in xs], batch=8)
        T = ast.get().probs(xs, batch=8)
        real = [r['p_real'] if r else np.nan for r in realness.score_clips([x[:6 * 48000] for x in xs])]
        for i, id in enumerate(ids):
            np.savez_compressed(name(id) + '.heard.tmp.npz', clap=C[3 * i:3 * i + 3], tags=T[3 * i:3 * i + 3].astype(np.float16), real=np.array(real[3 * i:3 * i + 3], np.float32))
            os.replace(name(id) + '.heard.tmp.npz', name(id) + '.heard.npz')
    common.piece(list(designs()), lambda id: os.path.exists(name(id) + '.heard.npz'), args.part, args.seconds, do, batch=4)


# ----------------------------------------------------------------------------------------------------------- write
# A voice that is not the person's own is confusing under their words, and a scream or a crying child is not a decoration.
VOICES = {'scream/person', 'baby/cry', 'laugh/person', 'gasp/breath', 'cough/person', 'sneeze/person', 'yawn/person', 'sigh/person', 'snore/person', 'burp/person', 'hiccup/person', 'breath/pant', 'kiss/lips'}
LONGEST, SHORTEST = 8.6, 0.02          # s a single sound is heard. A place may be as long as it likes: it goes on for as long as it is needed
ENOUGH = 8                             # so many of a group that sounds alike are kept, when they are not things one sees
GOOD = 0.5                             # what is worse than this is left out

LIKE = {   # what each feeling and mood sounds like, in things one can hear
    'energy': (['a powerful explosive hit', 'a fast energetic whoosh', 'loud drums', 'an engine roaring', 'a crowd cheering'], ['a very quiet soft tap', 'a gentle breath of air', 'a calm quiet room', 'a soft slow note']),
    'bright': (['a bright sparkling sound', 'a high glassy ting', 'a crisp hiss of air'], ['a dark muffled sound', 'a deep low rumble', 'a dull thud']),
    'tense': (['a tense suspenseful sound from a thriller', 'a dark threatening drone', 'an alarm', 'a creaking door in a horror film', 'a gunshot', 'a harsh ugly noise'], ['a friendly cheerful sound', 'a relaxing pleasant sound', 'a cosy sound', 'a soft pop']),
    'warm': (['a warm soft sound', 'a crackling fireplace', 'a mellow wooden note', 'a felt piano', 'a cosy kitchen'], ['a cold metallic sound', 'a harsh digital noise', 'an icy wind', 'a siren']),
}
MOOD_LIKE = {
    'sad': ['rain on a window on a lonely evening', 'a distant church bell at a funeral', 'a single soft piano note in an empty room', 'wind in an empty place', 'a low tone sinking away', 'a puppy whimpering'],
    'calm': ['gentle waves on a beach', 'a quiet stream', 'birds singing softly in the morning', 'a singing bowl', 'a soft breath of air', 'a page of a book turned slowly'],
    'hopeful': ['a soft rising shimmer', 'birds singing at sunrise', 'gentle rising notes', 'a warm chord opening up', 'a light swell of air rising', 'a harp running upwards', 'a bright chime opening up'],
    'happy': ['applause', 'a champagne cork popping', 'glasses clinking in a toast', 'cheerful little bells', 'a bright playful pop', 'a bicycle bell', 'notes jumping up'],
    'excited': ['a crowd cheering', 'a big cinematic hit', 'a fast powerful whoosh', 'a drum roll growing to a peak', 'a rocket launch', 'an engine starting', 'a riser building up'],
    'romantic': ['a crackling fireplace', 'a soft harp note', 'a slow warm piano chord', 'wine glasses touching softly', 'a heart beating softly', 'a match lighting a candle', 'waves at night'],
    'tense': ['a dark low drone', 'a clock ticking in a silent room', 'a door creaking slowly', 'a heartbeat in the dark', 'a riser building tension', 'distant thunder', 'a siren'],
    'angry': ['a door slammed hard', 'glass smashed on the floor', 'a heavy punch', 'a wild animal growling', 'an explosion', 'metal crashing', 'a buzzer saying no'],
    'funny': ['a springy boing', 'a squeaky toy', 'a duck quacking', 'a record scratch', 'a pop made with the lips', 'a goat bleating', 'a rubber balloon'],
}


def templates(clap, texts):
    """One vector for each text, the mean over the five ways earshot has of putting a question to the model."""
    from earshot import vocab
    E = np.mean([clap.embed_text([t.format(x) for x in texts]) for t in vocab.load_vocab()['templates']], 0)
    return E / np.linalg.norm(E, axis=1, keepdims=True)


def z(v, axis=0):
    return (v - v.mean(axis, keepdims=True)) / (v.std(axis, keepdims=True) + 1e-9)


def fit_words(A, T, Q):
    """How well each sound (rows of A, their sentences in T) fits each of the texts in Q. Both what the model hears and what the sentence says
    count, and where they contradict each other neither is believed. Some sounds, such as far-off traffic, fit every text a little: that is taken off."""
    a, t = (z(V @ Q.T) - z(V @ T.T).mean(1, keepdims=True) for V in (A, T))
    return 0.5 * (a + t) - 0.4 * np.abs(a - t)


def ranks(v):
    """0 to 1, spread evenly over all of them."""
    return np.argsort(np.argsort(np.asarray(v, float))) / max(1, len(v) - 1)


def gather():
    """Everything known about the designs that have been heard."""
    D = designs()
    ids = [i for i in D if os.path.exists(name(i) + '.heard.npz')]
    rows = [common.read(name(i) + '.json') for i in ids]
    heard = [np.load(name(i) + '.heard.npz') for i in ids]
    clap = np.stack([h['clap'] for h in heard])                       # (n, 3 takes, 512)
    tags = np.stack([h['tags'] for h in heard]).astype(float)
    real = np.stack([h['real'] for h in heard]).astype(float)
    shapes = np.stack([np.load(name(i) + '.shape.npz')['shape'] for i in ids]).astype(float)
    m = {k: np.array([np.median([t[k] for t in r]) for r in rows], float) for k in ('heard', 'attack', 'centre', 'low', 'high', 'flat', 'rough', 'hits', 'pitched', 'held', 'tone', 'seconds')}
    # A swell before a hit is how some of them are meant to be, everything else that earshot's own check finds is a fault.
    m['ok'] = np.array([np.mean([not set(t['wrong']) - {'pre_swell'} for t in r]) for r in rows])
    return [D[i] for i in ids], m, clap, tags, real, shapes


# How far apart two sounds are, in parts: what the two listening models hear, their pictures, how long they last, and whether they have a pitch.
WEIGHTS = {'clap': 1.0, 'tags': 0.5, 'shape': 0.9, 'long': 0.35, 'pitch': 0.25}
LONGER = 0.5     # how much more a difference counts between sounds of two seconds and more
TINY = 0.2       # how much less between sounds of a twentieth of a second
SAID = 0.4       # how much it counts between long sounds that they are different things by name
TWIN = 0.25      # how much nearer two sounds are that have nearly the same sentence


def distances(m, clap, tags, shapes, T):
    """(n, n), about 0 for two takes of the same thing, about 1 for two sounds taken at random.
    The takes of one design tell how much the same thing varies: the parts of the model's vector that vary little within a
    design and much between designs count more."""
    n = len(clap)
    C = clap - clap.mean((0, 1))
    mean = C.mean(1)
    within = (C - mean[:, None]).reshape(-1, C.shape[2])
    val, vec = np.linalg.eigh(within.T @ within / len(within) + 0.35 * np.eye(C.shape[2]) * (mean.var(0).mean()))
    W = mean @ (vec / np.sqrt(val)) @ vec.T
    W /= np.linalg.norm(W, axis=1, keepdims=True)
    a = 1 - W @ W.T
    # Neighbouring bands and steps are nearly the same to an ear: a small shift is a small difference.
    S = shapes.mean(1)
    S = (np.pad(S, ((0, 0), (0, 0), (1, 1)), 'edge')[:, :, :-2] + 2 * S + np.pad(S, ((0, 0), (0, 0), (1, 1)), 'edge')[:, :, 2:]) / 4
    s = S.reshape(n, -1)
    b = np.sqrt(np.maximum(0, (s ** 2).sum(1)[:, None] + (s ** 2).sum(1)[None] - 2 * s @ s.T)) / np.sqrt(np.maximum((s ** 2).sum(1)[:, None], (s ** 2).sum(1)[None]))
    L = np.log2(np.maximum(m['heard'], 0.03))
    c = np.minimum(np.abs(L[:, None] - L[None]) / 3, 1.5)
    t = m['pitched'] * (m['held'] > 0.1)
    p = np.abs(t[:, None] - t[None])
    q = np.sqrt(tags.mean(1))
    q /= np.linalg.norm(q, axis=1, keepdims=True)
    parts = {'clap': a, 'tags': 1 - q @ q.T, 'shape': b, 'long': c, 'pitch': p}
    off = ~np.eye(n, dtype=bool)
    d = sum(w * parts[k] / parts[k][off].mean() for k, w in WEIGHTS.items()) / sum(WEIGHTS.values())
    # An ear needs time to know what it hears. Two short clicks are one and the same however different the things are that click, but nobody
    # takes two seconds of rain for two seconds of a fire: the longer they last, the more a difference counts, and what the thing is counts
    # as well. And the same thing twice is the same sound: two bunches of keys, a slow heartbeat and a quick one.
    knows = np.clip(((L[:, None] + L[None]) / 2 - np.log2(0.35)) / (np.log2(2.0) - np.log2(0.35)), 0, 1)
    c = 1 - T @ T.T
    tiny = np.clip((np.log2(0.3) - (L[:, None] + L[None]) / 2) / (np.log2(0.3) - np.log2(0.06)), 0, 1)
    d = d * (1 + LONGER * knows - TINY * tiny) + SAID * knows * (c / c[off].mean() - 0.8) - TWIN * np.clip((0.25 - c) / 0.15, 0, 1)
    d = np.maximum(d, 0.02)
    np.fill_diagonal(d, 0)
    return (d + d.T) / 2, parts


def together(d, limit):
    """Numbers of the groups: the mean distance between the sounds of two groups decides whether they become one."""
    from scipy.cluster.hierarchy import fcluster, linkage
    from scipy.spatial.distance import squareform
    return fcluster(linkage(squareform(d, checks=False), 'average'), limit, 'distance')


# What kind of sound it is, from where earshot keeps it and what it calls it.
ACCENT = set('boom impact thump title logo sting slam cut_hit sub_drop pro_sub_drop pro_impact logo_sting pro_logo_sting pop ui_pop pro_pop pro_pop_in glitch pro_glitch tick tock blip hover_tick pro_hover_tick click pro_click pro_tap tap '
             'pro_typing_key braam shine sparkle teleport magic heal gong timpani bass_drum cymbal drop buzzer ui stab'.split())
MOVE = set('whoosh whoosh_fast whoosh_big pro_whoosh_big swish swipe swoosh flick pass slide riser pro_riser rise reverse_swell downlifter fall pro_zip suck swell roll stop sweep sub dash swing sword/swing knife/swish whip/swish golf/swing '
           'zap laser jump/soft jump/heavy cymbal/reverse fire/whoosh'.split())
TONE = set('mallet pluck note pad drone countdown notify/mid_tine notify/mid_wood brass'.split())


def group_of(d):
    f, module = d.id.split('/')[0], d.fn.__module__.split('.')[-1]
    if module == 'retro' or d.id == 'bed/8bit':
        return 'chip'
    if module == 'drums' or d.id in ('note/kick_808', 'note/wood_block'):
        return 'drum'
    if d.id in ('note/coin', 'note/glass_clink', 'tap/fingertip', 'pop/mouth', 'click/mouse', 'click/trackpad', 'type/run', 'type/soft', 'thump/book', 'shine/blade'):
        return 'thing'
    if d.kind == 'bed':
        return 'place'
    if module in ('figure', 'tonal', 'brand', 'beds') or f in TONE or d.id in TONE:
        return 'tone'
    if f in MOVE or d.id in MOVE:
        return 'move'
    if f in ACCENT and not (module == 'interface'):
        return 'accent'
    return 'thing'


def is_tonal(d, m, i):
    """A clear pitch for most of its length. Quick notes one after the other are too short for the measurement, so what earshot plays on
    an instrument counts as well."""
    measured = m['pitched'][i] >= 0.45 and m['held'][i] >= 0.1 and m['tone'][i] >= 120
    played = d.fn.__module__.split('.')[-1] in ('figure', 'tonal', 'brand', 'beds') and bool(d.pitch)
    return bool(measured or played)


def judged():
    """The whole table, before anything is left out."""
    from earshot.models import clap as model
    by_hand = common.read(os.path.join(common.HERE, 'says.json'))
    D, m, clap, tags, real, shapes = gather()
    ids = [d.id for d in D]
    says = [by_hand['says'].get(d.id, d.says[0]) for d in D]
    A = clap.mean(1)
    A /= np.linalg.norm(A, axis=1, keepdims=True)
    M = model.get()
    T = templates(M, says)

    # Does it sound like what it says? How many of all the descriptions fit it better than its own, and how many other sounds fit
    # its description better than it does. Every description has its own habit of fitting everything a little; that is taken out.
    S = z(z(A @ T.T, 0), 1)
    own = np.diag(S)
    fits = 1 - (S > own[:, None]).mean(1)
    found = 1 - (z(z(A @ T.T, 1), 0) > np.diag(z(z(A @ T.T, 1), 0))[None]).mean(0)
    spread = np.array([(c @ c.T)[np.triu_indices(3, 1)].mean() for c in clap / np.linalg.norm(clap, axis=2, keepdims=True)])
    learned = np.array(['.learned' in d.fn.__module__ or '.interface' in d.fn.__module__ or 'real' in d.tags for d in D])
    real = np.nan_to_num(np.nanmean(real, 1), nan=0.5)
    # Only a thing that is meant to be real is worse for sounding made.
    group = [by_hand.get('group', {}).get(d.id) or group_of(d) for d in D]
    thing = np.isin(group, ['thing', 'place'])
    likeness = np.clip(1 - 3.2 * (1 - 0.6 * fits - 0.4 * found), 0, 1)
    quality = np.clip((0.2 * m['ok'] + 0.65 * likeness + 0.15 * ranks(spread)) * np.where(m['ok'] > 0.5, 1, 0.6) * np.where(thing, 0.6 + 0.4 * real, 1), 0, 1)

    pos = {k: templates(M, p) for k, (p, _) in LIKE.items()}
    neg = {k: templates(M, q) for k, (_, q) in LIKE.items()}
    like = lambda Q: fit_words(A, T, Q)        # noqa: E731
    lean = {k: z(like(pos[k]).mean(1) - like(neg[k]).mean(1)) for k in LIKE}
    centre, attack, long = z(np.log(m['centre'])), z(np.log(m['attack'] + 0.005)), z(np.log(np.minimum(m['heard'], 2)))
    # A single click is a trembling too short to be one.
    rough, low = z(np.where(m['heard'] < 0.15, np.median(m['rough']), m['rough'])), z(m['low'])
    threat = z(np.sort(like(templates(M, MOOD_LIKE['tense'])), 1)[:, -2:].mean(1))
    feel = {
        'energy': ranks(0.6 * lean['energy'] - 0.15 * attack + 0.2 * rough + 0.25 * long + 0.15 * low),
        'bright': ranks(0.3 * lean['bright'] + 0.8 * centre),
        'tense': ranks(0.45 * lean['tense'] + 0.5 * threat + 0.15 * rough + 0.1 * long),
        'warm': ranks(0.6 * lean['warm'] - 0.35 * centre - 0.2 * rough),
    }
    c = {k: 2 * v - 1 for k, v in feel.items()}
    nudge = {'sad': -.7 * c['energy'] - .2 * c['bright'], 'calm': -.7 * c['energy'] - .5 * c['tense'], 'hopeful': -.5 * c['tense'] + .2 * c['bright'], 'happy': -.6 * c['tense'] + .3 * c['bright'],
             'excited': .9 * c['energy'], 'romantic': .5 * c['warm'] - .5 * c['energy'] - .4 * c['tense'], 'tense': .8 * c['tense'], 'angry': .7 * c['energy'] + .5 * c['tense'], 'funny': -.2 * c['tense']}
    moods = {}
    for k, q in MOOD_LIKE.items():
        Q = templates(M, q)
        fit = np.sort(like(Q), 1)[:, -2:] @ np.array([0.35, 0.65])
        moods[k] = 1 / (1 + np.exp(-1.6 * (z(z(fit) + 0.6 * nudge[k]) - 0.9)))
    d, parts = distances(m, clap, tags, shapes, T)
    tonal = [by_hand.get('tonal', {}).get(x.id, is_tonal(x, m, i)) for i, x in enumerate(D)]
    return dict(D=D, ids=ids, says=says, m=m, tags=tags, A=A, T=T, group=group, tonal=tonal, learned=learned, quality=quality, fits=fits, found=found, real=real, feel=feel, moods=moods, d=d, parts=parts)


# Sounds with a mean distance below this sound alike. Chosen by reading the groups and the pairs around the limit (`look`); 1 is the
# distance of two sounds taken at random.
LIMIT = 0.5


def sorted_out(J):
    """What is left out and why. {id: why}"""
    m, out = J['m'], {}
    for i, d in enumerate(J['D']):
        voice = d.id in VOICES
        long = not d.loop and m['heard'][i] > LONGEST
        out[d.id] = 'a voice of a person' if voice else 'too long' if long else 'too short to be noticed' if m['heard'][i] < SHORTEST else \
            'not clean' if m['ok'][i] < 0.5 else 'does not sound like what it says' if J['quality'][i] < GOOD else None
    return {k: v for k, v in out.items() if v}


def table():
    """The rows of the catalogue: everything that stays, with the numbers of the groups that sound alike."""
    J = judged()
    out = sorted_out(J)
    left = lambda: [i for i, x in enumerate(J['ids']) if x not in out]      # noqa: E731
    keep = left()
    g = together(J['d'][np.ix_(keep, keep)], LIMIT)
    # Twenty ticks that nobody can tell apart are twenty lines to read for one sound. A thing keeps its name (a light switch is looked for
    # because a light switch is seen), of the others the best few stay.
    of = dict(zip(keep, g))
    for k in set(g):
        same = sorted((i for i in keep if of[i] == k and J['group'][i] in ('accent', 'move', 'tone', 'drum')), key=lambda i: -J['quality'][i])
        for i in same[ENOUGH:]:
            out[J['ids'][i]] = 'enough others sound just like it'
    keep = left()
    g = np.array([of[i] for i in keep])
    # The biggest group is number 1.
    order = {k: n + 1 for n, k in enumerate(sorted(set(g), key=lambda k: (-(g == k).sum(), min(J['ids'][keep[i]] for i in np.nonzero(g == k)[0]))))}
    m, rows = J['m'], []
    for i, k in zip(keep, g):
        d = J['D'][i]
        rows.append({
            'id': d.id, 'says': J['says'][i], 'group': J['group'][i], 'seconds': round(float(d.dur if d.loop else m['heard'][i]), 2), 'loop': d.loop, 'tonal': J['tonal'][i],
            'learned': bool(J['learned'][i]), 'feel': {f: round(float(v[i]), 2) for f, v in J['feel'].items()},
            'moods': {f: round(float(v[i]), 2) for f, v in J['moods'].items() if v[i] >= 0.25}, 'alike': order[k], 'quality': round(float(J['quality'][i]), 2),
        })
    return rows, out, J, keep


def write(args):
    rows, out, J, keep = table()
    rows.sort(key=lambda r: r['id'])
    path = os.path.join(common.KIT, 'ear', 'catalogue.json')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + '.tmp', 'w', encoding='utf8') as f:
        f.write(common.lines(rows) + '\n')
    os.replace(path + '.tmp', path)
    common.write(os.path.join(common.WORK, 'left-out.json'), out, indent=0)
    # For `find`, and for whoever wants to know how it came to this.
    np.savez_compressed(os.path.join(common.WORK, 'catalogue.npz'), ids=np.array([J['ids'][i] for i in keep]), sounds=J['A'][keep], says=J['T'][keep])
    count = lambda v: ', '.join(f'{v.count(x)} {x}' for x in sorted(set(v), key=lambda x: -v.count(x)))      # noqa: E731
    print(f'{len(J["ids"])} designs, {len(rows)} in the catalogue ({round(os.path.getsize(path) / 1000)} kB), {len({r["alike"] for r in rows})} that sound different')
    print('left out:', count([*out.values()]))
    print('groups:', count([r['group'] for r in rows]))


def look(args):
    """What the limit means, in names: the biggest groups, and pairs of sounds just inside and just outside of it."""
    rows, _, J, keep = table()
    by = {}
    for r in rows:
        by.setdefault(r['alike'], []).append(r)
    for k in sorted(by)[:int(args.words[0]) if args.words else 40]:
        print(f'{k} ({len(by[k])}):', ', '.join(r['id'] for r in by[k]))
    print(sum(len(v) == 1 for v in by.values()), 'sounds have nothing like them')
    d = J['d'][np.ix_(keep, keep)]
    a, b = np.triu_indices(len(keep), 1)
    pick = np.random.default_rng(1)
    for title, lo, hi in (('just inside', LIMIT - 0.04, LIMIT), ('just outside', LIMIT, LIMIT + 0.04)):
        near = np.nonzero((d[a, b] > lo) & (d[a, b] <= hi))[0]
        print(f'-- {title} the limit ({len(near)} pairs)')
        for n in pick.choice(near, 30, replace=False):
            x, y = rows[a[n]], rows[b[n]]
            print(f'   {d[a[n], b[n]]:.2f} {"same group" if x["alike"] == y["alike"] else "          "} {x["id"]} ({x["says"]}) ~ {y["id"]} ({y["says"]})')


def find(args):
    """The sounds that fit some words, never two that sound alike."""
    from earshot.models import clap as model
    have = np.load(os.path.join(common.WORK, 'catalogue.npz'))
    rows = {r['id']: r for r in common.read(os.path.join(common.KIT, 'ear', 'catalogue.json'))}
    for words in args.words:
        Q = templates(model.get(), [w.strip() for w in words.split(',')])
        s = fit_words(have['sounds'], have['says'], Q)
        print(f'"{words}"')
        # The best for each of the phrases in turn, until there are ten.
        seen, turns = set(), [iter(np.argsort(-s[:, k])) for k in range(s.shape[1])]
        for k in range(10):
            for i in turns[k % len(turns)]:
                r = rows[str(have['ids'][i])]
                if r['alike'] not in seen and r['group'] != 'chip':
                    seen.add(r['alike'])
                    print(f'   {s[i, k % len(turns)]:.1f} {r["id"]}: {r["says"]} ({r["seconds"]:.1f} s)')
                    break


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('step', choices=['make', 'hear', 'write', 'all', 'look', 'find'])
    p.add_argument('words', nargs='*')
    p.add_argument('--part', default='0/1')
    p.add_argument('--seconds', type=float, default=60)
    a = p.parse_args()
    if a.step == 'all':
        for s in ('make', 'hear'):
            common.in_pieces(os.path.abspath(__file__), s)
        a.step = 'write'
    globals()[a.step](a)

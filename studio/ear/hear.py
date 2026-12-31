"""Listens to a finished film the way a picky person does: is the same thing heard again, does something cover the voice?

It never looks at file names. The layer of the sounds alone is turned into a picture of loudness (64 bands from 60 Hz to 16 kHz, every
5 ms). Where something new begins is a moment. Every two moments are laid on top of each other, moved a little in time and in pitch until
they fit best, and then it is counted how far they still differ, cell by cell. How much difference is still "the same sound" was learned
from thousands of pairs (calibrate.py), it is in alike.npz. Loudness, stereo and small changes of pitch don't count, and what lies under
a louder sound is left out of the comparison instead of being held against it.

No listening model is needed for this. When there is one (`clap`), it has a say in the pairs that are not clear.
"""
import os
import subprocess
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from numba import njit
from scipy import ndimage, signal
from scipy.cluster.hierarchy import fcluster, linkage
from scipy.spatial.distance import squareform

SR = 48000
HOP = 240            # samples: a new column of the picture every 5 ms
NFFT = 1024
BANDS = 64
HERE = os.path.dirname(os.path.abspath(__file__))
THREADS = max(1, int(os.environ.get('EARSHOT_THREADS') or 3))
# From this score on two sounds are the same. With it about one pair in seven hundred of clearly different sounds is wrong (README.md).
SAME = 2.0
# It has to be so much surer for what begins inside a sound that is still heard: noise in the middle of two things is quickly alike.
INNER = 1.5
# And surer again the less of the two can be compared, because something else sounds at the same time: from where half of it is hidden.
HIDDEN = 3.0
# When not even one of a group is a clear beginning.
CERTAIN = 3.0
# How much the listening model counts where it is asked. More finds no more takes of the same thing and mixes up others.
MODELS_SAY = 0.3
# So many moments of one film the listening model hears: about six seconds of work.
ASKED = 100


def read(path):
    """samples x 2, as numbers from -1 to 1 at 48 kHz"""
    import soundfile
    try:
        x, sr = soundfile.read(path, dtype='float32', always_2d=True)
        if sr != SR:
            import soxr
            x = soxr.resample(x, sr, SR).astype('f4')
    except soundfile.LibsndfileError:
        raw = subprocess.run(['ffmpeg', '-v', 'error', '-nostdin', '-i', path, '-vn', '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'], stdout=subprocess.PIPE, check=True).stdout
        x = np.frombuffer(raw, 'f4').reshape(-1, 2)
    return np.nan_to_num(x[:, :2] if x.shape[1] > 1 else np.repeat(x, 2, 1))


def _bank():
    mel, hz = lambda f: 2595 * np.log10(1 + f / 700), lambda m: 700 * (10 ** (m / 2595) - 1)
    e = hz(np.linspace(mel(60), mel(16000), BANDS + 2))
    f = np.fft.rfftfreq(NFFT, 1 / SR)
    a, c, b = e[:-2, None], e[1:-1, None], e[2:, None]
    w = np.maximum(0, np.minimum((f - a) / (c - a), (b - f) / (b - c)))
    # The lowest bands are narrower than what is told apart here: each gets at least the nearest line.
    for k in range(BANDS):
        if w[k].sum() < 1:
            w[k, np.argmin(abs(f - e[k + 1]))] = max(1 - w[k].sum(), w[k].max())
    return (w / w.sum(1, keepdims=True)).astype('f4')


BANK = _bank()
_hz = np.maximum((BANK > 0).sum(1), 1) * SR / NFFT
WIDE_HZ = _hz + np.r_[_hz[1:], 0] + np.r_[0, _hz[:-1]]


def picture(x):
    """columns x bands: how strong each band is every 5 ms, both sides added up"""
    win, out = np.hanning(NFFT).astype('f4'), 0
    for side in x.T:
        y = np.pad(side, (NFFT // 2, NFFT // 2)).astype('f4')
        n = 1 + (len(y) - NFFT) // HOP
        fr = np.lib.stride_tricks.as_strided(y, (n, NFFT), (y.strides[0] * HOP, y.strides[0]), writeable=False)
        P = np.empty((n, BANDS), 'f4')
        for a in range(0, n, 2048):
            P[a:a + 2048] = (np.abs(np.fft.rfft(fr[a:a + 2048] * win, axis=1)) ** 2) @ BANK.T
        out = out + P
    return out / (NFFT * NFFT * .1875) + 1e-12


# ------------------------------------------------------------------------------------------- where something begins
# What comes now against what was there: columns after, columns before, and how long ago "before" ended. The first two find hits, the last one
# finds what swells. NEED is how many dB the six strongest bands have to climb.
LOOKS = ((3, 6, 2), (6, 20, 2), (20, 60, 4))
NEED = (5.0, 4.0, 4.0)
CLIMBING = 6


def novelty(P):
    """for each of LOOKS and every column: 1 and more where something new is heard"""
    all_ = P.sum(1)
    loud = np.percentile(all_, 99.5)
    quiet = loud * 10 ** -6.5 / BANDS
    W = P + np.pad(P[:, 1:], ((0, 0), (0, 1))) + np.pad(P[:, :-1], ((0, 0), (1, 0)))          # with its neighbours a band is steadier in noise
    C = np.concatenate([np.zeros((1, BANDS)), np.cumsum(W.astype('f8'), 0)])
    n, t, out = len(P), np.arange(len(P)), []
    for (after, before, gap), need in zip(LOOKS, NEED):
        a1, b1 = np.minimum(t + after, n), np.maximum(t - gap, 0)
        b0 = np.maximum(b1 - before, 0)
        A = (C[a1] - C[t]) / np.maximum(a1 - t, 1)[:, None]
        B = (C[b1] - C[b0]) / np.maximum(b1 - b0, 1)[:, None]
        # Plain noise goes up and down by itself, the more the shorter one looks: only what is beyond that counts.
        wobble = 4.34 * np.sqrt(2 / np.maximum(2 * WIDE_HZ * (after * HOP + NFFT / 2) / SR, 2))
        up = np.clip(10 * np.log10((A + quiet) / (B + quiet)) - 2.5 * wobble, 0, 36)
        up[A < loud * 10 ** -5.2 / BANDS * 3] = 0
        out.append(np.sort(up, 1)[:, -CLIMBING:].mean(1) / need)
    return np.array(out), all_, loud


def moments(P):
    """the columns where something begins, and how new it is there"""
    if len(P) < 20 or P.max() < 1e-9:
        return np.zeros(0, int), np.zeros(0)
    N, all_, loud = novelty(P)
    hit, swell = N[:2].max(0), N[2]

    def start(k, wide):
        """the first column that is within 10 dB of what it becomes"""
        bed = P[max(0, k - 12):k - 1].mean(0) if k > 2 else 0
        e = np.maximum(P[k:k + wide] - 2 * bed, 0).sum(1)
        return k + int(np.argmax(e >= .1 * e.max()))
    found = [(start(k, 12), hit[k]) for k in np.where((hit == ndimage.maximum_filter1d(hit, 9)) & (hit > 1))[0]]
    hits = np.array([k for k, _ in found])
    for k in np.where((swell == ndimage.maximum_filter1d(swell, 41)) & (swell > 1))[0]:
        if not len(hits) or not ((hits >= k - 50) & (hits < k + 60)).any():
            found.append((start(k, 40), swell[k]))
    out = []
    for k, new in sorted(f for f in found if all_[f[0]:f[0] + 16].max() > loud * 10 ** -3.8):
        if out and k - out[-1][0] < 10:             # within 50 ms it is one beginning
            if new > out[-1][1]:
                out[-1] = (k, new)
            continue
        out.append((k, new))
    return np.array([k for k, _ in out], int), np.array([n for _, n in out])


# ------------------------------------------------------------------------------------------- how alike two of them are
# A sound is looked at for 0.66 s in 24 steps: fine where it begins, coarser later.
STEPS = np.array([1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 4, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18])
EDGES = np.r_[0, np.cumsum(STEPS)]
PART = np.array([0] * 6 + [1] * 8 + [2] * 10)          # its beginning, its body, its end
LAGS = (-2, -1, 0, 1, 2)                               # columns it may begin earlier or later
UP_DOWN = 4                                            # bands it may lie higher or lower: about four semitones
LEVELS = np.array([5, 10, 15, 20, 25, 30, 35, 1e9])    # dB above the bottom of the 40 dB that are looked at
APART = np.array([1, 2, 3, 4, 5.5, 7, 9, 12, 16, 21, 28, 1e9])
CELLS = 3 * len(LEVELS) * len(APART)
FEATURES = 4 * CELLS + 8


def shape(P, k):
    """what begins at column k, in dB, for each of LAGS; and what was there before"""
    db = np.empty((len(LAGS), len(STEPS), BANDS), 'f4')
    for i, lag in enumerate(LAGS):
        at = np.arange(EDGES[-1]) + k - 2 + lag
        Q = np.where(((at >= 0) & (at < len(P)))[:, None], P[np.clip(at, 0, len(P) - 1)], 1e-12)
        db[i] = 10 * np.log10(np.add.reduceat(Q, EDGES[:-1], axis=0) / STEPS[:, None] + 1e-13)
    before = P[max(0, k - 14):max(1, k - 4)].max(0) if k > 4 else np.full(BANDS, 1e-12)
    return db, (10 * np.log10(before)).astype('f4')


@njit(cache=True, fastmath=True, nogil=True)
def _compare(A, B, ba, bb, na, nb, C, PART, LEVELS, APART):
    """Fits B onto A and counts into C (2 x parts x levels x differences): first until the next sound begins, then to the end.
    Returns how well it fits, the share that can't be compared, the number of cells, and how many bands B lies higher."""
    n, mid, over = min(na, nb), A.shape[0] // 2, 4.0
    top_a = top_b = -200.0
    for t in range(n):
        for f in range(A.shape[2]):
            if A[mid, t, f] > top_a and A[mid, t, f] > ba[f] + over:
                top_a = A[mid, t, f]
            if B[mid, t, f] > top_b and B[mid, t, f] > bb[f] + over:
                top_b = B[mid, t, f]
    low_a, low_b, best, lag, up, hidden, cells = top_a - 40, top_b - 40, -1.0, mid, 0, 0.0, 0.0
    for turn in range(4):          # how much higher, when exactly, then the two counts
        if turn == 3:
            n = A.shape[1]
        for i in (range(A.shape[0]) if turn == 1 else range(lag, lag + 1)):
            for s in (range(-UP_DOWN, UP_DOWN + 1) if turn == 0 else range(up, up + 1)):
                off, all_ = 0.0, 1e-9
                for t in range(n):
                    for f in range(max(0, -s), A.shape[2] - max(0, s)):
                        a, b = A[i, t, f], B[mid, t, f + s]
                        sees_a, sees_b, u, v = a > ba[f] + over, b > bb[f + s] + over, a - low_a, b - low_b
                        if u < 0:
                            u, sees_a = 0.0, True
                        if v < 0:
                            v, sees_b = 0.0, True
                        if u == 0 and v == 0:
                            continue
                        if turn == 2:
                            cells += 1
                        if not (sees_a and sees_b):
                            if turn == 2:
                                hidden += 1
                            continue
                        m, d = max(u, v), abs(u - v)
                        off += (m + 4) * d
                        all_ += (m + 4) * m
                        if turn > 1:
                            x = y = 0
                            while m > LEVELS[x]:
                                x += 1
                            while d > APART[y]:
                                y += 1
                            C[turn - 2, PART[t], x, y] += 1
                if turn < 2 and 1 - off / all_ > best:
                    best = 1 - off / all_
                    if turn:
                        lag = i
                    else:
                        up = s
    return best, hidden / max(cells, 1.0), cells, up


@njit(cache=True, fastmath=True, nogil=True)
def _pairs(S, before, steps, room, I, J, X, PART, LEVELS, APART):
    """the numbers that alike.npz was taught with, for each pair (I, J)"""
    for p in range(len(I)):
        i, j = I[p], J[p]
        C = np.zeros((2, 3, len(LEVELS), len(APART)), np.float32)
        fit, hidden, cells, up = _compare(S[i], S[j], before[i], before[j], steps[i], steps[j], C, PART, LEVELS, APART)
        c, n = C.ravel(), CELLS
        first, whole = c[:n].sum(), c[n:].sum()
        for q in range(2 * n):
            X[p, q] = c[q] / 20
        for q in range(n):
            X[p, 2 * n + q] = c[q] / max(first, 30.0) * 10
            X[p, 3 * n + q] = c[n + q] / max(whole, 30.0) * 10
        X[p, 4 * n] = abs(up) / 2
        X[p, 4 * n + 1] = up / 2
        X[p, 4 * n + 2] = fit * 5
        X[p, 4 * n + 3] = hidden * 3
        X[p, 4 * n + 4] = np.log(cells + 1)
        X[p, 4 * n + 5] = np.log(first + 1)
        X[p, 4 * n + 6] = min(steps[i], steps[j]) / 5
        X[p, 4 * n + 7] = abs(np.log((room[i] + 5) / (room[j] + 5)))


def describe(P, ks):
    """everything the comparison needs about the moments ks"""
    room = np.diff(np.r_[ks, ks[-1] + 400]).astype('f4')               # columns until the next one begins
    steps = np.clip(np.searchsorted(EDGES, np.maximum(room, 14) - 1), 6, len(STEPS)).astype('i8')
    both = [shape(P, k) for k in ks]
    return np.stack([s for s, _ in both]), np.stack([b for _, b in both]), steps, room


def features(D, I, J):
    X = np.zeros((len(I), FEATURES), 'f4')
    _pairs(*D, I, J, X, PART, LEVELS, APART)
    return X


_taught = {}


def _judge(X, cos=None):
    """what was learned from the pairs in calibrate.py: above 0 rather the same, below rather not"""
    if not _taught:
        with np.load(os.path.join(HERE, 'alike.npz')) as z:
            _taught.update({k: z[k].astype('f4') for k in z.files})
    w = 'clap_' if cos is not None else 'plain_'
    if cos is not None:
        X = np.concatenate([X, cos[:, None] * 5, np.maximum(cos[:, None] - .6, 0) * 10], 1)
    h = np.maximum((X - _taught[w + 'mean']) / _taught[w + 'spread'] @ _taught[w + 'a'] + _taught[w + 'b'], 0)
    return h @ _taught[w + 'c'] + _taught[w + 'd'][0]


def scores(D, I, J, voices=None, clear=None):
    """How sure it is that the two of each pair are the same sound. voices(moments) -> what the listening model hears in them: it is asked
    about pairs that are not certain, when both are clear beginnings, and about ASKED moments at most. It is the slow part."""
    def some(at):
        X = features(D, I[at:at + 3000], J[at:at + 3000])
        s = _judge(X) - HIDDEN * np.maximum(X[:, 4 * CELLS + 3] / 3 - .5, 0)
        unsure = np.where((np.abs(s - SAME) < 4) & clear[I[at:at + 3000]] & clear[J[at:at + 3000]])[0] if voices else []
        return s, [(p + at, X[p]) for p in unsure]
    with ThreadPoolExecutor(THREADS) as pool:
        parts = list(pool.map(some, range(0, len(I), 3000)))
    s = np.concatenate([p[0] for p in parts]) if parts else np.zeros(0, 'f4')
    ask, who = sorted((q for p in parts for q in p[1]), key=lambda q: abs(s[q[0]] - SAME)), {}
    for p, _ in ask:
        if len(who) < ASKED - 1:
            who.setdefault(I[p], len(who))
            who.setdefault(J[p], len(who))
    ask = [(p, x) for p, x in ask if I[p] in who and J[p] in who]
    E = voices(list(who)) if ask else None
    if E is not None:
        P = np.array([p for p, _ in ask])
        cos = np.array([E[who[i]] @ E[who[j]] for i, j in zip(I[P], J[P])], 'f4')
        s[P] += MODELS_SAY * (_judge(np.stack([x for _, x in ask]), cos) - s[P])
    return s


def inner(P, ks, new):
    """Which moments are hardly beginnings: something is still heard there, and what comes is not much more. What goes on all the time, like
    rain, is not meant."""
    e = P.sum(1)
    goes_on = ndimage.percentile_filter(e[::4], 10, min(150, max(3, len(e[::4]))))[np.minimum(ks // 4, len(e[::4]) - 1)]
    before = np.array([e[max(0, k - 10):max(1, k - 2)].mean() for k in ks]) - 2 * goes_on
    return (before > .01 * np.array([e[k:k + 12].max() for k in ks])) & (new < 4)


def grouped(M):
    """Puts moments together whose scores are high on average, not only with one of the others: else two different sounds are joined by one in between."""
    if len(M) < 2:
        return np.ones(len(M), int)
    far = 8 - np.clip(M, -8, 8)
    np.fill_diagonal(far, 0)
    return fcluster(linkage(squareform(far, checks=False), 'average'), 8 - SAME, 'distance')


def all_pairs(n):
    I, J = np.tril_indices(n, -1)
    return I.astype('i8'), J.astype('i8')


# ------------------------------------------------------------------------------------------- what goes on
def _in_bed(P, ks):
    """Whether something goes on under each moment (rain, a street, a fire): the band it is strongest in is never quiet for long."""
    G = ndimage.uniform_filter1d(P.reshape(len(P), 8, BANDS // 8).sum(2), 5, axis=0)[::4]
    floor = np.stack([ndimage.percentile_filter(G[:, b], 10, min(150, max(3, len(G)))) for b in range(8)], 1)
    out = np.zeros(len(ks), bool)
    for n, k in enumerate(ks):
        top = P[k:k + 12].reshape(-1, 8, BANDS // 8).sum(2).max(0)
        b = int(np.argmax(top))
        out[n] = floor[min(k // 4, len(floor) - 1), b] > top[b] * 10 ** -3
    return out


def without_beds(P, ks, new):
    """Leaves out what belongs to something that goes on: the single drops of rain, the cracks of a fire, the chirps of a night.
    They come all the time, and most of them are small. What stands out from them and doesn't sound like them is a sound of its own."""
    bed = _in_bed(P, ks)
    if bed.sum() < 6:
        return np.ones(len(ks), bool), 0
    stay, small = np.ones(len(ks), bool), np.zeros(len(ks), bool)
    for n in np.where(bed)[0]:
        near = bed & (np.abs(ks - ks[n]) < 1000)
        # The more often something happens in there, the more it has to stand out: a fire cracks ten times a second.
        if near.sum() >= 6:
            small[n] = new[n] < (1.3 + .012 * near.sum()) * np.percentile(new[near], 35)
    stay[small] = False
    big, few = np.where(bed & stay)[0], np.where(small)[0]
    if len(big) and len(few) >= 4:
        D = describe(P, ks)
        # Those next to it are enough to know what it sounds like.
        pairs = [(b, f) for b in big for f in few[np.argsort(np.abs(ks[few] - ks[b]))[:24]]]
        s = scores(D, np.array([b for b, _ in pairs], 'i8'), np.array([f for _, f in pairs], 'i8'))
        for b in big:
            mine = s[[p[0] == b for p in pairs]]
            if (mine > 0).sum() >= 2:
                stay[b] = False
    return stay, int((~stay).any())


def excerpt(x, k, room):
    """What the listening model gets to hear of a moment: until the next one begins, at least 0.3 s and at most 1.5, and silence up to a second."""
    a = max(0, (k - 1) * HOP)
    s = x[a:a + int(min(max(room * HOP, .3 * SR), 1.5 * SR))].mean(1)
    f = min(480, len(s))
    s[len(s) - f:] *= np.linspace(1, 0, f, dtype='f4')
    s = s / (np.abs(s).max() + 1e-9) * .5
    return np.concatenate([s, np.zeros(max(0, SR - len(s)), 'f4')])


def repeats(x, clap=None):
    """(groups of times that sound the same with how alike they are, number of sounds, number of different ones)"""
    P = picture(x)
    ks, new = moments(P)
    if not len(ks):
        return [], 0, 0
    stay, beds = without_beds(P, ks, new)
    room = np.diff(np.r_[ks, ks[-1] + 400])
    D = [d[stay] for d in describe(P, ks)]
    ks, new, room = ks[stay], new[stay], room[stay]
    n = len(ks)
    if not n:
        return [], beds, beds

    def voices(who):
        return clap([excerpt(x, ks[w], room[w]) for w in who])
    I, J = all_pairs(n)
    M = np.zeros((n, n), 'f4')
    hardly = inner(P, ks, new)
    if len(I):
        weak = hardly * INNER
        M[I, J] = M[J, I] = scores(D, I, J, voices if clap else None, ~hardly) - weak[I] - weak[J]
    g = grouped(M)
    at = ks * HOP / SR
    out = []
    for c in np.unique(g):
        who = np.where(g == c)[0]
        # A rattle is one sound, however many beginnings it has.
        heads = [k for i, k in enumerate(who) if i == 0 or at[k] - at[who[i - 1]] >= .18]
        if len(heads) > 1:
            inside = M[np.ix_(heads, heads)][np.tril_indices(len(heads), -1)]
            # Coins that go on ringing are alike all the time. That is one sound, unless it is beyond doubt.
            if (~hardly[heads]).sum() < 2 and inside.mean() < CERTAIN:
                continue
            out.append({'times': [round(float(at[k]), 3) for k in heads], 'alike': round(float(1 / (1 + np.exp(-inside.mean()))), 3)})
    out.sort(key=lambda r: r['times'][0])
    # What has two parts (a door: the latch, then the bang) comes back with both of them. That is one thing said twice.
    whole = []
    for r in out:
        later = any(_follows(r['times'], w['times']) for w in whole)
        if not later:
            whole.append(r)
    first = np.r_[True, np.diff(at) >= .15]
    return sorted(whole, key=lambda r: -len(r['times'])), int(first.sum()) + beds, len(set(g[first])) + beds


def _follows(times, first):
    """Every one of these comes at the same distance after one of the first ones."""
    if len(times) > len(first):
        return False
    gaps = [min((t - f for f in first if t > f), default=9) for t in times]
    return max(gaps) < 1 and max(gaps) - min(gaps) < .03


# ------------------------------------------------------------------------------------------- the voice, and how much goes on
def over_voice(fx, voice):
    """The times at which the sounds come within 8 dB of the voice where words are understood (1 to 4 kHz), while somebody speaks."""
    sos = signal.butter(4, (1000, 4000), 'bandpass', fs=SR, output='sos')
    n = min(len(fx), len(voice)) // HOP

    def level(x):
        y = (signal.sosfilt(sos, x[:n * HOP].astype('f4'), axis=0) ** 2).sum(1)
        return ndimage.uniform_filter1d(y.reshape(n, HOP).mean(1), 20) + 1e-12          # over 0.1 s, about a syllable
    if n < 40:
        return []
    f, v = level(fx), level(voice)
    # Between two syllables the voice is still there: its level is the loudest of the 0.4 s around.
    v = ndimage.maximum_filter1d(v, 80)
    speaks = v > np.percentile(v, 90) * 10 ** -2
    near = 10 * np.log10(f / v)
    bad = speaks & (near > -8) & (v > 1e-7)
    out = []
    for run in np.split(np.where(bad)[0], np.where(np.diff(np.where(bad)[0]) > 30)[0] + 1):
        # A long one is said every half second, so that each sound in it is found.
        for a in range(0, len(run), 100):
            part = run[a:a + 100]
            if len(part):
                out.append(round(float(part[np.argmax(near[part])] * HOP / SR), 2))
    return out


def energy(mix, music, fx):
    """How much goes on in each second, 0 to 1: half how loud it is under and around the voice, half how much begins."""
    under = mix
    if music is not None:
        under = fx.copy()
        n = min(len(fx), len(music))
        under[:n] += music[:n]
    P = picture(under)
    if len(P) < 240:
        return []
    D = np.maximum(10 * np.log10(P[2:] + 1e-9) - 10 * np.log10(ndimage.maximum_filter1d(P, 3, axis=1)[:-2] + 1e-9), 0).mean(1)
    out = []
    for s in range(len(under) // SR + 1):
        a, b = s * 200, min((s + 1) * 200, len(D))
        if b - a < 40:
            break
        out.append((10 * np.log10(P[a:b].sum(1).mean() + 1e-9), float(D[a:b].mean())))
    loud, busy = np.array(out).T
    # Slow piano is at 0.2, a drum kit at 0.8 and more. Quieter than -75 dB is silence.
    much = np.where(loud > -75, .5 * np.clip((loud - loud.max() + 24) / 24, 0, 1) + .5 * np.clip((busy - .15) / .75, 0, 1), 0)
    return [round(float(v), 2) for v in much]


def hear(fx, voice, music=None, mix=None, clap=None):
    """everything but the feelings"""
    x = read(fx)
    groups, sounds, different = repeats(x, clap)
    m = read(music) if music else None
    return {'repeats': groups, 'sounds': sounds, 'different': different, 'overVoice': over_voice(x, read(voice)),
            'energy': energy(read(mix) if mix else x, m, x)}

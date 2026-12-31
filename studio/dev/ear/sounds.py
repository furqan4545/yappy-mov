"""What can be measured in one sound without a listening model: how long it is heard, how it begins, how bright and how rough
it is, whether it has a pitch, and its shape, a small picture of it (loudness in 32 bands over 9 steps of time after it
begins). Two sounds with nearly the same picture are nearly the same sound."""
import numpy as np

SR = 48000
HOP = 240                                                                    # 5 ms
STEPS = np.array([0, 15, 30, 60, 120, 240, 480, 960, 1920, 3840]) / 1000    # s after it begins: fine at first, like hearing
FLOOR = -50.0


def weigh(f):
    """How much louder or softer than at 1000 Hz a tone of f Hz is to an ear, as power (the A curve)."""
    f2 = np.maximum(np.asarray(f, float), 1.0) ** 2
    r = 12194 ** 2 * f2 ** 2 / ((f2 + 20.6 ** 2) * np.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194 ** 2))
    return (r * 1.2589) ** 2


def frames(x, n, hop):
    x = np.pad(x, (n // 2, n // 2 + hop))
    return np.lib.stride_tricks.sliding_window_view(x, n)[::hop]


def power(x, n, hop):
    return np.abs(np.fft.rfft(frames(x, n, hop) * np.hanning(n), axis=1)) ** 2


def bands(lo=60.0, hi=16000.0, count=32):
    return np.geomspace(lo, hi, count + 1)


def shape(P, f, start):
    """(9 steps, 32 bands), 0 to 1: 1 is its loudest spot, 0 is 50 dB below it or silence."""
    e, W = bands(), weigh(f)
    B = np.stack([np.interp(np.sqrt(e[i] * e[i + 1]), f, np.arange(len(f))) for i in range(32)])   # the middle of each band
    M = np.zeros((len(P), 32))
    for i in range(32):
        a, b = np.searchsorted(f, e[i]), np.searchsorted(f, e[i + 1])
        M[:, i] = (P[:, a:b] * W[a:b]).sum(1) if b > a else P[:, int(round(B[i]))] * W[int(round(B[i]))] * (e[i + 1] - e[i]) / f[1]
    S = np.zeros((len(STEPS) - 1, 32))
    for k in range(len(STEPS) - 1):
        a = start + int(round(STEPS[k] / (HOP / SR)))
        b = max(a + 1, start + int(round(STEPS[k + 1] / (HOP / SR))))
        S[k] = M[a:b].sum(0) / (b - a) if a < len(M) else 0
    return np.clip(10 * np.log10(S / (S.max() + 1e-30) + 1e-12) / -FLOOR + 1, 0, 1).astype(np.float32)


def pitch(x):
    """(share of its loud time in which a steady tone stands out, for how many seconds, which tone in Hz).
    A tone stands out when most of what the ear gets comes from a few thin lines, and the lines stay where they are."""
    n, hop = 4096, 480
    P = power(x, n, hop)
    f = np.fft.rfftfreq(n, 1 / SR)
    P = P * weigh(f)
    lo, hi = np.searchsorted(f, 60), np.searchsorted(f, 9000)
    P[:, :lo] = 0
    level = 10 * np.log10(P.sum(1) + 1e-20)
    loud = level > level.max() - 30
    clear, top = np.zeros(len(P)), np.zeros(len(P))
    for t in np.nonzero(loud)[0]:
        p = P[t]
        m = np.nonzero((p[lo:hi] > p[lo - 1:hi - 1]) & (p[lo:hi] >= p[lo + 1:hi + 1]))[0] + lo
        if not len(m):
            continue
        m = m[np.argsort(-p[m])[:12]]
        around = np.array([np.median(p[max(lo, i - 40):i + 41]) for i in m])
        thin = np.array([p[max(0, i - 12)] + p[i + 12] for i in m]) < p[m] * 0.02      # 140 Hz to the side it is gone
        m = m[(p[m] > around * 60) & thin]
        if len(m):
            clear[t] = sum(p[i - 3:i + 4].sum() for i in m) / (p.sum() + 1e-30)
            top[t] = f[m[0]]
    # The same line some frames later: a note stays, a sweep or a splinter of noise doesn't.
    stays = np.zeros(len(P), bool)
    for t in range(len(P)):
        near = [abs(np.log2(top[u] / top[t])) < 0.05 for u in range(max(0, t - 6), min(len(P), t + 7)) if u != t and top[t] and top[u]]
        stays[t] = sum(near) >= 5
    w = np.clip((level - level.max() + 30) / 30, 0, 1) * loud
    good = (clear > 0.6) & stays
    main = float(np.median(top[good])) if good.any() else 0.0
    return float((w * good).sum() / (w.sum() + 1e-9)), float(good.sum() * hop / SR), main


def measure(y):
    """y: (n, 2) at 48 kHz. (numbers, shape)"""
    y = np.asarray(y, float)
    x = y.mean(1)
    if np.abs(x).max() < 0.25 * np.abs(y).max():      # left and right against each other: the sum would lose it
        x = y[:, 0]
    P = power(x, 1024, HOP)
    f = np.fft.rfftfreq(1024, 1 / SR)
    PW = P * weigh(f)
    level = 10 * np.log10(PW.sum(1) + 1e-20)
    top = level.max()
    on = np.nonzero(level > top - 25)[0]
    start, end = int(on[0]), int(on[-1])
    peak = int(np.argmax(level))
    spec = PW[start:end + 1].sum(0)
    c = np.cumsum(spec) / spec.sum()
    centre = 2 ** float((np.log2(np.maximum(f, 20)) * spec).sum() / spec.sum())
    live = P[start:end + 1][level[start:end + 1] > top - 25]
    flat = float(np.mean(np.exp(np.log(live[:, 4:200] + 1e-20).mean(1)) / (live[:, 4:200].mean(1) + 1e-20)))
    # Roughness: how much the loudness trembles 25 to 150 times a second.
    env = np.sqrt(np.convolve(x ** 2, np.ones(96) / 96, 'same')[::96])[int(start * HOP / 96):int((end + 1) * HOP / 96) + 1]
    E = np.abs(np.fft.rfft(env * np.hanning(len(env)), max(512, len(env)))) ** 2
    ef = np.fft.rfftfreq(max(512, len(env)), 96 / SR)
    rough = float(np.sqrt(E[(ef > 25) & (ef < 150)].sum() / (E.sum() + 1e-20)))
    # How many separate beginnings it has: the level climbs by 8 dB within 15 ms, not more often than 14 times a second.
    rise = np.maximum(level[3:] - level[:-3], 0) * (level[3:] > top - 20)
    hits, last = 0, -99
    for t in np.nonzero(rise > 8)[0]:
        if t - last > 14:
            hits += 1
        last = t
    share, held, tone = pitch(x)
    return {
        'heard': round((end - start + 1) * HOP / SR, 3), 'start': round(start * HOP / SR, 3), 'peak': round(peak * HOP / SR, 3),
        'attack': round((peak - start) * HOP / SR, 3), 'centre': round(centre), 'low': round(float(P[start:end + 1][:, f < 150].sum() / P[start:end + 1].sum()), 3),
        'high': round(float(1 - np.interp(5000, f, c)), 3), 'flat': round(flat, 3), 'rough': round(rough, 3), 'hits': hits,
        'pitched': round(share, 3), 'held': round(held, 3), 'tone': round(tone, 1),
        'tail': round(float(10 * np.log10((x[-480:] ** 2).mean() + 1e-12) - 10 * np.log10((x ** 2).max() + 1e-12)), 1),
    }, shape(P, f, start)

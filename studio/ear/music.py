"""What music feels like, and which piece fits some words. The listening model (CLAP) puts sounds and sentences into one space: what lies near
to "sad and melancholic music" sounds like it. How near is near was measured on real music (feels.npz, made by calibrate.py)."""
import base64
import json
import os
import re
import subprocess

import numpy as np

import hear

MOODS = ('sad', 'calm', 'hopeful', 'happy', 'excited', 'romantic', 'tense', 'angry', 'funny')
WINDOW = 10          # s: what the listening model hears at once


def windows(x):
    """The music in pieces of ten seconds, always equally loud: a quiet layer under a voice must not feel sadder for it."""
    mono = x.mean(1)
    level = np.sqrt((mono ** 2).mean())
    if level < 1e-5:
        return []
    mono, n = mono * (.126 / level), WINDOW * hear.SR
    # Of a long film every part, but not more than twelve of them.
    starts = np.unique(np.linspace(0, max(0, len(mono) - n), int(np.clip(np.ceil(len(mono) / n), 1, 12))).astype(int))
    return [mono[a:a + n] for a in starts]


def feels(x, clap):
    """0 to 1 for each mood. What a piece has in common with all the descriptions says nothing, so only the differences count."""
    cut = windows(x)
    E = clap(cut) if cut else None
    if E is None:
        return None
    with np.load(os.path.join(hear.HERE, 'feels.npz')) as z:
        near = E @ z['words'].T
        s = ((near - near.mean(1, keepdims=True)).mean(0) - z['mean']) / z['spread']
    return {m: round(float(1 / (1 + np.exp(-1.7 * (v - .35)))), 2) for m, v in zip(MOODS, s)}


LISTEN = 240         # s of a song that are listened to: films are shorter than two minutes


def song(path, clap=None, text=None):
    """What there is to know about somebody's own song, described like the pieces in the library. None when it can't be read or is silent."""
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-nostdin', '-i', path, '-vn', '-t', str(LISTEN), '-f', 'f32le', '-ac', '2', '-ar', str(hear.SR), '-'],
                         stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=150).stdout
    x = np.nan_to_num(np.frombuffer(raw[:len(raw) // 8 * 8], 'f4').reshape(-1, 2))
    secs = len(x) // hear.SR
    if secs < 1:
        return None
    loud = 10 * np.log10((x[:secs * hear.SR] ** 2).mean(1).reshape(secs, -1).mean(1) + 1e-9)
    if loud.max() < -70:
        return None
    # Without a beginning or an end that nobody hears.
    on = np.nonzero(loud > loud.max() - 25)[0]
    much = np.array(hear.energy(x, None, x) or [.5])
    out = {'seconds': round(float(on[-1] + 1 - on[0]), 1), 'cut': float(on[0]), 'moods': {}, 'windows': [], 'vocals': 0,
           'energy': [round(float(much[a:a + 5].mean()), 2) for a in range(0, len(much), 5)]}
    cut = windows(x) if clap else []
    E = clap(cut) if cut else None
    if E is None:
        return out
    out['moods'] = feels(x, clap) or {}
    n = WINDOW * hear.SR
    starts = np.unique(np.linspace(0, max(0, len(x) - n), int(np.clip(np.ceil(len(x) / n), 1, 12))).astype(int)) / hear.SR
    small = E @ shorter().T
    small = np.round(small / np.abs(small).max(1, keepdims=True) * 127).astype(np.int8)
    out['windows'] = [{'from': round(float(s), 1), 'e': base64.b64encode(v.tobytes()).decode()} for s, v in zip(starts, small)]
    says = text(['a song with a person singing words', 'a rapper', 'singing vocals', 'instrumental music without singing', 'an instrumental piece', 'instrumental background music']) if text else None
    if says is not None:
        near = E @ says.T
        # Measured on real songs: with singing 0.05 to 0.17, without it -0.05 to -0.1.
        out['vocals'] = round(float(1 / (1 + np.exp(-(near[:, :3].mean(1) - near[:, 3:].mean(1)).mean() / .03))), 2)
    return out


_library = {}


def shorter():
    """The listening model says 512 numbers about ten seconds of music, and what matters for choosing fits into 96: that is how the app has the
    library, or it would be 3 MB bigger (pack-library.mjs). Sentences are made shorter by the same matrix before they are compared."""
    P = np.fromfile(os.path.join(hear.HERE, 'shorter.i8'), np.int8).reshape(-1, 512).astype('f4')
    return P / np.linalg.norm(P, axis=1, keepdims=True)


def library(path):
    """The pieces, with what the listening model heard in each as one matrix. Read again only when the file has changed."""
    stamp = (path, os.path.getmtime(path))
    if _library.get('stamp') != stamp:
        with open(path, encoding='utf8') as f:
            tracks = json.load(f)
        tracks = tracks if isinstance(tracks, list) else tracks['tracks']
        for t in tracks:
            w = t.get('windows') or []
            E = np.array([np.frombuffer(base64.b64decode(v['e']), np.int8) for v in w], 'f4') if w else np.zeros((0, 512), 'f4')
            t['heard'], t['at'] = E / (np.linalg.norm(E, axis=1, keepdims=True) + 1e-9), np.array([v['from'] for v in w], 'f4')
        _library.update(stamp=stamp, tracks=tracks)
    return _library['tracks']


def _way(film, piece):
    """how much a stretch of the piece moves the way the film does, 0 to 1: how much goes on, and whether it rises and falls together"""
    film, piece = film[:len(piece)], piece[:len(film)]
    near = 1 - np.abs(film - piece).mean()
    if film.std() < .05 or piece.std() < .02:
        return near
    return .6 * near + .4 * (np.corrcoef(film, piece)[0, 1] + 1) / 2


def _z(v):
    return (v - v.mean()) / (v.std() + 1e-6)


def rank(path, words, energy, mood, seconds, leave=(), text=None):
    """[{id, score, from}], best first. `from` is seconds of the original piece, as every time in the library.
    text(sentences) -> what the listening model makes of them; without it the words that describe a piece decide."""
    tracks = [t for t in library(path) if t['id'] not in leave]
    if not tracks:
        return []
    film = np.array(energy or [.5], 'f4')
    want = text([words, f'{mood} music, {words}']) if text and words.strip() else None
    want = None if want is None else want.mean(0)
    if want is not None and any(t['heard'].size and t['heard'].shape[1] < 512 for t in tracks):
        want = shorter() @ want
    asked = set(re.findall(r'\w{3,}', words.lower()))
    rows = []
    for t in tracks:
        first = float((t.get('start') if t.get('file') else t.get('cut')) or 0)
        last, e, best = first + t['seconds'], np.array(t.get('energy') or [], 'f4'), None
        starts = [s for s in np.arange(np.ceil(first / 5) * 5, last - seconds + .01, 5)] or [first]
        for s in starts:
            k = int(s // 5)
            way = _way(film, e[k:k + max(1, int(np.ceil(seconds / 5)))]) if len(e) > k else .5
            inside = (t['at'] > s - WINDOW / 2) & (t['at'] < s + seconds - WINDOW / 2)
            near = float((t['heard'][inside if inside.any() else slice(None)] @ want).mean()) if want is not None and len(t['at']) else 0.0
            if best is None or way + 2 * near > best[0] + .01:
                best = (way + 2 * near, way, near, float(s))
        said = len(asked & set(re.findall(r'\w{3,}', t.get('says', '').lower())))
        rows.append((best[1], best[2], best[3], t['moods'].get(mood, 0), min(said, 3) / 3))
    way, near, _, feel, said = np.array(rows).T
    fits = 1 / (1 + np.exp(-1.2 * _z(near))) if want is not None and len(rows) > 2 else said
    score = .4 * fits + .4 * feel + .2 * way
    order = sorted(range(len(rows)), key=lambda i: (-score[i], tracks[i]['id']))
    return [{'id': tracks[i]['id'], 'score': round(float(score[i]), 3), 'from': round(rows[i][2], 1)} for i in order]

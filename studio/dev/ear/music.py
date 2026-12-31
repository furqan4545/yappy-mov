"""Makes studio/kit/music/library.json out of music that belongs to everybody (CC0). See README.md for how to run it.

    pages   the old pages of freepd.com, from the web archive: which titles really stood there -> freepd-pages.json
    list    goes through a list of candidates, keeps the ones whose licence can be proved -> want.json, left-out.json
    fetch   downloads what is in want.json (only after the person who owns the computer has said yes)
    hear    listens to every piece
    write   finds the best stretch, moods and words for each, says which ones to begin with, writes library.json
    all     hear and write
"""
import argparse
import hashlib
import html
import os
import re
import subprocess
import sys
import time
import unicodedata
import urllib.parse
import urllib.request

import numpy as np

import common

common.ready()
MUSIC = os.path.join(common.WORK, 'music')
KIT = os.path.join(common.KIT, 'music')
PAGES = os.path.join(common.HERE, 'freepd-pages.json')
WANT = os.path.join(MUSIC, 'want.json')
FREEPD = ['', 'epic.php', 'misc.php', 'comedy.php', 'world.php', 'horror.php', 'romantic.php', 'scoring.php', 'upbeat.php', 'electronic.php']

# Titles that are left out whatever a page says about them. freepd.com itself had a piece that is Hans Zimmer's, so its word is
# not enough. A tune older than a hundred years is free (Joplin, Bach, Amazing Grace); these are not, or they can't be used all year.
KNOWN = {
    'cornfield chase': 'Hans Zimmer, from the film Interstellar', 'time': 'the name of a piece by Hans Zimmer and of a song by Pink Floyd',
    'a very brady special': 'plays with the tune of a television series', 'wakka wakka': 'nearly the name of a pop song',
    'love train': 'the name of a pop song', 'i m on fire': 'the name of a pop song', 'chill bill': 'the name of a pop song',
    'hello regan': 'plays with the music of the film The Exorcist', 'hello michael': 'plays with the music of the film Halloween',
    'soundtrack from the starcourt mall': 'plays with a television series',
}
# Zimmer's piece stood there under this name. Whoever put one piece there that isn't free may have done it again: nothing under that name is used.
WRONG_ONCE = ('Rafael Krux',)
HOLIDAY = re.compile(r'christmas|xmas|deck the halls|silent night|jingle|santa|krampus|holiday|halloween|new year|easter|anthem|\bussr\b|hymn of')


def plain(s):
    """A title as it is compared: small letters and digits, no accents, no signs."""
    s = unicodedata.normalize('NFKD', s or '').encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', ' ', s).strip()


# ----------------------------------------------------------------------------------------------------------- pages
def pages(args):
    """Each row of a page names a piece, the file it plays and who wrote it. Only text is read here, no music."""
    out = []
    for p in FREEPD:
        url = f'https://web.archive.org/web/2024/https://freepd.com/{p}'
        kept = os.path.join(MUSIC, 'pages', (p or 'index') + '.html')
        if not os.path.exists(kept):
            os.makedirs(os.path.dirname(kept), exist_ok=True)
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=60) as r:
                text = r.read().decode('utf8', 'replace')
            with open(kept, 'w', encoding='utf8') as f:
                f.write(text)
            time.sleep(2)
        with open(kept, encoding='utf8') as f:
            text = f.read()
        for row in re.split(r'<tr\b', text):
            title, file, by = (re.search(x, row, re.S) for x in (r'<b>(.*?)</b>', r'<source src="[^"]*/music/([^"]*)"', r'Written by\s*(?:<a[^>]*>)?([^<.]*)'))
            if title and file and by:
                clean = [re.sub(r'\s+', ' ', html.unescape(x.group(1))).strip() for x in (title, by)]
                out.append({'title': clean[0], 'author': clean[1], 'file': urllib.parse.unquote(html.unescape(file.group(1))), 'page': url})
    common.write(PAGES, {'note': 'What stood on the pages of freepd.com (2024, web archive). Each page says that all its music is CC0 1.0. Made by music.py pages.', 'tracks': out}, indent=1)
    print(len(out), 'titles on', len(FREEPD), 'pages')


# ------------------------------------------------------------------------------------------------------------ list
def licensed(t, stood):
    """(author, evidence) when the licence of a candidate can be proved, else why not."""
    if t['item'] == 'freepd':
        file = t['name'].split('/')[-1].rsplit('.', 1)[0]
        row = stood.get(plain(file)) or stood.get(plain(t.get('title')))
        if not row:
            return None, 'its title never stood on freepd.com'
        if row['author'] in WRONG_ONCE and not t.get('author'):
            return None, 'nobody named in the file, and the page was wrong about this author before'
        return (row['author'], row['page']), None
    if 'publicdomain/zero' not in (t.get('licence') or ''):
        return None, 'the item does not say CC0'
    by = {'komiku': 'Komiku', 'loyalty freak music': 'Loyalty Freak Music'}.get(plain(t.get('author')))
    return ((by, f'https://archive.org/details/{t["item"]}'), None) if by else (None, 'by somebody else')


def nice(title):
    """The title without the album in front of it and without signs that some fonts don't have."""
    t = re.sub(r'^.* - \d+ ', '', title)
    t = re.sub(r':[a-z0-9_]+:|[\u200b-\u200f]', '', t)
    return re.sub(r'\s+([!?])', r'\1', re.sub(r'\s+', ' ', t)).strip()


def slug(s):
    return re.sub(r'[^a-z0-9]+', '-', plain(s)).strip('-')[:48].strip('-')


def in_the_kit():
    """The pieces that already lie in the app: the sixteen of kit/music and the two of kit/stage/sounds."""
    out = []
    for t in common.read(os.path.join(KIT, 'manifest.json'))['tracks']:
        out.append({'id': t['id'], 'title': t['title'], 'author': t['author'], 'evidence': t['license_evidence'], 'url': t['url'], 'sha256': t['sha256'],
                    'file': t['file'], 'start': t['cut_from_s']})
    for t in common.read(os.path.join(KIT, '..', 'stage', 'sounds', 'sounds.json'))['music']:
        twin = next(x for x in out if x['title'] == t['title'])
        out.append({**twin, 'id': 'stage-' + t['name'], 'file': f'../stage/sounds/{t["file"]}', 'start': 0, 'bpm': t['bpm'],
                    **({'changed': 'played faster than the original'} if 'sped up' in t['source'] else {})})
    return out


def choose(args):
    stood = {}
    for r in common.read(PAGES)['tracks']:
        stood.setdefault(plain(r['title']), r)
        stood.setdefault(plain(r['file'].rsplit('.', 1)[0]), r)
    here = {t['url']: t for t in in_the_kit()}
    want, out, ids, seen, sizes = [], [], {t['id'] for t in here.values()}, {}, {}
    for t in common.read(args.words[0]):
        title = nice(t.get('title') if t['item'] != 'freepd' and t.get('title') else t['name'].split('/')[-1].rsplit('.', 1)[0])
        url = f'https://archive.org/download/{t["item"]}/{urllib.parse.quote(t["name"])}'
        ok, why = licensed(t, stood)
        p = plain(title)
        if p in KNOWN:
            why = 'not sure to be free: ' + KNOWN[p]
        elif HOLIDAY.search(plain(t['name'] if t['item'] != 'freepd' else title)):
            why = 'music for a holiday, or an anthem'
        elif ok and ok[0] in WRONG_ONCE:
            why = 'comes from somebody whose word is not enough'
        elif url in here:
            why, sizes[url] = 'already in the app', t['size']
        elif t['seconds'] and t['seconds'] > 1200:
            why = 'longer than 20 minutes'
        elif ok and (p, ok[0]) in seen and abs(seen[(p, ok[0])] - t['seconds']) < 3:
            why = 'the same piece is there already'
        if why:
            out.append({'name': f'{t["item"]}/{t["name"]}', 'why': why})
            continue
        seen[(p, ok[0])] = t['seconds']
        id = slug(title) or slug(t['name'])
        if id in ids:
            id = f'{id}-{slug(ok[0])}'
        while id in ids:
            id += '-2'
        ids.add(id)
        want.append({'id': id, 'title': title, 'author': ok[0], 'evidence': ok[1], 'url': url, 'bytes': t['size'], 'md5': t.get('md5'), 'seconds': t['seconds']})
    common.write(WANT, want, indent=0)
    common.write(os.path.join(MUSIC, 'sizes.json'), sizes, indent=0)      # how big the originals of the pieces in the app are
    common.write(os.path.join(MUSIC, 'left-out.json'), out, indent=0)
    why = {}
    for o in out:
        why[o['why'].split(':')[0]] = why.get(o['why'].split(':')[0], 0) + 1
    print(f'{len(want)} pieces, {sum(t["bytes"] for t in want) / 1e6:.0f} MB to download ({WANT})')
    print('left out:', ', '.join(f'{n} {w}' for w, n in sorted(why.items(), key=lambda x: -x[1])))


# ----------------------------------------------------------------------------------------------------------- fetch
def original(t):
    return os.path.join(MUSIC, 'originals', t['id'] + '.mp3')


def fetch(args):
    """One after the other, politely. What is there and has the right checksum is not fetched again."""
    base = os.environ.get('EAR_MIRROR')      # for a test without the internet: a folder or address with the same names
    todo = [t for t in common.read(WANT) if not os.path.exists(original(t))]
    os.makedirs(os.path.join(MUSIC, 'originals'), exist_ok=True)
    print(len(todo), 'pieces to fetch,', round(sum(t['bytes'] for t in todo) / 1e6), 'MB', flush=True)
    failed = []
    for i, t in enumerate(todo):
        url = t['url'].replace('https://archive.org/download', base) if base else t['url']
        for attempt in range(3):
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=60) as r:
                    data = r.read()
                if t.get('md5') and hashlib.md5(data).hexdigest() != t['md5']:
                    raise OSError('the file is not the one that was listed')
                with open(original(t) + '.part', 'wb') as f:
                    f.write(data)
                os.replace(original(t) + '.part', original(t))
                break
            except OSError as e:
                if attempt == 2:
                    failed.append(t['id'])
                    print('not fetched:', t['id'], e, flush=True)
                time.sleep(0 if base else 3 * (attempt + 1))
        if (i + 1) % 25 == 0:
            print(i + 1, 'of', len(todo), flush=True)
    print('done,', len(failed), 'failed')

# ------------------------------------------------------------------------------------------------------------ hear
LISTEN = 300                 # s: a stretch is looked for in the first five minutes
STRETCH = 115                # s: the longest one
# What the tagger knows about music, and what we make of it.
SINGS = ['Singing', 'Male singing', 'Female singing', 'Child singing', 'Synthetic singing', 'Rapping', 'Vocal music', 'A capella', 'Choir', 'Chant', 'Speech', 'Male speech, man speaking', 'Female speech, woman speaking']


def pieces():
    """Everything that is to be in the library: what lies in the app, and what was downloaded."""
    got = [t for t in common.read(WANT, []) if os.path.exists(original(t))]
    return in_the_kit() + got


def path_of(t):
    return os.path.join(KIT, t['file']) if t.get('file') else original(t)


def decode(path, seconds=None):
    a = ['ffmpeg', '-v', 'error', '-nostdin', '-i', path, *(['-t', str(seconds)] if seconds else []), '-f', 'f32le', '-ac', '2', '-ar', '48000', '-']
    return np.frombuffer(subprocess.run(a, stdout=subprocess.PIPE, check=True).stdout, np.float32).reshape(-1, 2)


def pulse(x, sr, hop):
    """(beats in s, bpm, how clear the beat is 0 to 1, strength of each beginning)"""
    import librosa
    on = librosa.onset.onset_strength(y=x, sr=sr, hop_length=hop)
    tempo, beats = librosa.beat.beat_track(onset_envelope=on, sr=sr, hop_length=hop, units='time')
    tempo = float(np.atleast_1d(tempo)[0])
    if not tempo or len(beats) < 8:
        return beats, None, 0.0, on
    # A beat is clear when what begins now begins again one beat, two and four beats later.
    o = on - np.convolve(on, np.ones(43) / 43, 'same')
    ac = np.correlate(o, o, 'full')[len(o) - 1:]
    ac = ac / (ac[0] + 1e-9) * len(o) / np.maximum(len(o) - np.arange(len(o)), len(o) / 4)
    lag = float(np.median(np.diff(beats))) * sr / hop
    clear = float(np.mean([ac[max(1, int(k * lag) - 2):int(k * lag) + 4].max() for k in (1, 2, 4) if int(k * lag) + 4 < len(ac)]))
    # The tempo from all the beats together: a line through them. One beat alone is only known to 23 ms.
    return beats, 60 / float(np.polyfit(np.arange(len(beats)), beats, 1)[0]), clear, on


def hear(args):
    import librosa
    from earshot import features
    from earshot.models import ast, clap

    def do(ts):
        for t in ts:
            with open(path_of(t), 'rb') as f:
                sha = hashlib.sha256(f.read()).hexdigest()
            y = decode(path_of(t), LISTEN)
            whole = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path_of(t)], stdout=subprocess.PIPE, text=True, check=True).stdout)
            x = y.mean(1)
            small = librosa.resample(x, orig_sr=48000, target_sr=22050, res_type='soxr_hq')
            beats, bpm, clear, on = pulse(small, 22050, 512)
            S = np.abs(librosa.stft(small, n_fft=2048, hop_length=512))
            H, P = librosa.decompose.hpss(S)
            f = librosa.fft_frequencies(sr=22050)
            per = 22050 / 512
            secs = max(1, int(len(small) / 22050))
            def by_second(v):
                return np.array([v[int(s * per):max(int(s * per) + 1, int((s + 1) * per))].mean() for s in range(secs)], np.float32)
            E = (S ** 2).sum(0)
            _, L = features.loudness_curve(y, 0.4, 0.1)
            level = np.array([10 * np.log10(np.mean(10 ** (L[10 * s:10 * s + 10] / 10)) + 1e-9) if len(L[10 * s:10 * s + 10]) else -80 for s in range(secs)], np.float32)
            starts = [float(s) for s in np.arange(0, max(1, len(x) / 48000 - 5), 10)]
            cut = [x[int(s * 48000):int((s + 10) * 48000)] for s in starts]
            C = clap.get().embed_audio(cut, batch=8)
            T = ast.get().probs(cut, batch=8)
            chroma = librosa.feature.chroma_stft(S=H, sr=22050).mean(1)
            name = os.path.join(MUSIC, 'heard', t['id'])
            os.makedirs(os.path.dirname(name), exist_ok=True)
            np.savez_compressed(name + '.tmp.npz', clap=C, tags=T.astype(np.float16), starts=np.array(starts), beats=beats, level=level, fine=L.astype(np.float32),
                                hits=by_second((P ** 2).sum(0) / (E + 1e-9)), moves=by_second(on), centre=by_second((S * f[:, None]).sum(0) / (S.sum(0) + 1e-9)), chroma=chroma)
            os.replace(name + '.tmp.npz', name + '.npz')
            common.write(name + '.json', {'sha256': sha, 'bytes': os.path.getsize(path_of(t)), 'whole': whole, 'bpm': bpm, 'clear': clear, 'lufs': features.integrated_lufs(y)})
    common.piece(pieces(), lambda t: os.path.exists(os.path.join(MUSIC, 'heard', t['id'] + '.json')), args.part, args.seconds, do)

# ----------------------------------------------------------------------------------------------------------- write
FEELS = {   # what each mood sounds like in words, what the tagger calls it, which old page of freepd.com it stood on
    'sad': (['sad and melancholic music', 'a slow lonely piano in a minor key', 'mournful strings, music for a loss'], ['Sad music'], []),
    'calm': (['calm and relaxing music', 'peaceful ambient music', 'quiet music for meditation'], ['Ambient music', 'New-age music', 'Lullaby'], []),
    'hopeful': (['uplifting and hopeful music', 'inspiring music that slowly builds', 'optimistic music for a new beginning'], ['Soundtrack music', 'Tender music', 'Happy music'], []),
    'happy': (['happy cheerful music', 'bright upbeat music for a sunny day', 'joyful light-hearted music'], ['Happy music', 'Music for children', 'Ska', 'Reggae'], ['upbeat']),
    'excited': (['energetic and driving music', 'epic trailer music with big drums', 'fast exciting music for sport'], ['Exciting music', 'Electronic dance music', 'Dance music', 'Rock music'], ['epic']),
    'romantic': (['romantic music', 'tender music for two people in love', 'a warm slow dance'], ['Tender music', 'Wedding music'], ['romantic']),
    'tense': (['dark and tense music', 'suspenseful music for a thriller', 'scary music from a horror film'], ['Scary music'], ['horror']),
    'angry': (['aggressive angry music', 'furious battle music with pounding drums', 'heavy distorted guitars'], ['Angry music', 'Heavy metal', 'Punk rock'], []),
    'funny': (['playful and quirky music', 'silly music for a cartoon', 'comedy music with a tuba and plucked strings'], ['Funny music', 'Jingle (music)'], ['comedy']),
}
PLAYS = [
    ('piano', ['Piano'], 'a piano'), ('electric piano', ['Electric piano'], 'an electric piano'), ('acoustic guitar', ['Acoustic guitar'], 'an acoustic guitar'),
    ('electric guitar', ['Electric guitar'], 'an electric guitar'), ('slide guitar', ['Steel guitar, slide guitar'], 'a slide guitar'), ('ukulele', ['Ukulele'], 'a ukulele'), ('banjo', ['Banjo'], 'a banjo'), ('mandolin', ['Mandolin'], 'a mandolin'),
    ('strings', ['String section', 'Violin, fiddle', 'Cello', 'Double bass', 'Bowed string instrument'], 'an ensemble of strings'), ('plucked strings', ['Pizzicato'], 'pizzicato strings'), ('harp', ['Harp'], 'a harp'),
    ('brass', ['Brass instrument', 'French horn', 'Trumpet', 'Trombone'], 'a brass section'), ('flute', ['Flute'], 'a flute'), ('saxophone', ['Saxophone'], 'a saxophone'),
    ('organ', ['Organ', 'Electronic organ', 'Hammond organ'], 'an organ'), ('synthesizer', ['Synthesizer'], 'synthesizers'), ('accordion', ['Accordion'], 'an accordion'),
    ('harmonica', ['Harmonica'], 'a harmonica'), ('sitar', ['Sitar'], 'a sitar'), ('bells', ['Glockenspiel', 'Tubular bells', 'Chime', 'Music box'], 'a glockenspiel'),
    ('marimba', ['Marimba, xylophone', 'Vibraphone', 'Mallet percussion'], 'a marimba'), ('choir', ['Choir'], 'a choir'),
]
DRUMS = ['Drum', 'Drum kit', 'Percussion', 'Snare drum', 'Bass drum', 'Drum machine', 'Hi-hat', 'Cymbal', 'Drum roll', 'Timpani', 'Tabla']
KINDS = [('orchestra', ['Orchestra', 'Classical music']), ('electronic', ['Electronic music', 'Techno', 'House music', 'Electronica', 'Electronic dance music', 'Trance music']), ('rock', ['Rock music', 'Punk rock', 'Heavy metal', 'Rock and roll']),
         ('jazz', ['Jazz', 'Swing music']), ('reggae', ['Reggae', 'Ska']), ('funk', ['Funk', 'Disco']), ('game', ['Video game music']), ('film', ['Theme music', 'Soundtrack music'])]
FIRST = 60                    # so many are downloaded while the app is set up. In the app itself there are only the 18 old ones: it has to stay small
MEGABYTES = 250               # and take no more than this. The others are fetched when a film wants them


def ranks(v):
    v = np.asarray(v, float)
    return np.argsort(np.argsort(v)) / max(1, len(v) - 1)


def z(v):
    return (v - v.mean(0)) / (v.std(0) + 1e-6)


def logit(p):
    p = np.clip(p, 1e-4, 1 - 1e-4)
    return np.log(p / (1 - p))


def stretch(h, m, long):
    """(begin, end, it ends by itself) in s: the part of a piece that is used. It begins on a beat, where a part of the music
    begins if there is such a place, never in a long quiet beginning; and it ends where the piece ends, or where a part ends."""
    L = h['fine']                                   # loudness every 0.1 s, in blocks of 0.4 s
    top = np.percentile(L, 90)
    heard = np.nonzero(L > top - 35)[0]
    first, last = heard[0] / 10, min(m['whole'], heard[-1] / 10 + 0.6)
    if last - first <= long + 4:
        # The whole piece, without a beginning that is hard to hear.
        on = np.nonzero(L > top - 22)[0][0] / 10
        first = first if on - first < 3 else on
        beats = h['beats'][(h['beats'] >= first - 0.05) & (h['beats'] < first + 1.5)] if first > 0.5 else []
        return round(float(max(0, (beats[0] if len(beats) else first) - 0.03)), 2), round(float(min(last, first + long + 4)), 2), True
    beats = h['beats'] if m['bpm'] and m['clear'] > 0.25 else np.arange(first, last, 0.5)
    at = lambda s: L[max(0, min(len(L) - 1, int(s * 10)))]      # noqa: E731
    mean = lambda a, b: 10 * np.log10(np.mean(10 ** (L[max(0, int(a * 10)):max(1, int(b * 10))] / 10)) + 1e-9)   # noqa: E731
    best = None
    for b in beats:
        if b < first - 0.1 or b + long > last + 0.5 or b > LISTEN - long:
            continue
        inside = L[int(b * 10):int((b + long) * 10)]
        quiet = np.mean(inside < top - 18)
        step = np.clip(mean(b, b + 2) - mean(b - 2, b - 0.2), -6, 9) if b > 3 else 5.0      # something begins here: a part, or the piece
        begins = np.clip(mean(b, b + 2.5) - (np.median(inside) - 9), -12, 0)                  # and it is there at once
        score = 0.5 * step + 1.5 * begins - 25 * quiet + 0.25 * np.mean(inside) - 0.01 * b
        if best is None or score > best[0]:
            best = (score, float(b))
    if best is None:
        best = (0, float(first))
    b = best[1]
    if last - (b + long) < 6 and last <= LISTEN - 1:
        b2 = beats[beats >= last - long - 1]
        if len(b2) and b2[0] - b < 6 and mean(b2[0], b2[0] + 2.5) > np.median(L) - 12:
            return round(float(b2[0]) - 0.03, 2), round(float(last), 2), True
    # The end: the last moments before a new part begins, or before a beat, up to 12 s before the longest it may be.
    ends = beats[(beats > b + long - 12) & (beats <= b + long)]
    end = max(ends, key=lambda e: np.clip(mean(e, e + 1.5) - mean(e - 1.5, e), -3, 6) + 0.15 * (e - b - long)) if len(ends) else b + long
    return round(max(0.0, b - 0.03), 2), round(float(end), 2), False


def energies(ts, H):
    """How much is going on, for every 5 s of every piece, 0 to 1: how often something begins, how sharply and how brightly, compared
    with all the other pieces, and softer where the piece itself is softer."""
    rows, own = [], []
    for h in H:
        n = int(np.ceil(len(h['level']) / 5))
        for i in range(n):
            s = slice(5 * i, 5 * i + 5)
            rows.append([h['moves'][s].mean(), h['hits'][s].mean(), np.log(h['centre'][s].mean() + 1)])
        lv = np.array([10 * np.log10(np.mean(10 ** (h['level'][5 * i:5 * i + 5] / 10))) for i in range(n)])
        own.append(np.clip(1 + (lv - lv.max()) / 24, 0, 1))
    R = np.stack([ranks(c) for c in np.array(rows).T], 1) @ np.array([0.5, 0.25, 0.25])
    R = 0.5 * R + 0.5 * ranks(R)
    out, i = [], 0
    for o in own:
        out.append(np.clip(R[i:i + len(o)] * o ** 0.7, 0, 1))
        i += len(o)
    return out


def instruments(tags, fits):
    """The names of up to three instruments, the surest first. tags: what the tagger gives each of PLAYS, fits: how near the other model finds it.
    The tagger is careful with music (0.1 is much), so it needs little when the other model agrees, and the other one alone has to be very sure."""
    order = list(np.argsort(-fits))
    sure = [k for k in range(len(PLAYS)) if tags[k] > 0.1 or (tags[k] > 0.04 and order.index(k) < 3)]
    sure = [k for k in sure if tags[k] > 0.25 * max(tags[j] for j in sure)]
    if not sure and fits[order[0]] > 0.18 and tags.max() < 0.04:
        sure = [order[0]]
    return [PLAYS[k][0] for k in sorted(sure, key=lambda k: -tags[k])][:3]


def words_for(plays, kind, drums, tempo, beat, colour):
    """One line a person would say: tempo, colour, what plays, drums or none. What nobody is sure about isn't mentioned."""
    front = ' '.join(x for x in (tempo, colour, kind and f'{kind} music') if x)
    if plays:
        with_ = plays[0] + (f', {plays[1]} and {plays[2]}' if len(plays) > 2 else f' and {plays[1]}' if len(plays) > 1 else '')
        front = f'{front} with {with_}' if kind else f'{front} {with_}'
    elif not kind:
        front += ' music'
    return front.strip() + {True: ', drums', False: ', no drums', None: ''}[drums] + ('' if beat else ', no steady beat')


def write(args):
    from earshot.models import ast, clap
    from earshot import vocab
    P, A = clap.get(), ast.get()
    idx = {l: i for i, l in enumerate(A.labels)}
    ts = [t for t in pieces() if os.path.exists(os.path.join(MUSIC, 'heard', t['id'] + '.json'))]
    H = [dict(np.load(os.path.join(MUSIC, 'heard', t['id'] + '.npz'))) for t in ts]
    M = [common.read(os.path.join(MUSIC, 'heard', t['id'] + '.json')) for t in ts]
    for m, t in zip(M, ts):
        if t.get('bpm'):
            m['bpm'], m['clear'] = t['bpm'], 1.0
    E = energies(ts, H)
    sizes = common.read(os.path.join(MUSIC, 'sizes.json'), {})
    text = lambda q: np.mean([P.embed_text([k.format(x) for x in q]) for k in vocab.load_vocab()['templates']], 0)     # noqa: E731

    # The stretch of each, and what is heard in it. A file in the app is a stretch already.
    out, V, B, hint = [], [], [], []
    for t, h, m, e in zip(ts, H, M, E):
        off = t.get('start', 0)
        a, b, own_end = (0.0, m['whole'], bool(h['fine'][-3:].max() < np.percentile(h['fine'], 60) - 15)) if t.get('file') else stretch(h, m, STRETCH)
        w = np.nonzero((h['starts'] >= a - 1) & (h['starts'] + 9 <= b + 1))[0]
        w = w if len(w) else np.array([0])
        tags = h['tags'].astype(float)[w]
        V.append(h['clap'][w].mean(0) / np.linalg.norm(h['clap'][w].mean(0)))
        B.append(tags.mean(0))
        page = re.search(r'freepd\.com/(\w+)\.php', t['evidence'])
        hint.append(page.group(1) if page else '')
        # Singing: how sure the tagger is in the worst fifth of it, and whether the other model would rather call it a song than a piece without voices.
        sung = np.max([tags[:, idx[s]] for s in SINGS if s != 'Vocal music'] + [tags[:, idx['Vocal music']] * 0.7], axis=0)
        m['sung'] = float(np.percentile(sung, 80))
        out.append({'t': t, 'h': h, 'm': m, 'e': e, 'a': a, 'b': b, 'off': off, 'own_end': own_end, 'w': w})
    V, B, hint = np.stack(V), np.stack(B), np.array(hint)
    voice = V @ text(['a song with a person singing words', 'singing vocals', 'a rapper', 'a person speaking over music']).T
    none = V @ text(['an instrumental piece of music without any voice', 'instrumental background music']).T
    lean = 1 / (1 + np.exp(-40 * (voice.max(1) - none.max(1))))
    vocals = np.array([o['m']['sung'] for o in out]) * 0.75 + lean * 0.25

    # Moods: what the two models make of it, how much is going on, and on which page its maker had put it.
    busy = np.array([o['e'][int(o['a'] // 5):int(np.ceil(o['b'] / 5))].mean() for o in out])
    moods = {}
    base = V @ np.concatenate([text(q) for q, _, _ in FEELS.values()]).T
    base = base - base.mean(1, keepdims=True)                       # what a piece has in common with every description says nothing
    for k, (mood, (q, tags, page)) in enumerate(FEELS.items()):
        c = z(base[:, 3 * k:3 * k + 3].mean(1))
        g = z(logit(B[:, [idx[x] for x in tags]]).max(1))
        moving = {'sad': -.5, 'calm': -.9, 'hopeful': 0, 'happy': .2, 'excited': .8, 'romantic': -.5, 'tense': 0, 'angry': .7, 'funny': .1}[mood] * z(busy)
        s = 0.5 * c + 0.35 * g + 0.25 * moving + 0.8 * np.isin(hint, page)
        moods[mood] = 1 / (1 + np.exp(-1.7 * (z(s) - 0.35)))

    heard = np.stack([B[:, [idx[c] for c in cl if c in idx]].max(1) for _, cl, _ in PLAYS], 1)
    fits = V @ text([p[2] for p in PLAYS]).T
    # Drums: how much of the sound is short knocks, what the tagger calls drums, and which of the two descriptions the other model likes better.
    knocks = np.array([o['h']['hits'][int(o['a']):int(o['b'])].mean() for o in out])
    drums = B[:, [idx[d] for d in DRUMS]].max(1)
    beaten = (V @ text(['a drum kit playing a beat', 'music with loud drums', 'percussion and drums']).T).mean(1) - (V @ text(['music without any drums', 'a solo instrument playing quietly', 'soft music without percussion']).T).mean(1)
    kinds = np.stack([B[:, [idx[c] for c in cl]].max(1) for _, cl in KINDS], 1)

    tracks = []
    for i, o in enumerate(out):
        t, m, h = o['t'], o['m'], o['h']
        beat = m['bpm'] if m['bpm'] and m['clear'] > 0.25 else None
        while beat and beat >= 145:
            beat /= 2
        while beat and beat < 58:
            beat *= 2
        if beat and beat >= 116 and busy[i] < 0.25:       # hardly anything happens: what was counted is every half beat
            beat /= 2
        plays = instruments(heard[i], fits[i])
        k = int(np.argmax(kinds[i]))
        kind = KINDS[k][0] if kinds[i, k] > (0.3 if KINDS[k][0] == 'film' else 0.12) else None
        d = True if drums[i] > 0.15 or (knocks[i] > 0.08 and beaten[i] > -0.03) else False if knocks[i] < 0.045 and drums[i] < 0.01 and beaten[i] < 0.02 else None
        e = busy[i]
        tempo = 'slow' if (e < 0.35 and (beat or 0) < 84) else None if not beat else 'fast' if e > 0.45 and beat >= 116 else 'steady' if e < 0.8 else 'lively'
        light = np.median(h['centre'])
        mood = {m: float(v[i]) for m, v in moods.items()}
        colour = 'dark' if light < 900 and mood['tense'] > 0.7 else 'warm' if light < 1100 and max(mood['romantic'], mood['calm']) > 0.65 else 'bright' if light > 1300 and mood['happy'] > 0.7 else None
        a, b, off = o['a'], o['b'], o['off']
        # Every time in the library counts from the beginning of the original. A file in the app that is a stretch begins at `start` of it.
        e = [0.0] * fives(a + off, b - a)
        for n in range(len(e)):
            inside = [o['e'][int(s // 5)] for s in np.arange(max(a, 5 * n - off), min(b, 5 * n + 5 - off), 1) if int(s // 5) < len(o['e'])]
            e[n] = round(float(np.mean(inside)), 2) if inside else 0.0
        tracks.append({
            'id': t['id'], 'title': t['title'], 'author': t['author'], 'licence': 'CC0-1.0', 'evidence': t['evidence'],
            'credit': f'Music: "{t["title"]}" by {t["author"]} (CC0)' if t['author'] != 'Anonymous' else f'Music: "{t["title"]}" (CC0)',
            **({'file': t['file']} if t.get('file') else {}), 'url': t['url'], 'sha256': t.get('sha256') or m['sha256'], 'bytes': sizes.get(t['url'], m['bytes']) if t.get('file') else m['bytes'],
            **({'start': t['start']} if t.get('file') else {'cut': a}), 'seconds': round(b - a, 1), 'ends': bool(o['own_end']),
            'bpm': round(beat, 1) if beat else None, 'vocals': round(float(vocals[i]), 2), 'lufs': round(m['lufs'], 1),
            'says': words_for(plays, kind, d, tempo, beat, colour),
            'moods': {k: round(float(v[i]), 2) for k, v in moods.items() if v[i] >= 0.2}, 'energy': e,
            'windows': [{'from': round(float(h['starts'][w] + off), 1), 'e': b64(h['clap'][w])} for w in o['w']],
        })
    sung = [t['id'] for t in tracks if t['vocals'] > 0.25]
    print(len(tracks), 'pieces heard,', len(sung), 'left out because somebody sings or speaks:', ', '.join(sung[:20]))
    keep = [i for i, t in enumerate(tracks) if t['vocals'] <= 0.25]
    tracks, V = [tracks[i] for i in keep], V[keep]
    begin_with(tracks, V)
    tracks.sort(key=lambda t: ('file' not in t, 'first' not in t, t['id']))
    save(tracks)


def b64(v):
    """512 numbers from -127 to 127: the vector times 127 over its largest number, so its length has to be made 1 again after reading."""
    import base64
    return base64.b64encode(np.round(v / np.abs(v).max() * 127).astype(np.int8).tobytes()).decode()


def begin_with(tracks, V):
    """Chooses the pieces that everybody gets while the app is set up: every mood has at least nine together with the ones in the app, and beyond
    that always the piece that is least like the ones already chosen. Whole files as they lie on archive.org, so the big ones wait until they are wanted."""
    chosen = [i for i, t in enumerate(tracks) if t.get('file')]
    can = [i for i, t in enumerate(tracks) if not t.get('file') and t['seconds'] >= 60 and t['bytes'] < 7e6]
    near = V @ V.T
    strong = lambda i, m: tracks[i]['moods'].get(m, 0) >= 0.6      # noqa: E731
    first, room = [], MEGABYTES * 1e6
    while can and len(first) < FIRST:
        few = min(common.MOODS, key=lambda m: sum(strong(i, m) for i in chosen))
        pool = can
        if sum(strong(i, few) for i in chosen) < 9:
            pool = [i for i in can if strong(i, few)] or sorted(can, key=lambda i: -tracks[i]['moods'].get(few, 0))[:5]
        i = min(pool, key=lambda i: near[i, chosen].max() - 0.05 * max(tracks[i]['moods'].values(), default=0) + 0.02 * tracks[i]['bytes'] / 1e6 if chosen else 0)
        can.remove(i)
        if tracks[i]['bytes'] > room:
            continue
        room -= tracks[i]['bytes']
        chosen.append(i)
        first.append(i)
    for i in first:
        tracks[i]['first'] = True
    # An earlier version cut pieces out and put them into the app. They are taken away again. Nothing else in the folder is touched.
    mine = os.path.join(MUSIC, 'packed.json')
    for file in common.read(mine, []):
        if os.path.exists(os.path.join(KIT, file)):
            os.remove(os.path.join(KIT, file))
    common.write(mine, [])
    print(len(first), 'pieces to begin with,', round(MEGABYTES - room / 1e6), 'MB')


def fives(begin, seconds):
    """How many times 5 s there are from the beginning of the original to the end of the stretch."""
    return int(np.ceil(round(begin + round(seconds, 1), 2) / 5))


def save(tracks):
    path = os.path.join(KIT, 'library.json')
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf8') as f:
        f.write(common.lines(tracks) + '\n')
    os.replace(tmp, path)
    print(path, len(tracks), 'pieces,', round(os.path.getsize(path) / 1e6, 2), 'MB')
    for m in common.MOODS:
        of = [t for t in tracks if t['moods'].get(m, 0) >= 0.6]
        print(f'  {m}: {len(of)}, of them there from the beginning {sum("file" in t or "first" in t for t in of)}')


def everything(args):
    common.in_pieces(os.path.abspath(__file__), 'hear')
    write(args)


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('step', choices=['pages', 'list', 'fetch', 'hear', 'write', 'all'])
    p.add_argument('words', nargs='*')
    p.add_argument('--part', default='0/1')
    p.add_argument('--seconds', type=float, default=60)
    a = p.parse_args()
    {'pages': pages, 'list': choose, 'fetch': fetch, 'hear': hear, 'write': write, 'all': everything}[a.step](a)

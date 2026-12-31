"""The ear of the studio: one process that makes sounds, listens and looks for music, as long as there is something to do.

Every line that comes in is a job, {"n": 7, "do": "make", ...}, and every line that goes out is the answer to one, in any order:
{"n": 7, "ok": {...}} or {"n": 7, "no": "one plain sentence"}. {"n": 7, "do": "forget"} takes a job back. It ends when nobody is there any more
to read the answers. The listening models are only loaded when a job needs them.
"""
import json
import os
import sys
import threading
import traceback
from concurrent.futures import ThreadPoolExecutor

# Libraries print to stdout when they feel like it. Only our answers may go there.
OUT = os.fdopen(os.dup(1), 'w', encoding='utf8')
os.dup2(2, 1)
sys.stdout = sys.stderr

THREADS = max(1, int(os.environ.get('EARSHOT_THREADS') or 3))
AT_ONCE = THREADS + 1       # sounds made at the same time: numpy lets go of Python while it works, so threads are enough
_say, _model, _gone = threading.Lock(), threading.Lock(), set()


class No(Exception):
    """what can't be done, in one sentence"""


def answer(n, **what):
    with _say:
        OUT.write(json.dumps({'n': n, **what}, ensure_ascii=False, allow_nan=False) + '\n')
        OUT.flush()


# ------------------------------------------------------------------------------------------------ what is there
def listens():
    """Whether the listening model and what it needs are on this computer, and nothing went wrong with it. Loads nothing."""
    from earshot import config, extras
    from earshot.models import hub
    return not _broken and not extras.missing('torch', 'transformers') and hub.resolve(config.CLAP_MODEL).state == 'cached'


_known, _broken = {}, []


def model_or_none():
    """(sounds -> vectors, sentences -> vectors), or two times None. One at a time: the model takes all the threads it may have. When it
    can't be loaded they answer None, and the work is done without it."""
    if not listens():
        return None, None
    import numpy as np
    from earshot.models import clap

    def careful(what):
        def go(x):
            with _model:
                try:
                    return what(x)
                except Exception as e:  # noqa: BLE001
                    traceback.print_exc()
                    _broken.append(e)
        return go

    def sounds(cut):
        # A film is listened to again after a few of its sounds were changed. The others are still known.
        keys = [hash(c.tobytes()) for c in cut]
        if len(_known) > 4000:
            _known.clear()
        new = [i for i, k in enumerate(keys) if k not in _known]
        if new:
            _known.update(zip([keys[i] for i in new], clap.get().embed_audio([cut[i] for i in new])))
        return np.stack([_known[k] for k in keys])
    return careful(sounds), careful(lambda texts: clap.get().embed_text(texts))


# ------------------------------------------------------------------------------------------------ the jobs
def hello(job):
    from earshot import __version__
    return {'version': __version__, 'makes': True, 'listens': listens()}


def make(job):
    """asks: [{key, id, seed, out, dur?, pitch?, axes?}] -> what was made, and what couldn't be"""
    from earshot.make import make as render

    def one(a):
        if job['n'] in _gone:
            return None
        try:
            os.makedirs(os.path.dirname(a['out']), exist_ok=True)
            t = render(sound=a['id'], seed=int(a['seed']), out=a['out'], dur=a.get('dur'), pitch=a.get('pitch'), **(a.get('axes') or {}))['takes'][0]
            return {'key': a['key'], 'id': a['id'], 'file': a['out'], 'seconds': t['dur_s'], 'peakAt': t['peak_s'], 'peakDb': t['peak_dbfs'], 'lufs': t['lufs_max'],
                    'clean': bool(t['checks']['ok'])}
        except Exception as e:  # noqa: BLE001  (one sound that fails must not take the others with it)
            return {'key': a['key'], 'why': f'{a["id"]}: {e}'}
    with ThreadPoolExecutor(AT_ONCE) as pool:
        done = [d for d in pool.map(one, job['asks']) if d]
    return {'made': [d for d in done if 'file' in d], 'failed': [d for d in done if 'why' in d]}


def rank(job):
    import music
    return music.rank(job['library'], job['words'], job['energy'], job['mood'], job['seconds'], job.get('not') or (), model_or_none()[1])


def song(job):
    """one of the person's own songs -> what it is like, or None when it can't be read"""
    import music
    return music.song(job['file'], *model_or_none())


def hear(job):
    import hear as ear
    import music
    files, (sounds, _) = job['files'], model_or_none()
    out = ear.hear(files['fx'], files['voice'], files.get('music'), files.get('mix'), sounds)
    # What the music feels like. A film without music feels like all that is heard in it.
    out['feels'] = music.feels(ear.read(files.get('music') or files['mix']), sounds) if sounds else None
    return out


def warm(job):
    """Runs once through everything after it was installed, so that the first film doesn't wait: machine code is made now, and kept."""
    import tempfile
    import numpy as np
    import soundfile
    from earshot.sounds import registry
    with tempfile.TemporaryDirectory() as d:
        # One of each way of making a sound.
        first = {}
        for i in registry.ids():
            first.setdefault((i.split('/')[0] if registry.get(i).loop else registry.get(i).kind, registry.get(i).voice), i)
        r = make({'n': job['n'], 'asks': [{'key': i, 'id': i, 'seed': 1, 'out': os.path.join(d, f'{k}.wav'), 'dur': 3 if registry.get(i).loop else None}
                                         for k, i in enumerate(first.values())]})
        made = [m['file'] for m in r['made']][:12]
        if not made:
            raise No('No sound could be made.')
        x = np.zeros((48000 * 8, 2), 'f4')
        for k, f in enumerate(made):
            y = soundfile.read(f, dtype='float32', always_2d=True)[0][:40000]
            x[k * 30000:k * 30000 + len(y)] += y
        f = os.path.join(d, 'all.wav')
        soundfile.write(f, x, 48000, subtype='FLOAT')
        h = hear({'files': {'fx': f, 'voice': f, 'music': f, 'mix': f}})
    return {'made': len(r['made']), 'sounds': h['sounds'], 'listens': h['feels'] is not None}


JOBS = {'hello': hello, 'make': make, 'rank': rank, 'song': song, 'hear': hear, 'warm': warm}


def work(job):
    n = job.get('n')
    try:
        if job.get('do') not in JOBS:
            raise No(f'There is no job called {job.get("do")}.')
        ok = JOBS[job['do']](job)
        if n not in _gone:
            answer(n, ok=ok)
    except No as e:
        answer(n, no=str(e))
    except Exception as e:  # noqa: BLE001
        traceback.print_exc()
        answer(n, no=f'{type(e).__name__}: {e}')
    finally:
        _gone.discard(n)


def main():
    with ThreadPoolExecutor(4) as pool:
        for line in sys.stdin:
            try:
                job = json.loads(line)
            except ValueError:
                continue
            if job.get('do') == 'forget':
                _gone.add(job.get('n'))
            else:
                pool.submit(work, job)
        # Whoever asked is gone. What is still being worked on is for nobody.
        os._exit(0)


if __name__ == '__main__':
    # Whatever the surroundings say: whoever works for a film never goes to the internet. What it needs is fetched by src/ear.ts.
    os.environ.update(EARSHOT_OFFLINE='1', HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1')
    main()

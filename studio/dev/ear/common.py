"""What the tools in this folder share: where things lie, small files that are written whole or not at all, and work that is
done in pieces by up to three processes at once.

The tools run with the Python of an installed earshot (its venv has the listening models); see README.md. earshot itself is
only read: its caches go into our own work folder.
"""
import json
import os
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
STUDIO = os.path.dirname(os.path.dirname(HERE))
KIT = os.environ.get('EAR_KIT') or os.path.join(STUDIO, 'kit')
EARSHOT = os.environ.get('EAR_EARSHOT') or os.path.expanduser('~/.local/share/earshot')
WORK = os.path.abspath(os.environ.get('EAR_WORK') or os.path.expanduser('~/Library/Caches/yappy-ear'))
MOODS = ('sad', 'calm', 'hopeful', 'happy', 'excited', 'romantic', 'tense', 'angry', 'funny')
PROCESSES = 3


def ready():
    """Before earshot is imported: its models are used where they are, everything it writes goes into our folder."""
    os.makedirs(WORK, exist_ok=True)
    home = os.path.join(WORK, 'earshot-home')
    os.makedirs(home, exist_ok=True)
    models = os.path.join(home, 'hf')
    if not os.path.exists(models):
        os.symlink(os.path.join(EARSHOT, '.cache', 'hf'), models)
    os.environ['EARSHOT_HOME'] = home
    os.environ['EARSHOT_OFFLINE'] = os.environ['HF_HUB_OFFLINE'] = os.environ['TRANSFORMERS_OFFLINE'] = '1'
    os.environ.setdefault('EARSHOT_THREADS', '3')
    for k in ('OPENBLAS_NUM_THREADS', 'OMP_NUM_THREADS', 'VECLIB_MAXIMUM_THREADS', 'NUMBA_NUM_THREADS'):
        os.environ.setdefault(k, os.environ['EARSHOT_THREADS'])
    os.environ.setdefault('NUMBA_CACHE_DIR', os.path.join(WORK, 'numba'))
    sys.dont_write_bytecode = True
    if EARSHOT not in sys.path:
        sys.path.insert(0, EARSHOT)


def read(path, other=None):
    if not os.path.exists(path):
        return other
    with open(path, encoding='utf8') as f:
        return json.load(f)


def write(path, value, **how):
    """Written next to it and moved into place: a run that is stopped leaves no half a file."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = f'{path}.{os.getpid()}.tmp'
    with open(tmp, 'w', encoding='utf8') as f:
        json.dump(value, f, ensure_ascii=False, **how)
    os.replace(tmp, path)


def lines(items):
    """JSON with one thing on each line: short, and a change shows as the lines that changed."""
    return '[\n' + ',\n'.join(json.dumps(x, ensure_ascii=False, separators=(',', ':')) for x in items) + '\n]'


MORE = 3   # what a process answers when its time was over before its work was


def in_pieces(script, step, extra=(), seconds=60):
    """Runs `script step` in up to three processes, each for about a minute, again and again until nothing is left to do.
    Everything done stays done: stop it at any time and start it again."""
    log = os.path.join(WORK, 'log', f'{os.path.basename(script)[:-3]}-{step}.txt')
    os.makedirs(os.path.dirname(log), exist_ok=True)
    while True:
        with open(log, 'a', encoding='utf8') as f:
            # Each process keeps its compiled loops for itself: when three wrote them into one folder at once, a broken one made Python crash.
            jobs = [subprocess.Popen([sys.executable, script, step, *extra, '--part', f'{k}/{PROCESSES}', '--seconds', str(seconds)], stdout=f, stderr=f,
                                     env={**os.environ, 'NUMBA_CACHE_DIR': os.path.join(WORK, 'numba', str(k))}) for k in range(PROCESSES)]
            codes = [j.wait() for j in jobs]
        if any(c not in (0, MORE) for c in codes):
            raise SystemExit(f'{step} stopped with an error (codes {codes}), see {log}')
        print(time.strftime('%H:%M:%S'), step, 'goes on' if MORE in codes else 'is done', flush=True)
        if MORE not in codes:
            return


def piece(everything, done, part, seconds, do, batch=1):
    """The share of the work that belongs to this process, until its time is over."""
    k, n = (int(x) for x in part.split('/'))
    mine = [x for i, x in enumerate(everything) if i % n == k and not done(x)]
    end = time.time() + seconds
    for i in range(0, len(mine), batch):
        if time.time() > end:
            sys.exit(MORE)
        do(mine[i:i + batch])

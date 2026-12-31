# One voice model through audio.cpp's own server, the way studio/src/voice-models.ts does it: how long it loads, how fast it speaks and how
# much memory it takes. The numbers in that table and in docs/voice-models.md come from here. Nothing is played and nothing leaves this Mac.
#
#   python3 measure.py <audiocpp_server> <family> <model.gguf> <sample.wav> <words of the sample, or a text file with them> <out folder>
#                      [--options '{"ultimate_clone": true}']       settings for every sentence
#                      [--loaded-with '{"voxcpm2.…": 512000}']      settings for when it is loaded (session_options)
#                      [--no-words]                                 for models that don't take the words of the sample (zonos3)
#                      [--language en]                              for models that want to be told (zonos3)
#                      [--say "…"]                                  what to say, as often as you like, instead of the two texts below
#
# The first text is short and has the loading in it, the second one is long: its time for a second of speech is the one that counts. The server
# may be the one in ~/.yapperboard/voice-models/audio.cpp-*/, or any other. Give it a sample of 12 to 25 seconds, as the studio makes them.
import argparse, base64, io, json, os, re, socket, subprocess, threading, time, urllib.error, urllib.request, wave

TEXTS = ['This morning I made coffee and nothing worked. The machine was cold, the milk was gone, and I still smiled.',
         'So here is what I learned. You do not need a perfect day to do good work. You need one small step, and then another one. I walked to the window, I opened it, and the air was cold and clean. Then I sat down and I wrote the first line. It was not a good line, but it was there, and that was enough for me.']

a = argparse.ArgumentParser()
for name in ('server', 'family', 'model', 'sample', 'words', 'out'):
    a.add_argument(name)
a.add_argument('--options', type=json.loads, default={})
a.add_argument('--loaded-with', type=json.loads, default={})
a.add_argument('--no-words', action='store_true')
a.add_argument('--language')
a.add_argument('--say', action='append')
a = a.parse_args()

server, model, sample, out = map(os.path.abspath, (a.server, a.model, a.sample, a.out))
words = open(a.words).read().strip() if os.path.exists(a.words) else a.words
os.makedirs(out, exist_ok=True)
with socket.socket() as s:
    s.bind(('127.0.0.1', 0))
    port = s.getsockname()[1]
one = {'id': 'voice', 'family': a.family, 'path': model, 'task': 'clon', 'mode': 'offline'}
if a.loaded_with:
    one['session_options'] = a.loaded_with
config = f'{out}/{a.family}.server.json'
with open(config, 'w') as f:
    json.dump({'host': '127.0.0.1', 'port': port, 'backend': 'metal', 'device': 0, 'threads': 4, 'lazy_load': True, 'max_loaded_models': 1, 'models': [one]}, f)
log = open(f'{out}/{a.family}.log', 'w')
# Started where it lies: next to it are its descriptions of the models.
p = subprocess.Popen([server, '--config', config, '--no-ui'], stdout=log, stderr=log, cwd=os.path.dirname(server))
peak = 0.0


def watch():
    """The memory macOS counts for it, the graphics chip's part included. What ps says leaves that out."""
    global peak
    while p.poll() is None:
        said = subprocess.run(['/usr/bin/footprint', '-p', str(p.pid)], capture_output=True, text=True).stdout
        m = re.search(r'Footprint: ([\d.]+) (KB|MB|GB)', said)
        if m:
            peak = max(peak, float(m[1]) * {'KB': 1e-6, 'MB': 1e-3, 'GB': 1}[m[2]])
        time.sleep(0.5)


def ask(path, body=None, seconds=600):
    r = urllib.request.Request(f'http://127.0.0.1:{port}{path}', data=body and json.dumps(body).encode(), headers={'content-type': 'application/json'})
    return urllib.request.urlopen(r, timeout=seconds).read()


threading.Thread(target=watch, daemon=True).start()
try:
    for _ in range(100):
        try:
            ask('/health', seconds=2)
            break
        except OSError:
            if p.poll() is not None:
                raise SystemExit(f'the server ended by itself, see {log.name}')
            time.sleep(0.3)
    for k, text in enumerate(a.say or TEXTS, 1):
        body = {'model': 'voice', 'input': text, 'response_format': 'json', 'voice_ref': {'type': 'path', 'path': sample}, 'seed': 7}
        if not a.no_words:
            body['reference_text'] = words
        if a.language:
            body['language'] = a.language
        if a.options:
            body['options'] = a.options
        t = time.time()
        try:
            sound = base64.b64decode(json.loads(ask('/v1/audio/speech', body))['audio'])
        except urllib.error.HTTPError as e:
            raise SystemExit(f'refused, {e.code}: {e.read()[:400].decode(errors="replace")}')
        took = time.time() - t
        with open(f'{out}/{a.family}-{k}.wav', 'wb') as f:
            f.write(sound)
        with wave.open(io.BytesIO(sound)) as w:
            rate, long = w.getframerate(), w.getnframes() / w.getframerate()
        print(f'{a.family}, text {k}: {took:.1f} s for {long:.1f} s of speech = {took / long:.2f} s for each, {rate} Hz, at most {peak:.1f} GB of memory so far', flush=True)
finally:
    p.terminate()
    try:
        p.wait(20)
    except subprocess.TimeoutExpired:
        p.kill()
    log.close()
print(f'{a.family}: {peak:.1f} GB of memory at most, {os.path.getsize(model) / 1e9:.2f} GB in the file it was given')

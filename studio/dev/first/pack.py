# Puts the pictures of the first film into kit/first/pictures, and measures its music for the ring around the record (kit/first/film.json).
#   python dev/first/pack.py <folder with the renders of props.py> <folder with the free photos and clips>       needs Pillow, numpy, soundfile and ffmpeg
# Nobody is in any of them: a person would have to have said yes. The photos and clips are ISO Republic's (CC0), by the names they have in ~/.yapperboard/cache/clips after a video has used them.
import glob, json, os, subprocess, sys, tempfile
import numpy as np, soundfile as sf
from PIL import Image, ImageOps

renders, free = sys.argv[1:3]
kit = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'kit')
out = os.path.join(kit, 'first', 'pictures')
tmp = tempfile.mkdtemp()
R = lambda n: Image.open(os.path.join(renders, f'{n}.png'))
photo = lambda n: os.path.join(free, f'isop-{n}.jpg')

def save(i, name, q):
    to = os.path.join(out, name)
    if name.endswith('webp'): i.save(to, quality=q, method=6)
    else: i.convert('RGB').save(to, quality=q, optimize=True, subsampling=1)

save(ImageOps.mirror(R('camera').crop(R('camera').getbbox())), 'camera.webp', 88)
save(R('arm').resize((560, 1200), Image.LANCZOS), 'arm.webp', 90)
save(R('deck'), 'deck.jpg', 84)
save(R('vinyl'), 'vinyl.webp', 86)
for n in 'abc':
    i = R(f'note{n}'); b = i.getbbox(); m = max(b[2] - b[0], b[3] - b[1]) + 16; x, y = (b[0] + b[2]) // 2, (b[1] + b[3]) // 2
    save(i.crop((x - m // 2, y - m // 2, x + m // 2, y + m // 2)).resize((420, 420), Image.LANCZOS), f'note-{n}.webp', 90)
save(Image.open(os.path.join(kit, '..', '..', 'brand', 'toys', 'yappy.png')).resize((480, 480), Image.LANCZOS), 'yappy.webp', 90)

# as big as the screen
for name, n, x, y, w, q in (('sunset', 14102, 460, 0, 1350, 90), ('city', 16114, 1350, 0, 1350, 80), ('clouds', 14102, 2230, 480, 1080, 88)):
    save(Image.open(photo(n)).convert('RGB').crop((x, y, x + w, y + w * 16 // 9)).resize((1080, 1920), Image.LANCZOS), f'{name}.jpg', q)

def small(name, f, x, y, h, at=None):
    """x, y: the middle of what is seen, h: how high the piece is, all in shares of the picture. at: a second of a clip."""
    if at is not None:
        still = os.path.join(tmp, 'still.png')
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', str(at), '-i', glob.glob(os.path.join(free, f'iso-{f}@*'))[0], '-frames:v', '1', still], check=True); f = still
    i = Image.open(f).convert('RGB'); H = i.height * h; W = H * 420 / 456
    cx = min(max(i.width * x, W / 2), i.width - W / 2); cy = min(max(i.height * y, H / 2), i.height - H / 2)
    save(i.crop((int(cx - W / 2), int(cy - H / 2), int(cx + W / 2), int(cy + H / 2))).resize((420, 456), Image.LANCZOS), f'{name}.jpg', 80)
small('leaves', 19294, .35, .4, .8, 1); small('forest', 13021, .5, .45, 1, 2); small('coffee', photo(18099), .55, .5, 1)
small('waves', 19721, .55, .62, .62, .6); small('hotdog', photo(9609), .6, .6, .9); small('rain', photo(15330), .62, .45, .9)
small('cookies', photo(9975), .5, .5, .7); small('cafe', photo(12282), .5, .5, 1); small('plants', photo(14603), .42, .6, .8)
small('car', photo(14326), .52, .36, .72); small('wind', 13069, .4, .45, .8, 1); small('moon', 19152, .3, .5, .55, 1)

# How loud each of twelve parts of the music is, thirty times a second, as one long row of digits.
book = os.path.join(kit, 'first', 'film.json')
film = json.load(open(book)); music = film['music']
wav = os.path.join(tmp, 'music.wav')
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', os.path.join(kit, music['file']), '-ac', '1', '-ar', '44100', wav], check=True)
x, r = sf.read(wav); N = 2048; edges = [45, 90, 150, 240, 380, 600, 950, 1500, 2400, 3800, 6000, 9000, 14000]; hz = np.fft.rfftfreq(N, 1 / r); rows = []
for k in range(34 * music['rate']):
    c = int(k / music['rate'] * r); s = x[max(0, c - N // 2):c + N // 2]; f = np.abs(np.fft.rfft(np.pad(s, (0, N - len(s))) * np.hanning(N))) ** 2
    rows.append([10 * np.log10(f[(hz >= a) & (hz < b)].sum() + 1e-9) for a, b in zip(edges, edges[1:])])
m = np.array(rows); loud = m[9 * music['rate']:]; lo, hi = np.percentile(loud, 20, axis=0), np.percentile(loud, 98, axis=0)
music['bands'] = ''.join(str(int(round(v * 9))) for row in np.clip((m - lo) / (hi - lo), 0, 1) for v in row)
json.dump(film, open(book, 'w'), ensure_ascii=False, indent=1)

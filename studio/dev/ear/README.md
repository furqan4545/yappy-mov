# The catalogue of sounds and the music library

Two lists that every video's sound is chosen from, and the tools that make them. The agreement they keep to is `docs/sound.md`, parts 2 and 3.

| made by | makes | out of |
|---|---|---|
| `catalogue.py` | `kit/ear/catalogue.json` | all 922 sounds of earshot, each rendered three times, measured and listened to |
| `music.py` | `kit/music/library.json` | music in the public domain (CC0) that was downloaded, and the 18 pieces that were in the kit before |

Both are plain lists, one thing on each line. Neither tool runs on the computers of the people who use the app. They are run once, here, and their results are kept.

## Before you start

earshot 1.0.0 with its listening models has to be installed (`~/.local/share/earshot`, or say where with `EAR_EARSHOT`). It is only read. Everything in between
goes into a work folder, `~/Library/Caches/yappy-ear` or whatever `EAR_WORK` says. All steps work in pieces of about a minute, three processes at a time, and go on
where they stopped.

```bash
cd studio/dev/ear
P=~/.local/share/earshot/.venv/bin/python
```

## The sounds

```bash
$P catalogue.py all          # about 20 minutes the first time, half a minute when only `write` has to be done again
$P catalogue.py look 40      # the groups that sound alike, and pairs just inside and just outside of the limit
$P catalogue.py find "a coffee shop, a cup, milk being steamed"     # ten sounds that fit, never two that sound alike
```

`says.json` holds what was written by hand: sentences where earshot gives the same one to several sounds, and the few sounds whose `tonal` or `group` the
measurement gets wrong. After a change there only `$P catalogue.py write` is needed.

`seconds` is how long a sound is heard (until it is 25 dB below its loudest moment); the file that is made is a little longer, because it also has the last of the echo.
For a place (`loop`) it is the length of one round. `alike` 1 is the biggest group. Which number counts as "the same" is `LIMIT` in `catalogue.py`; read `look` before changing it.

## The music

```bash
$P music.py pages                     # which titles really stood on freepd.com; only needed again if freepd-pages.json is lost
$P music.py list candidates.json      # keeps what can be proved to be free -> want.json (and left-out.json with the reasons), in the work folder under music/
$P music.py fetch                     # DOWNLOADS what is in want.json from archive.org, about 2.5 GB. Ask the person who owns the computer first
$P music.py all                       # listens to everything (about an hour for 520 pieces) and writes library.json
```

Without `fetch` the library is made of the 18 pieces that are in the kit. What was fetched so far is used, so a part of the download is fine too.
`candidates.json` is a list of files on archive.org: `[{item, name, size, seconds, title, author, licence, md5}]`, as its metadata pages give them.

**What counts as free.** A piece of the item "freepd" only when its title stood on the pages of freepd.com, which said of all their music that it is CC0 1.0
(`freepd-pages.json` has the titles, authors and pages). A piece by Komiku or Loyalty Freak Music only when its item says CC0 and names them. That is not enough by
itself: "Cornfield Chase", which is Hans Zimmer's, did stand on freepd.com under another name. So titles of known film music and pop songs are left out whatever a page
says (`KNOWN` in `music.py`), and so are Christmas, Halloween and other holiday music and anthems. Tunes older than a hundred years are fine (Joplin, Bach, Amazing Grace).

**Nothing heavy in the app.** Only the 18 old pieces lie in it (`file`). About 60 more have `first: true` and are downloaded while the app is set up, at most 250 MB. The others are
fetched when a film wants them.

**Times.** Every time in the library counts from the beginning of the original piece, in seconds.

- A piece that lies in the app has `file` (seen from `kit/music`) and `start`: the file begins at `start` of the original. A moment `t` is found at `t - start` in the file.
- A piece that is fetched has `cut` instead: the file is the whole original, and the good stretch begins at `cut`. A moment `t` is at `t` in the file.
- In both, the good stretch is `seconds` long. `energy[i]` is about the 5 seconds from `5 * i` on, `windows[].from` is where the 10 seconds begin that `windows[].e` describes.
  Energy before the stretch is 0 where nobody has heard it.
- `ends` says that the piece itself ends where the stretch ends. If not, it has to be faded out (the files in the app are faded out already).

`windows[].e` is the vector of the listening model (CLAP `laion/larger_clap_general`, as `embed_audio` of earshot gives it), 512 numbers from -127 to 127. It has to be made as long
as 1 again before it is compared. `sha256` and `bytes` are always those of the original
at `url`, also for the pieces that lie in the app (only for `romantic-sincere-love` nobody wrote the size of the original down: there it is the size of the file).

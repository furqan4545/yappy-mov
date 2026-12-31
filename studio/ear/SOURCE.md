# Where earshot comes from

earshot 1.0.0 by Leon Lin, MIT licence, from https://github.com/Leonxlnx/earshot, commit `7a7f7c5c70d4a763a1eca4b3666af7c77e313f97` of 20 November 2026.

It isn't in this folder and not in the app: 39 MB. `src/ear.ts` downloads exactly this commit from GitHub into `~/.yapperboard/ear/earshot-7a7f7c5`, or clones it from `~/.local/share/earshot` where
somebody has it installed. `earshot.sha256` holds the checksum of each of its 1269 files (the folder `earshot` and its `LICENSE`). Only files that are in this list, and exactly the same, get in; when one
is missing or different none of it is used. They are looked at again at every start of the app.

## A newer version

```bash
git -C <a clone of it> archive <commit> earshot LICENSE | tar -x -C <an empty folder>
cd <that folder> && find LICENSE earshot -type f | LC_ALL=C sort | tr '\n' '\0' | xargs -0 shasum -a 256 > <here>/earshot.sha256
```

Then the commit in `src/ear.ts` (`EARSHOT`, with the size of what GitHub sends), here, in `mac/LICENSES.md` and `test/catalogue.test.ts`, `calibrate.py` (see `README.md`), the catalogue (`dev/ear/README.md`),
and `node --test test/ear.test.ts test/catalogue.test.ts`.

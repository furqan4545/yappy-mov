"""Leaves only the checksums of the files that a Mac with an Apple chip can use in the lists of packages. uv writes down those for every
computer there is, which is 120 KB more in the app for nothing:  python3 mac-only.py requirements-makes.txt requirements-listens.txt
Asks pypi.org which checksum belongs to which file. Not part of the app."""
import json
import re
import sys
import urllib.request

OURS = re.compile(r'-(cp312-cp312|cp3\d+-abi3|py3-none|py2\.py3-none)-(any|macosx_\S+_(arm64|universal2))\.whl$')

for path in sys.argv[1:]:
    head, *packages = re.split(r'\n(?=\S)', open(path, encoding='utf8').read().strip())
    out = [head]
    for p in packages:
        name, version = re.match(r'(\S+)==(\S+)', p).groups()
        with urllib.request.urlopen(f'https://pypi.org/pypi/{name}/{version}/json') as r:
            files = {f['digests']['sha256']: f['filename'] for f in json.load(r)['urls']}
        keep = [h for h in re.findall(r'sha256:(\w+)', p) if OURS.search(files.get(h, ''))]
        if not keep:
            sys.exit(f'{name} {version} has nothing for a Mac')
        print(name, version, *(files[h] for h in keep))
        out.append(f'{name}=={version} \\\n' + ' \\\n'.join(f'    --hash=sha256:{h}' for h in keep))
    with open(path, 'w', encoding='utf8') as f:
        f.write('\n'.join(out) + '\n')

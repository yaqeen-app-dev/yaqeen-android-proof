#!/usr/bin/env python3
"""Manifest diff between two deposited builds.

Why this exists: nothing in the seven conditions compares a build against its predecessor for what went
MISSING. The browser pass and the emulator sweep both drive behaviour on the same screens, so a screen that
lost its animation looks identical to a click - a still illustration and a paused animation are the same
picture. On 25 Dec that cost the delivery candidate its animated prayer and wudu guides: eighteen WebP stills
were present, the Lottie runtime and both motion files were absent, and no run of the gate could see it.

This check is mechanical and cheap: read both archives, compare every entry by name and content hash, and say
what appeared, what disappeared and what changed size. It catches the whole family - a font dropped, a locale
file lost, a guide replaced by a placeholder, a runtime silently un-bundled.

    python3 scripts/apk-diff.py old.apk new.apk            # human-readable
    python3 scripts/apk-diff.py old.apk new.apk --json     # machine-readable
    python3 scripts/apk-diff.py old.apk new.apk --fail-on-removed   # CI: exit 1 if anything disappeared
    python3 scripts/apk-diff.py --self-test                # proves the three verdicts fire

Exit codes: 0 = compared (and, with --fail-on-removed, nothing removed), 1 = removals found under
--fail-on-removed, 2 = usage or self-test failure.
"""
import hashlib
import io
import json
import re
import sys
import zipfile


def manifest(path):
    out = {}
    with zipfile.ZipFile(path) as z:
        for i in z.infolist():
            if i.filename.endswith('/'):
                continue
            out[i.filename] = (i.file_size, hashlib.sha256(z.read(i.filename)).hexdigest())
    return out


def diff(old, new):
    """Compare two manifests.

    A build tool that content-hashes filenames (Vite does) renames every chunk on every build, so a naive
    removed/added list cries wolf once per chunk and the one real loss hides in the noise. So a removed entry
    whose CONTENT still exists in the new archive under another name is a RENAME, not a loss, and only content
    that is nowhere in the new build is reported as LOST. That is the line this check exists to draw.
    """
    new_by_hash, old_by_hash = {}, {}
    for name, (size, h) in new.items():
        new_by_hash.setdefault(h, []).append(name)
    for name, (size, h) in old.items():
        old_by_hash.setdefault(h, []).append(name)

    removed_names = sorted(set(old) - set(new))
    added_names = sorted(set(new) - set(old))
    changed = sorted(k for k in set(old) & set(new) if old[k][1] != new[k][1])

    lost, renamed = [], []
    for k in removed_names:
        size, h = old[k]
        if h in new_by_hash:
            renamed.append({'path': k, 'size': size, 'now': new_by_hash[h][0]})
        else:
            lost.append({'path': k, 'size': size})
    new_content, moved_in = [], []
    for k in added_names:
        size, h = new[k]
        (moved_in if h in old_by_hash else new_content).append({'path': k, 'size': size})

    def kind(path):
        # Content-hashed JS/CSS chunks are rewritten on every build, so their bytes change constantly and a
        # 'lost' chunk is usually a rewritten chunk. Everything else - images, fonts, data JSON, motion files,
        # locale files - is stable bytes, and its disappearance is the signal this check exists for.
        return 'chunk' if path.endswith('.js') or path.endswith('.css') else 'asset'

    for r in lost:
        r['kind'] = kind(r['path'])

    return {
        'old_entries': len(old),
        'new_entries': len(new),
        'lost': lost,
        'renamed': renamed,
        'new_content': new_content,
        'moved_in': moved_in,
        'changed': [{'path': k, 'old_size': old[k][0], 'new_size': new[k][0],
                     'delta': new[k][0] - old[k][0]} for k in changed],
    }


def self_test():
    def mk(entries):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, 'w') as z:
            for name, data in entries.items():
                z.writestr(name, data)
        buf.seek(0)
        return zipfile.ZipFile(buf)

    a = mk({'keep.js': 'x', 'gone.json': 'y' * 50, 'grow.js': 'aaa', 'same.txt': 's',
            'chunk-AAA.js': 'same-content', 'old-locale.json': '{"a":1}'})
    b = mk({'keep.js': 'x', 'new.js': 'z', 'grow.js': 'aaaaaaa', 'same.txt': 's',
            'chunk-BBB.js': 'same-content', 'new-locale.json': '{"a":1}'})
    d = diff({n: (len(a.read(n)), hashlib.sha256(a.read(n)).hexdigest()) for n in a.namelist()},
             {n: (len(b.read(n)), hashlib.sha256(b.read(n)).hexdigest()) for n in b.namelist()})
    cases = [
        ('content that vanished is reported as LOST', [r['path'] for r in d['lost']] == ['gone.json']),
        ('a lost file carries its old size', d['lost'][0]['size'] == 50),
        ('a lost data file is classified as an asset', d['lost'][0]['kind'] == 'asset'),
        ('new content is reported', [r['path'] for r in d['new_content']] == ['new.js']),
        ('a changed file is reported with its delta', d['changed'] == [
            {'path': 'grow.js', 'old_size': 3, 'new_size': 7, 'delta': 4}]),
        ('an identical file is not reported', all(r['path'] != 'same.txt' for r in d['changed'])),
        ('a renamed chunk is NOT a loss', 'chunk-AAA.js' in [r['path'] for r in d['renamed']]),
        ('a renamed file names where it went',
         any(r['path'] == 'chunk-AAA.js' and r['now'] == 'chunk-BBB.js' for r in d['renamed'])),
        ('a file whose content already existed is not new content',
         [r['path'] for r in d['moved_in']] == ['chunk-BBB.js', 'new-locale.json']),
        ('a lost file is never also counted as renamed',
         not any(r['path'] == 'gone.json' for r in d['renamed'])),
        ('the counts are the entry counts', (d['old_entries'], d['new_entries']) == (6, 6)),
    ]
    bad = 0
    for name, ok in cases:
        print(('PASS' if ok else 'FAIL') + ' self-test: ' + name)
        bad += 0 if ok else 1
    print('SELF-TEST ' + ('PASSED' if not bad else 'FAILED') + ': %d cases' % len(cases))
    return 0 if not bad else 2


def known_removals(argv):
    """Read --known-removals PATH: one `path  # reason` per line. Returns {path: reason}."""
    if '--known-removals' not in argv:
        return {}
    i = argv.index('--known-removals')
    if i + 1 >= len(argv):
        return {}
    out = {}
    try:
        with open(argv[i + 1], encoding='utf-8') as f:
            for raw in f:
                line, _, reason = raw.partition('#')
                path = line.strip()
                if path:
                    out[path] = reason.strip() or 'no reason given'
    except FileNotFoundError:
        return {}
    return out


def file_sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for block in iter(lambda: f.read(1 << 20), b''):
            h.update(block)
    return h.hexdigest()


def chunk_stem(path):
    """A Vite chunk's name without its content hash: <Stem>-<hash>.js.

    Two chunks can share a stem (this repo ships two called 'web'), so a stem is NOT an identity and the
    lost/new lists must not be read as pairs by position.
    """
    base = path.rsplit('/', 1)[-1]
    m = re.match(r'(.+)-[A-Za-z0-9_-]{8}\.(js|css)$', base)
    return m.group(1) if m else base


def main(argv):
    if '--self-test' in argv:
        return self_test()
    args = [a for a in argv if not a.startswith('--')]
    # The known-removals path is an option value, not one of the two archives.
    if '--known-removals' in argv:
        i = argv.index('--known-removals')
        if i + 1 < len(argv) and argv[i + 1] in args:
            args.remove(argv[i + 1])
    if len(args) != 2:
        print(__doc__.strip().splitlines()[-1], file=sys.stderr)
        return 2
    old_path, new_path = args
    d = diff(manifest(old_path), manifest(new_path))
    if '--json' in argv:
        print(json.dumps(d, indent=1))
    else:
        print('old %s: %d entries  sha256 %s' % (old_path, d['old_entries'], file_sha256(old_path)))
        print('new %s: %d entries  sha256 %s' % (new_path, d['new_entries'], file_sha256(new_path)))
        lost_assets = [r for r in d['lost'] if r.get('kind') == 'asset']
        lost_chunks = [r for r in d['lost'] if r.get('kind') == 'chunk']
        print('\nLOST ASSETS (%d)  <- stable bytes that vanished: the finding' % len(lost_assets))
        for r in lost_assets:
            print('  %10d  %s' % (r['size'], r['path']))
        print('\nLOST CHUNKS (%d)  <- JS/CSS rewritten this build; expected churn' % len(lost_chunks))
        for r in lost_chunks:
            print('  %10d  %s' % (r['size'], r['path']))
        print('\nNEW CONTENT (%d)' % len(d['new_content']))
        for r in d['new_content']:
            print('  %10d  %s' % (r['size'], r['path']))

        # Sizes are only comparable between two chunks with the same stem, and only trustworthy when that
        # stem names ONE file on each side. On the 1.1.13 -> 1.1.14 deposit the reader paired 761 with 3380
        # because both builds carry two chunks called 'web', and read a 4.4x growth that never happened.
        def by_stem(rows):
            g = {}
            for r in rows:
                g.setdefault(chunk_stem(r['path']), []).append(r['size'])
            return g
        so, sn = by_stem(lost_chunks), by_stem(d['new_content'])
        amb = sorted(k for k in set(so) | set(sn) if len(so.get(k, [])) > 1 or len(sn.get(k, [])) > 1)
        if amb:
            print('\nAMBIGUOUS STEMS (%d)  <- a stem naming more than one chunk; do NOT pair the lists by position'
                  % len(amb))
            for k in amb:
                print('  %-20s old %s -> new %s' % (
                    k, ', '.join(str(s) for s in sorted(so.get(k, []))) or '-',
                    ', '.join(str(s) for s in sorted(sn.get(k, []))) or '-'))
        print('\nrenamed (%d), moved in (%d) - same bytes, new name, not losses'
              % (len(d['renamed']), len(d['moved_in'])))
        print('\nCHANGED (%d)' % len(d['changed']))
        for r in d['changed']:
            print('  %+9d  %s  (%d -> %d)' % (r['delta'], r['path'], r['old_size'], r['new_size']))
    if '--fail-on-removed' in argv:
        # A removal can be legitimate - a guide retired, a font replaced. The way to say so is a line in the
        # known-removals file with a reason, and the gate passes. Without that line it fails, which is what
        # keeps the check alive: the alternative is somebody disabling it the first time it is inconvenient.
        allowed = known_removals(argv)
        gone = [r for r in d['lost'] if r.get('kind') == 'asset']
        excused = [r for r in gone if r['path'] in allowed]
        for r in excused:
            print('\nEXPECTED REMOVAL: %s - %s' % (r['path'], allowed[r['path']]), file=sys.stderr)
        gone = [r for r in gone if r['path'] not in allowed]
        if gone:
            print('\nFAIL: %d asset(s) disappeared from the newer build' % len(gone), file=sys.stderr)
            for r in gone:
                print('  %10d  %s' % (r['size'], r['path']), file=sys.stderr)
            print('If one of these is meant to go, add it to docs/known-removals.txt with a reason.', file=sys.stderr)
            return 1
    if '--fail-on-removed-all' in argv and d['lost']:
        print('\nFAIL: %d entries disappeared (chunks included)' % len(d['lost']), file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))

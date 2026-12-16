#!/usr/bin/env python3
"""PrintReady AI build step (Python standard library only).

Reads the page templates in src/pages/*.html, replaces every marker
    @@INLINE js/xyz.js@@     with the file's text (from src/)
    @@IMG name.png@@         with a base64 data URI of src/img/name.png
    @@VERSION@@              with VERSION below
and writes the standalone pages (index, dashboard, studio, login, showcase .html)
next to this file.  Run:  python build.py
"""
import base64, json, os, re, sys, time

VERSION = 50          # <- bump this every version; shown in the green "build vNN loaded" badge

HERE = os.path.dirname(os.path.abspath(__file__))              # frontend/
BACK = os.path.join(os.path.dirname(HERE), 'backend')          # backend/ (only read for the Showcase statistics)
SRC = os.path.join(HERE, 'src')
PAGES = ['index', 'dashboard', 'studio', 'login', 'showcase', 'simulator']


def read(rel):
    with open(os.path.join(SRC, rel), encoding='utf-8', newline='') as f:
        return f.read()


def project_stats():
    """Facts about the hand-written source, counted fresh on every build (shown on the Showcase page)."""
    names = {'.py': 'Python', '.js': 'JavaScript', '.css': 'CSS', '.html': 'HTML'}
    paths = [os.path.join(BACK, 'server.py'), os.path.join(HERE, 'build.py'), os.path.join(BACK, 'virtual_printer.py')]
    for root, _, files in os.walk(SRC):
        paths += [os.path.join(root, f) for f in files]
    loc, kb, nfiles = {}, 0, 0
    for p in paths:
        lang = names.get(os.path.splitext(p)[1].lower())
        if not lang:
            continue
        with open(p, encoding='utf-8', errors='ignore') as f:
            text = f.read()
        loc[lang] = loc.get(lang, 0) + sum(1 for ln in text.splitlines() if ln.strip())
        kb += len(text.encode('utf-8')) / 1024
        nfiles += 1
    with open(os.path.join(BACK, 'server.py'), encoding='utf-8') as f:
        routes = set(re.findall(r'/api/[a-z]+(?:/[a-z]+)?', f.read()))
    return {'loc': loc, 'totalLoc': sum(loc.values()), 'kb': round(kb), 'files': nfiles, 'pages': len(PAGES),
            'routes': len(routes), 'releases': VERSION - 31,
            'built': time.strftime('%d %b %Y')}


def build_page(name, version):
    text = read(os.path.join('pages', name + '.html'))
    text = re.sub(r'@@INLINE ([\w./-]+)@@', lambda m: read(m.group(1)), text)

    def img(m):
        with open(os.path.join(SRC, 'img', m.group(1)), 'rb') as f:
            return 'data:image/png;base64,' + base64.b64encode(f.read()).decode()
    text = re.sub(r'@@IMG ([\w.-]+)@@', img, text)
    text = text.replace('@@VERSION@@', str(version))
    text = text.replace('@@STATS@@', json.dumps(project_stats()).replace('</', '<\\/'))
    left = re.findall(r'@@(?:INLINE|IMG)[^@]*@@', text)
    if left:
        sys.exit('Unresolved marker in %s: %s' % (name, left[0]))
    return text


def main():
    version = int(sys.argv[1]) if len(sys.argv) > 1 else VERSION
    for name in PAGES:
        out = build_page(name, version)
        with open(os.path.join(HERE, name + '.html'), 'w', encoding='utf-8', newline='') as f:
            f.write(out)
        print('built %s.html (%d KB)' % (name, len(out.encode('utf-8')) // 1024))
    print('PrintReady build v%d done.' % version)


if __name__ == '__main__':
    main()

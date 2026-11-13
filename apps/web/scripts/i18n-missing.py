"""Lists page texts wrapped in tr('...') that have no English in src/i18n/en-strings.ts.
Run from apps/web:  python scripts/i18n-missing.py   (exit code 1 when something is missing)."""
import pathlib
import re
import sys

SRC = pathlib.Path(__file__).resolve().parent.parent / 'src'
LIT = r"'((?:[^'\\\n]|\\.)*)'"
keys = set(re.findall(r"^\s*" + LIT + r":", (SRC / 'i18n' / 'en-strings.ts').read_text(encoding='utf-8'), re.M))
missing = {}
for f in SRC.rglob('*.ts*'):
    if 'i18n' in f.parts:
        continue
    for m in re.finditer(r"\btr\(" + LIT, f.read_text(encoding='utf-8')):
        if m.group(1) not in keys:
            missing.setdefault(m.group(1), f.relative_to(SRC).as_posix())
for text, where in sorted(missing.items(), key=lambda x: x[1]):
    print(f'{where}\t{text}')
print(f'missing: {len(missing)}', file=sys.stderr)
sys.exit(1 if missing else 0)

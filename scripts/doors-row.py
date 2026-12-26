#!/usr/bin/env python3
"""Turn artifacts/door.json into one readable row and a verdict.

A door that lands on the account screen, or on a home screen whose tabs are dead, is a failure; a run that
never wrote door.json is a failure with its own sentence, because an empty artifact is not a pass.
"""
import json, sys

path = sys.argv[1] if len(sys.argv) > 1 else 'artifacts/door.json'
# The artifact carries the preflight's printed lines and then one JSON row, so the file is not itself JSON.
# Read the last line that parses: a row is a row, and the diagnostics above it are the evidence for it.
d = None
try:
    for line in open(path, encoding='utf-8').read().splitlines():
        line = line.strip()
        if not line.startswith('{'):
            continue
        try:
            d = json.loads(line)
        except Exception:
            continue
except Exception as e:
    print(f"::error::no readable {path}: {e}")
    sys.exit(1)
if d is None:
    print(f"::error::no row in {path}: the driver wrote diagnostics but no verdict line")
    sys.exit(1)

print(f"ROW door={d['mode']} app_language={d.get('appLanguage')} landed={'home' if d['home'] else 'NOT HOME'} "
      f"account_screen={'YES' if d['wall'] else 'no'} tabs={d['tabCount']} "
      f"tab_click_changed_screen={d['tab_click_changed_screen']} home_returned={d['home_click_returned']}")
print('tabs: ' + ' | '.join(d.get('tabs') or []))
print('steps: ' + ' ; '.join(d.get('steps') or []))
print('body: ' + (d.get('bodyStart') or '')[:180])

bad = []
# A driver that accepts two languages still assumes there are two. The durable check is that the app came
# up in the DEVICE's language: unknown means neither set of labels matched, which is a third language or a
# screen nobody predicted, and either way it is not a pass.
if d.get('appLanguage') not in ('ar', 'en'):
    bad.append('the app came up in a language the driver does not know: %r' % d.get('appLanguage'))
if d['wall']: bad.append('the account screen was shown after the door')
if not d['home']: bad.append('did not land on home')
if d['tabCount'] < 5: bad.append('only %d tabs live' % d['tabCount'])
if not d['tab_click_changed_screen']: bad.append('clicking a tab did not change the screen')
if not d['home_click_returned']: bad.append('could not return home by the tab')
for b in bad:
    print('::error::' + b)
sys.exit(1 if bad else 0)

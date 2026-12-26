# What the emulator runner has to carry before condition 2 can be called met

Condition 2 is "the same in the browser and on an Android emulator". Right now the emulator sweep is a **nearby
sweep**: it walks the screens, and a screen that opened is scored as if it had been used. Until the three things
below are in the runner, no emulator number may be compared with the browser's 134 of 136, and condition 2 stays
open.

This is a specification, not a result. Nothing here has been run on a device.

---

## 1. The classifier

The browser sweep does not score a screen by whether it opened. It opens the screen, presses each control in turn,
and records what the app did about it. A row is EXERCISED only when one of these held, and the row carries which one:

| condition | recorded as | meaning |
| --- | --- | --- |
| the pressed control's own state changed (`aria-selected`, `aria-pressed`, `aria-checked`, `class`, `data-state`) | `ownChanged` | the control answered |
| the screen's text changed by 20 characters or more | `delta >= 20` | the screen answered |
| a control's label changed | `stateChanged` | the control answered visibly |
| the fingerprint changed **and** the screen had already stopped changing before the press | `fpChanged` | something on screen answered, and it was not a settle still in flight |
| the text changed but the fingerprint did not, and the change is not a clock | `numericCredit` | a counter or a value answered |

Otherwise the row is OPENED. The rules exist because the expensive mistake runs the other way: a screen that was
still settling when the press landed would otherwise be credited as exercised. That is why the fingerprint must be
stable before the press, and why a clock ticking is excluded from credit.

Two further rules the runner has to keep:

- **A press that lands nowhere is not a dead screen.** Five rows on 1.1.13 were scored opened-only because the
  instrument pressed the wrong element. Each of those was re-driven by hand and answered. The emulator runner needs
  the same escape hatch: a named press on a named control, with the diff recorded.
- **Buckets stay apart.** Exercised, opened-only and reading-only are three separate numbers. Guest and signed-in
  sets are never blended. Any inherited number says which build it came from.

## 2. The five specific-control rows

These are the rows where "it opened" tells you nothing, and where the browser answer is known on 1.1.15. The runner
must drive each and record the before and after text:

| screen | control | what must be recorded | browser answer on 1.1.15 |
| --- | --- | --- | --- |
| خطوات الصلاة بالصوت | «التالي» | the step line before and after | «الخطوة ١ من ٨…» → «الخطوة ٢ من ٨ القيام وقراءة الفاتحة» |
| بطاقات الوضوء والصلاة للأطفال | «التالي» | the card number before and after | «١ من ٧ النية والتسمية» → «٢ من ٧ غسل الكفين» |
| الوضوء (خطوات مصورة) | «التالي» | the step line before and after | «الخطوة ١ من ٧…» → «الخطوة ٢ من ٧: غسل الكفين» |
| المصحف ثلاثي الأبعاد | surah 106 in the 114-surah select | the page text before and after | «قريش لِإِيلَٰفِ قُرَيْشٍ ﴿١﴾…»; 1809 → 1652 chars |
| دفتر الدروس | title + note, then «حفظ»; then reload | the note in the list, before and after the reload | saved, list true, 297 → 328 chars, still true after reload |

The fifth row is the one the browser nearly got wrong: the hand-drive's fill did not reach the field and the save
did not land, which looks exactly like a dead screen. The probe on the same build showed the save working. The
emulator runner needs the same second instrument, or it will report a device bug that is its own typing.

## 3. The reading strings

`reading-expectations.json` holds 46 screens and 132 strings, frozen from the app's own bundle. A reading screen is
exercised when **every** frozen string for it is present in the page text — not when the screen opened, and not when
the page has text, because a screen that failed to load its content has both.

The runner carries that file and the same rule. On 1.1.15 the browser instrument scores 46 of 46, all 132 strings
present, so a device run that scores lower is naming a real device-side difference rather than a stricter ruler.

## 4. What the emulator adds that the browser cannot

The point of condition 2 is not a second browser. These are the rows where the device is the only place the answer
exists, and they belong in the same run:

- audio actually playing (التجويد عملياً, خطوات الصلاة بالصوت): `audioEls: 1, paused: [false]`, not a screen that
  rendered a player
- the Android back button, including from a screen reached by a deep link
- the permission prompt for location, and what the app shows when it is declined (that is condition 6's
  المساجد القريبة row)
- notification permission and a delivered notification
- the share sheet, and what leaves the app when it is used
- the app's own motion switch with the OS animation scale at 0 and at 1 (the CSS half is verified in a browser on
  1.1.15; the device is where the OS scale and the app switch meet)

## 5. What would make condition 2 met

A run on an emulator, against a hash-checked 1.1.15 or later, that carries the classifier, the five control rows and
the reading strings, and that records the device-only rows above with their answers. Until then: **NOT MET**, and
the emulator numbers stay a nearby sweep.

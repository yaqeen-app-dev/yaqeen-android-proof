(async () => {
  // Youssef, 12 Dec 2026: on an Arabic screen the surah header printed «The Cow · مدنية · ٢٨٦ آية»
  // above «البقرة». One name, in the language of the screen - the same rule the citations follow - and
  // in English the Arabic name must not appear either.
  //
  // Three questions this row answers about itself:
  //  1. Can it pass while measuring nothing? No: it must find the header of a named surah, read its own
  //     text, and find the surah's verses under it; a missing header fails instead of passing.
  //  2. Does it own its starting state? Yes: it opens the reader on surah 2 itself and reads the app's own
  //     language from the document, so the Arabic rule is only applied to an Arabic screen.
  //  3. Does what it looks for prove it is on the right screen? It requires the header card, the surah's
  //     own name in the title, and Arabic verse text below, so a half-drawn screen cannot pass.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const go = (v) => { try { window.__yaqeenGo(v); return true; } catch { return false; } };
  const txt = () => document.body.innerText || '';

  if (!go({ name: 'reader', surah: 2 })) return { ok: false, why: 'the app refused the reader route', href: location.hash };
  // 1.1 draws the surah as one mushaf flow, so the verses are verse numbers ('.mushaf-num') rather than a
  // block per ayah; the card layout still uses '.ayah-text'. Either one means the surah itself has loaded.
  const loaded = () => document.querySelector('.reader .mushaf-num, .reader .ayah-text');
  for (let i = 0; i < 30 && !loaded(); i++) await wait(400);
  await wait(600);

  const lang = document.documentElement.lang || 'ar';
  const ar = lang === 'ar';
  const card = document.querySelector('.reader .card.gold');
  if (!card) return { ok: false, why: 'no surah header card on the reader', lang, href: location.hash, screen: txt().slice(0, 200) };
  const lines = [...card.querySelectorAll('.tiny')].map((e) => (e.textContent || '').replace(/\s+/g, ' ').trim());
  const titleEl = [...card.querySelectorAll('div')].find((e) => e.children.length === 0 && (e.textContent || '').trim());
  const title = (titleEl ? titleEl.textContent : '').replace(/\s+/g, ' ').trim();
  const line = lines[0] || '';
  // The name belongs in the title, once. Counting it in the whole card is what catches a second copy
  // sneaking back in beside it, whichever language that copy is in.
  const cardText = (card.textContent || '').replace(/\s+/g, ' ');
  const nameCopies = ar ? (cardText.match(/البقرة/g) || []).length : (cardText.match(/The Cow/g) || []).length;
  const bodyText = (document.querySelector('.reader .ayah-text') || document.querySelector('.reader .card.twopage') || {}).textContent || '';

  const out = {
    ok: false, lang, header: line, title: title.slice(0, 40),
    latin: line.match(/[A-Za-z]+/g) || [], nameCopies,
    body: /[\u0600-\u06FF]/.test(bodyText), href: location.hash,
  };
  if (!out.body) { out.why = 'the surah verses never rendered, so the header was not read on a real surah screen'; return out; }
  if (ar && !/البقرة/.test(title)) { out.why = 'the title does not name البقرة in Arabic'; return out; }
  if (nameCopies !== 1) { out.why = 'the surah name appears ' + nameCopies + ' times in the header, not once'; return out; }
  if (ar && out.latin.length) { out.why = 'the Arabic header carries Latin text: ' + out.latin.join(' '); return out; }
  if (!ar) {
    if (!/The Cow/.test(title)) { out.why = 'the English title does not carry the English name'; return out; }
    if (/[\u0600-\u06FF]/.test(line + title)) { out.why = 'the English header carries the Arabic name: ' + title + ' / ' + line; return out; }
  }
  out.ok = true;
  return out;
})()

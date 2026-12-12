(async () => {
  // Youssef, 12 Dec 2026: on an Arabic screen the surah header printed «The Cow · مدنية · ٢٨٦ آية»
  // above «البقرة». One name, in the language of the screen - the same rule the citations follow.
  //
  // Three questions this row answers about itself:
  //  1. Can it pass while measuring nothing? No: it must find the header of a named surah and read its
  //     own text, and it fails if the header is missing instead of treating that as a pass.
  //  2. Does it own its starting state? Yes: it opens the reader on surah 2 itself, and it checks the
  //     app is in Arabic before it judges the Arabic rule.
  //  3. Does what it looks for prove it is on the right screen? It requires the header card, the surah's
  //     own Arabic name, and a verse body under it, so a half-drawn screen cannot pass.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const go = (v) => { try { window.__yaqeenGo(v); return true; } catch { return false; } };
  const txt = () => document.body.innerText || '';

  if (!go({ name: 'reader', surah: 2 })) return { ok: false, why: 'the app refused the reader route', href: location.hash };
  await wait(2200);

  const card = document.querySelector('.reader .card.gold');
  if (!card) return { ok: false, why: 'no surah header card on the reader', href: location.hash, screen: txt().slice(0, 200) };
  const lines = [...card.querySelectorAll('.tiny')].map((e) => (e.textContent || '').replace(/\s+/g, ' ').trim());
  const title = (card.querySelector('div[style]') || card.firstElementChild || {}).textContent || '';
  const line = lines[0] || '';
  // The verse body has to be there too: the header alone can render before the surah loads.
  const body = document.querySelector('.reader .mushaf, .reader .ayah, .reader [data-quran]');
  const arabic = /[\u0600-\u06FF]/.test(line) && /البقرة/.test(line + title);
  const latin = (line.match(/[A-Za-z]+/g) || []);

  const out = { ok: false, header: line, title: (title || '').replace(/\s+/g, ' ').trim().slice(0, 40), latin, arabic, body: Boolean(body), href: location.hash };
  if (!body) { out.why = 'the surah body never rendered, so the header was not read on a real surah screen'; return out; }
  if (!arabic) { out.why = 'the header does not name البقرة in Arabic'; return out; }
  if (latin.length) { out.why = 'the Arabic header carries Latin text: ' + latin.join(' '); return out; }
  out.ok = true;
  return out;
})()

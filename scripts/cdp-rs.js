(async () => {
  // R1-R14 were listed as "built" and never verified anywhere. Each gets opened and read here; a
  // browser pass is browser evidence, not device proof.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const text = () => document.body.innerText || '';
  // A label that a copy pass lengthens must not stop a click: run 48255179360 lost five channel rows
  // to an exact-text chip match after «المسجد النبوي» became «أذان من المسجد النبوي (تسجيل)». Exact
  // first, then the shortest button whose text contains the label; the route is reported.
  const findBtn = (label) => {
    const list = [...document.querySelectorAll('button')].filter((b) => (b.textContent || '').trim());
    const exact = list.find((b) => (b.textContent || '').trim() === label);
    if (exact) return { el: exact, route: 'exact' };
    const near = list
      .filter((b) => (b.textContent || '').includes(label))
      .sort((a, c) => (a.textContent || '').trim().length - (c.textContent || '').trim().length)[0];
    return near ? { el: near, route: 'substring' } : null;
  };

  const outRoute = {};
  const clickTab = async (label) => {
    const hit = findBtn(label);
    if (!hit) return false;
    hit.el.click();
    await wait(900);
    outRoute[label] = hit.route;
    return true;
  };
  const out = {};
  // R1 places of prostration
  window.__yaqeenGo({ name: 'sajdah' }); await wait(900);
  out.R1 = { ok: text().includes('مواضع سجود التلاوة'), sample: text().slice(0, 90) };
  // R2 juz + manzil, R3 revelation order (Quran index)
  window.__yaqeenGo({ name: 'quranindex' }); await wait(900);
  const juzOk = text().includes('الأجزاء');
  // The app prints Arabic-Indic digits inside an Arabic sentence (the digit rule), so counting the
  // cards with an ASCII-only /^\d+\./ found 0 of 30 juz and 0 of 7 manzil while «١. الفاتحة» was on
  // screen (run 48393649626). The card count is unchanged; the digit class now covers both scripts.
  const startRows = () => [...document.querySelectorAll('.card .tiny')].filter((e) => /^[0-9\u0660-\u0669]+\./.test((e.textContent || '').trim())).length;
  const juzCards = startRows();
  const manzilClicked = await clickTab('المنازل السبعة');
  // Seven manzils: the tab renders one card per start, each with its verse. Counting them is the
  // honest check; the row text itself carries no "المنزل" word to look for.
  const manzilCards = startRows();
  const manzilOk = manzilClicked && manzilCards === 7 && juzCards === 30;
  const orderClicked = await clickTab('ترتيب النزول');
  const orderOk = /مكية|مدنية/.test(text());
  out.R2 = { ok: juzOk && manzilClicked && manzilOk, juzOk, juzCards, manzilCards };
  out.R3 = { ok: orderClicked && orderOk, orderClicked, orderOk };
  // R4 the Quran in numbers
  window.__yaqeenGo({ name: 'qnumbers' }); await wait(900);
  // Same digit class: the screen's figures are «١٢٣» in Arabic, which \d cannot match.
  out.R4 = { ok: /[0-9\u0660-\u0669]/.test(text()) && text().length > 60, sample: text().slice(0, 80) };
  // R5..R14 the QuranLab tabs
  const lab = [
    ['R5', 'السور بالطول', /آية|كلمة/],
    ['R6', 'أكثر الكلمات تكرارًا', /[0-9\u0660-\u0669]/],
    ['R7', 'كلمة «الله»', /الله/],
    ['R8', 'أطول وأقصر الآيات', /الأطول/],
    ['R9', 'كلمات كل جزء', /الجزء/],
    ['R10', 'مدة القراءة', /دقيقة/],
    ['R11', 'حرف ختام الآيات', /·/],
    ['R12', 'أحجام السور', /قصيرة/],
    ['R13', 'قارن بين سورتين', /الآيات/],
    ['R14', 'أول آية وآخر آية', /الآية الأولى/],
  ];
  for (const [key, label, re] of lab) {
    window.__yaqeenGo({ name: 'qlab' }); await wait(900);
    const clicked = await clickTab(label);
    const ok = clicked && re.test(text());
    out[key] = { ok, clicked, sample: text().slice(0, 60).replace(/\s+/g, ' ') };
  }
  const failed = Object.entries(out).filter(([, v]) => !v.ok).map(([k]) => k);
  return { ok: failed.length === 0, failed, out };
})()

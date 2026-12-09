(async () => {
  // Row 9 device proof: the reader must play all four playable reciters end to end. For each one,
  // set the reader's own reciter control, start playback from the ayah play button, and read the
  // real <audio> element: a source from that reciter's folder and a currentTime that moved.
  const wait0 = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__yaqeenGo({ name: 'reader', surah: 1 });
  await wait0(1800);
  const ids = ['Alafasy_128kbps', 'Husary_128kbps', 'Minshawy_Murattal_128kbps', 'Abdul_Basit_Murattal_192kbps'];
  const sel = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => ids.includes(o.value)));
  const audio = document.querySelector('audio');
  const playBtn = () => [...document.querySelectorAll('button')].find((b) => /تشغيل الآية|Play ayah/.test(b.getAttribute('aria-label') || ''));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  if (!sel || !audio) return { ok: false, why: sel ? 'no audio element' : 'no reciter control', href: location.hash };
  const out = [];
  for (const id of ids) {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(sel, id);
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(600);
    const b = playBtn();
    if (!b) { out.push({ id, ok: false, why: 'no play button' }); continue; }
    // The reader restarts the current ayah with the new reciter as soon as the reciter control changes
    // while an ayah is playing (Reader.tsx: onChange calls playAyah with the new id). Clicking play after
    // that lands on a button that is already playing and pauses it. Run 48375316312's api-30 job lost
    // three of four reciters exactly that way: each had its own src, readyState 4, and was paused at
    // 0.0 s. Press play only when the element is really paused, and record which of the two happened.
    let clicked = false;
    if (audio.paused) { b.click(); clicked = true; }
    // A fixed 9 s window was enough for three reciters and not for the first: on 1.0.50's api34 run the
    // Alafasy file had the right src, was not paused and had no error, but readyState was 1 (metadata
    // only), so it was still buffering when the row gave up. The first file pays for DNS, TLS and an
    // uncached mp3; the next three ride the warm connection. Wait for the element to be able to play,
    // then for the clock to move, and only call it a failure when neither happens.
    for (let i = 0; i < 20 && audio.readyState < 3; i++) await wait(1000);
    for (let i = 0; i < 12 && audio.currentTime <= 0.4; i++) await wait(1000);
    out.push({
      id,
      src: (audio.currentSrc || audio.src || '').slice(0, 120),
      t: Math.round(audio.currentTime * 10) / 10,
      paused: audio.paused,
      ready: audio.readyState,
      err: audio.error ? audio.error.code : null,
      clicked,
      ok: (audio.currentSrc || audio.src || '').includes('/' + id + '/') && audio.currentTime > 0.4,
    });
    audio.pause();
    await wait(400);
  }
  return { ok: out.every((r) => r.ok), out };
})()

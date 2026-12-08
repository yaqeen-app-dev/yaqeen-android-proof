(async () => {
  // QA pass 22, first half: the tasbih goal used to be the screen's own state, so a reload put it back
  // to 33 while the count survived. Set the goal to 99 the way the screen sets it, read what the screen
  // shows, then reload so the second half can see what survived.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__yaqeenTest.update({ tasbihTarget: 99 });
  window.__yaqeenGo({ name: 'tasbih' });
  let text = '';
  for (let i = 0; i < 16; i++) {
    await wait(500);
    const tiny = [...document.querySelectorAll('.tiny')].map((d) => (d.textContent || '').trim());
    text = tiny.find((t) => /^\d+\s*\/\s*\d+$/.test(t)) || '';
    if (text) break;
  }
  const goal = Number((text.split('/')[1] || '').trim());
  setTimeout(() => location.reload(), 60);
  return { ok: goal === 99, counter: text, goal };
})()

(async () => {
  // QA pass 22, second half: after the reload, the screen has to come back counting to the goal that
  // was set, with that goal's pill marked. Then the goal goes back to 33 so the rest of the tour is
  // unaffected.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__yaqeenGo({ name: 'tasbih' });
  let text = '';
  for (let i = 0; i < 16; i++) {
    await wait(500);
    const tiny = [...document.querySelectorAll('.tiny')].map((d) => (d.textContent || '').trim());
    text = tiny.find((t) => /^\d+\s*\/\s*\d+$/.test(t)) || '';
    if (text) break;
  }
  const goal = Number((text.split('/')[1] || '').trim());
  const active = [...document.querySelectorAll('.pill.active')].map((d) => (d.textContent || '').trim());
  window.__yaqeenTest.update({ tasbihTarget: 33 });
  return { ok: goal === 99 && active.includes('99'), counter: text, goal, active };
})()

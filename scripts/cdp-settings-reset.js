(async () => {
  // Put the two keys these rows use back to their defaults so later screens see a normal app.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const own = () => Object.keys(localStorage)
    .filter((k) => k.indexOf('yaqeen.settings.v1') === 0 && k.indexOf(':pulled') < 0)
    .sort().pop() || null;
  const read = () => { try { return JSON.parse(localStorage.getItem(own()) || 'null'); } catch (e) { return null; } };
  window.__yaqeenTest.update({ tasbihTarget: 33, tasbih: 0 });
  let j = read();
  for (let i = 0; i < 30 && !(j && j.tasbihTarget === 33); i++) { await wait(100); j = read(); }
  return { ok: !!j && j.tasbihTarget === 33, tasbihTarget: j ? j.tasbihTarget : null, tasbih: j ? j.tasbih : null };
})()

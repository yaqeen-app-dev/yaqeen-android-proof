(async () => {
  // The goal a person sets, through the same writer the screen uses, then the stored value read back.
  // No reload here: the row reloads on its own so this artifact shows the value before the pull lands.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const own = () => Object.keys(localStorage)
    .filter((k) => k.indexOf('yaqeen.settings.v1') === 0 && k.indexOf(':pulled') < 0)
    .sort().pop() || null;
  const read = () => { try { return JSON.parse(localStorage.getItem(own()) || 'null'); } catch (e) { return null; } };
  window.__yaqeenTest.update({ tasbihTarget: 99 });
  let j = read();
  for (let i = 0; i < 30 && !(j && j.tasbihTarget === 99); i++) { await wait(100); j = read(); }
  return { ok: !!j && j.tasbihTarget === 99, key: own(), tasbihTarget: j ? j.tasbihTarget : null };
})()

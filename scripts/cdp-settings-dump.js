(() => {
  // Read the stored settings themselves, not the screen. In 48267883312 the tasbih screen showed the
  // new goal while the stored value was already gone, so the screen cannot be the evidence here.
  const all = Object.keys(localStorage).filter((k) => k.indexOf('yaqeen.settings.v1') === 0);
  const own = all.filter((k) => k.indexOf(':pulled') < 0).sort();
  const k = own.length ? own[own.length - 1] : null;
  let j = null;
  let pulled = null;
  try { j = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { j = null; }
  try { pulled = JSON.parse(localStorage.getItem((k || '') + ':pulled') || 'null'); } catch (e) { pulled = null; }
  return {
    ok: !!j && !!k,
    key: k,
    keys: all,
    tasbihTarget: j ? j.tasbihTarget : null,
    tasbih: j ? j.tasbih : null,
    pulledTarget: pulled ? pulled.tasbihTarget : null,
    pulledTasbih: pulled ? pulled.tasbih : null,
  };
})()

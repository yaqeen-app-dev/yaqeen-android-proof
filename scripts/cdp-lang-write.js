(async () => {
  // QA pass 20, first half: a language written straight into the saved key used to run the app
  // half-translated. Save what the app runs in now, write fr into both stores it reads (the device key
  // and the account's own store), then reload. The read half is a separate step after the page returns,
  // and it puts the original language back so the rest of the flow keeps its Arabic taps.
  const backup = { device: null, accounts: {} };
  try {
    backup.device = localStorage.getItem('yaqeen.device.lang');
    localStorage.setItem('qa20.langBackup', JSON.stringify(backup));
    localStorage.setItem('yaqeen.device.lang', 'fr');
  } catch {
    return { ok: false, why: 'storage blocked' };
  }
  const wrote = [];
  for (const k of Object.keys(localStorage)) {
    if (!k.startsWith('yaqeen.settings.v1')) continue;
    try {
      const raw = localStorage.getItem(k) || '{}';
      const v = JSON.parse(raw);
      backup.accounts[k] = raw;
      v.lang = 'fr';
      localStorage.setItem(k, JSON.stringify(v));
      wrote.push(k);
    } catch {
      /* leave an unreadable store alone */
    }
  }
  localStorage.setItem('qa20.langBackup', JSON.stringify(backup));
  // Reload after returning, so the tool gets its answer before the page goes away.
  setTimeout(() => location.reload(), 50);
  return { device: 'fr', accounts: wrote.length };
})()

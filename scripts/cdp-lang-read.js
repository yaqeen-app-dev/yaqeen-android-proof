(async () => {
  // QA pass 20, second half: after the reload the app must not be running in French. Read the language
  // the document carries and the words on the screen, then put the original language back and reload, so
  // the steps after this one still find the Arabic screen they tap.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let lang = '';
  for (let i = 0; i < 24; i++) {
    await wait(500);
    lang = document.documentElement.lang || '';
    if (lang) break;
  }
  const body = document.body.innerText || '';
  const storedWhileFrench = localStorage.getItem('yaqeen.device.lang');
  // French words only a French screen prints, and that neither the Arabic nor the English screen carries.
  const frenchVisible = /Réglages|Paramètres|Prière|Coran|Famille|Enregistrer/.test(body);
  const result = {
    ok: (lang === 'en' || lang === 'ar') && !frenchVisible,
    lang,
    storedDevice: storedWhileFrench,
    frenchVisible,
    sample: body.slice(0, 180),
  };
  try {
    const backup = JSON.parse(localStorage.getItem('qa20.langBackup') || 'null');
    if (backup) {
      if (backup.device) localStorage.setItem('yaqeen.device.lang', backup.device);
      else localStorage.removeItem('yaqeen.device.lang');
      for (const [k, raw] of Object.entries(backup.accounts || {})) localStorage.setItem(k, String(raw));
      localStorage.removeItem('qa20.langBackup');
      result.restored = backup.device || '(none)';
      setTimeout(() => location.reload(), 50);
    }
  } catch {
    result.restored = 'failed';
  }
  return result;
})()

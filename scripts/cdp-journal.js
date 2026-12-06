(async () => {
  // Row 103, first half: write a journal entry through the real UI and read what the app stored.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const SENT = 'SENTINEL-PLAINTEXT-42';
  const PASS = 'correct horse battery';
  const setVal = (el, v) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const clickText = (t) => {
    const b = [...document.querySelectorAll('button')].find((x) => (x.textContent || '').includes(t));
    if (b) { b.click(); return true; }
    return false;
  };
  try { localStorage.removeItem('yq_private_journal_v1'); } catch { /* ignore */ }
  window.__yaqeenGo({ name: 'freedom' });
  await wait(700);
  if (!clickText('يوميات خاصة')) return { ok: false, why: 'no journal tab' };
  await wait(400);
  const pass = document.querySelector('input[type=password]');
  if (!pass) return { ok: false, why: 'no passphrase field' };
  setVal(pass, PASS);
  await wait(200);
  if (!clickText('فتح')) return { ok: false, why: 'no open button' };
  await wait(600);
  const ta = document.querySelector('textarea');
  if (!ta) return { ok: false, why: 'no journal textarea' };
  setVal(ta, SENT);
  await wait(200);
  if (!clickText('حفظ مشفّراً')) return { ok: false, why: 'no save button' };
  await wait(1200);
  const blob = localStorage.getItem('yq_private_journal_v1') || '';
  const parts = blob.split('.');
  const looksCipher = parts.length === 3 && parts.every((p) => p.length > 8 && /^[A-Za-z0-9+/=]+$/.test(p));
  return {
    ok: looksCipher && !blob.includes(SENT),
    parts: parts.length,
    bytes: blob.length,
    hasPlaintext: blob.includes(SENT),
    head: blob.slice(0, 24),
  };
})()

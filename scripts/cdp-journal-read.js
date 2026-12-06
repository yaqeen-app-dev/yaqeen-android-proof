(async () => {
  // Row 103, second half, after the app was restarted: the entry must still be there and must still
  // decrypt with the same passphrase. Reading the textarea proves both, because the app only fills
  // it from a successful AES-GCM decrypt of the stored blob.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const PASS = 'correct horse battery';
  const SENT = 'SENTINEL-PLAINTEXT-42';
  const setVal = (el, v) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const clickText = (t) => {
    const b = [...document.querySelectorAll('button')].find((x) => (x.textContent || '').includes(t));
    if (b) { b.click(); return true; }
    return false;
  };
  const blobBefore = localStorage.getItem('yq_private_journal_v1') || '';
  window.__yaqeenGo({ name: 'freedom' });
  await wait(700);
  if (!clickText('يوميات خاصة')) return { ok: false, why: 'no journal tab' };
  await wait(400);
  const pass = document.querySelector('input[type=password]');
  if (!pass) return { ok: false, why: 'no passphrase field (journal already open?)' };
  setVal(pass, PASS);
  await wait(200);
  if (!clickText('فتح')) return { ok: false, why: 'no open button' };
  await wait(900);
  const ta = document.querySelector('textarea');
  const text = ta ? ta.value : '';
  return { ok: text.includes(SENT) && blobBefore.length > 40, restored: text.includes(SENT), stored: blobBefore.length };
})()

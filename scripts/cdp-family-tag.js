(async () => {
  // QA pass 20: the short code under the name on the account header. His spec asks for it, and until now
  // the account screen showed no code at all until a child pressed the button to mint one. Read the
  // element the screen renders (it carries its own label), and read what the tag looks like there.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__yaqeenGo({ name: 'account' });
  const pick = () => document.querySelector('[aria-label="Family ID"], [aria-label="معرّف العائلة"]');
  let el = null;
  for (let i = 0; i < 12; i++) {
    await wait(700);
    el = pick();
    if (el) break;
  }
  const body = document.body.innerText || '';
  const tag = el ? (el.textContent || '').trim() : '';
  return {
    ok: /^YQ-[A-Z0-9]{5}$/.test(tag),
    tag,
    labelled: !!el,
    // The sentence that says what the tag is, so nobody reads it as the linking code.
    explains: /معرّف ثابت|fixed ID/i.test(body),
    // The name line sits above it on the same card.
    signedIn: /YQ-[A-Z0-9]{5}/.test(body),
    sample: body.slice(0, 220),
  };
})()

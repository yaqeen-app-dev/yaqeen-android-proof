(async () => {
  // Youssef, 12 Dec 2026: the share card's footer printed «سورة الرعد · 28» - a Latin ayah number on a
  // card whose own medallions are Arabic-Indic. The card is drawn on a canvas, so there is no DOM to
  // read: this row records every fillText the app makes from the moment it is installed, opens the card
  // screen, and reads the caption the app actually painted.
  //
  // Three questions this row answers about itself:
  //  1. Can it pass while measuring nothing? No: it fails unless it catches a caption that starts with
  //     «سورة» and carries a number, so a hook that records nothing is a failure, not a pass.
  //  2. Does it own its starting state? Yes: it installs its own recorder, then opens the card screen.
  //  3. Does what it looks for prove it is on the right screen? It requires a painted canvas of the
  //     card's own size, so another screen's canvas cannot answer for it.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const go = (v) => { try { window.__yaqeenGo(v); return true; } catch { return false; } };

  const seen = [];
  const proto = CanvasRenderingContext2D.prototype;
  const orig = proto.fillText;
  proto.fillText = function (t, ...rest) { try { seen.push(String(t)); } catch { /* ignore */ } return orig.call(this, t, ...rest); };

  if (!go({ name: 'cards' })) return { ok: false, why: 'the app refused the cards route' };
  // The card redraws on every change of pick, so give it a few chances to paint.
  for (let i = 0; i < 20 && !seen.some((s) => /^سورة /.test(s)); i++) await wait(400);
  const canvas = document.querySelector('canvas');
  const w = canvas ? canvas.width : 0;
  const caption = seen.find((s) => /^سورة /.test(s)) || '';
  const out = { ok: false, captions: seen.filter((s) => /سورة|·/.test(s)).slice(0, 4), canvas: w, seen: seen.length };
  if (!canvas || w < 400) { out.why = 'no share card canvas was painted'; return out; }
  if (!caption) { out.why = 'the card painted no surah caption'; return out; }
  const num = (caption.split('·').pop() || '').trim();
  out.caption = caption;
  out.number = num;
  if (/[0-9]/.test(num)) { out.why = 'the caption prints a Latin ayah number: ' + num; return out; }
  if (!/^[٠-٩]+$/.test(num)) { out.why = 'the caption prints no ayah number at all: ' + num; return out; }
  out.ok = true;
  return out;
})()

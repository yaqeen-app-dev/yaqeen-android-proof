// Urdu screen, English sentence: where does the full stop land?
//
// The app's rule (QA pass 15) is one CSS declaration, `:where(.item-title, .item-sub, .card, .card p,
// .card div, .card label, .card span, .tiny, .muted, li, td, th) { unicode-bidi: plaintext; }`. It makes
// each text block take its direction from its own first strong character, so an English sentence inside
// a right-to-left screen keeps its own order.
//
// This probe measures the thing a person sees instead of trusting the declaration: it puts an English
// sentence with a full stop into an <li> inside an RTL box, then compares where the full stop renders
// against where the first letter renders. With plaintext the sentence runs left to right and the stop
// sits after the last word (to the right of the first letter). Without it the stop is a neutral
// character in a right-to-left paragraph and flips to the left of the sentence, which is the defect the
// user saw. The <li> is what the rule targets, so this exercises the shipped selector, not a copy of it.
(() => {
  const host = document.createElement('div');
  host.dir = 'rtl';
  host.style.cssText = 'position:fixed;left:-2000px;top:0;font-size:24px;white-space:nowrap';
  const ul = document.createElement('ul');
  const li = document.createElement('li');
  const text = 'Notification control centre.';
  li.textContent = text;
  ul.appendChild(li);
  host.appendChild(ul);
  document.body.appendChild(host);
  const node = li.firstChild;
  const range = document.createRange();
  const boxOf = (i) => {
    range.setStart(node, i);
    range.setEnd(node, i + 1);
    const b = range.getBoundingClientRect();
    return { left: b.left, right: b.right };
  };
  const firstLetter = boxOf(0);
  const fullStop = boxOf(text.length - 1);
  const unicodeBidi = getComputedStyle(li).unicodeBidi;
  host.remove();
  return {
    ok: unicodeBidi === 'plaintext' && fullStop.left > firstLetter.left,
    unicodeBidi,
    firstLetterLeft: Math.round(firstLetter.left),
    fullStopLeft: Math.round(fullStop.left),
    text,
  };
})()

// Walk past the welcome carousel from inside the page.
// Runs 48202775822, 48203796316, 48207724049 and 48207950707 left the app sitting on the intro: the
// harness taps «تخطي» with uiautomator, which does not see the WebView's own buttons. This clicks the
// card's own buttons until the card is gone.
// Run 48216015314: the first version decided it was home when the text «الرئيسية» appeared, but that
// text is in the tab bar BEHIND the card, so it reported {"ok":true,"tries":0} while the card was still
// up and every row below measured the card again. The card is now detected by its own buttons.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const buttons = () => Array.from(document.querySelectorAll('button'));
  const label = (b) => (b.textContent || '').trim();
  const skipBtn = () => buttons().find((b) => /^(تخطي|Skip)$/.test(label(b)));
  const nextBtn = () => buttons().find((b) => /^(التالي|Next)$/.test(label(b)));
  const cardUp = () => !!(skipBtn() || nextBtn());
  const seen = [];
  for (let i = 0; i < 12 && cardUp(); i++) {
    const target = skipBtn() || nextBtn();
    if (!target) break;
    seen.push(label(target));
    target.click();
    await wait(1100);
  }
  return {
    ok: !cardUp(),
    tries: seen.length,
    seen,
    buttons: buttons().map(label).slice(0, 10),
    text: (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 160),
  };
})()

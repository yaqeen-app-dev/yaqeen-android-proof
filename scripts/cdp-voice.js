// Runs inside the app's WebView (see cdp-eval.mjs). Proves the voice-control intent path on the
// real device: the app's own mic button, its speech adapter, its parser and its navigation, with
// only the acoustic recogniser replaced by a stub that returns one fixed transcript.
// Real microphone audio cannot reach a headless emulator (no mic device, audio disabled), so this
// is the closest honest test of the path the microphone would drive.
(async () => {
  const out = { api: typeof (window.SpeechRecognition || window.webkitSpeechRecognition) };
  const fab = document.querySelector('[data-testid="voice-fab"]');
  out.fab = !!fab;
  if (!fab) return { ...out, ok: false, reason: 'voice button not rendered' };

  class StubRecognition {
    constructor() {
      this.lang = '';
      this.interimResults = false;
      this.maxAlternatives = 1;
      this.onresult = null;
      this.onerror = null;
      this.onend = null;
    }
    start() {
      setTimeout(() => {
        try {
          this.onresult && this.onresult({ results: [[{ transcript: 'افتح الاستماع للقرآن' }]] });
        } catch (e) {
          out.error = String(e);
        }
        setTimeout(() => {
          try {
            this.onend && this.onend();
          } catch {
            /* ignore */
          }
        }, 60);
      }, 250);
    }
    stop() {}
    abort() {}
  }
  window.webkitSpeechRecognition = StubRecognition;
  window.SpeechRecognition = StubRecognition;
  out.supportedAfterStub = typeof (window.SpeechRecognition || window.webkitSpeechRecognition);

  fab.click();
  // 1.8s was not enough to tell "never navigated" from "not there yet": wait up to 6s for the listen
  // screen, and keep the page text either way so the artifact says what was on screen.
  let text = '';
  for (let i = 0; i < 12; i++) {
    await new Promise((r) => setTimeout(r, 500));
    text = (document.body.innerText || '').replace(/\s+/g, ' ');
    if (text.includes('الاستماع والتحميل')) break;
  }
  out.textAfterClick = text.slice(0, 200);
  out.onListenScreen = text.includes('الاستماع والتحميل');
  out.toast = (text.match(/فتحت[^]{0,24}/) || [''])[0];
  out.head = text.slice(0, 100);
  out.ok = out.onListenScreen;
  return out;
})();

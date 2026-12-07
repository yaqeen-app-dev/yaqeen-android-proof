// Runs inside the app's WebView (see cdp-eval.mjs). Proves the app's own voice-control path on the
// device: the mic button, the permission request, the plugin listeners, the app's parser and its
// navigation. Only the phone's speech recogniser is replaced, by a stub that answers the same way the
// plugin does. The earlier version stubbed window.webkitSpeechRecognition, which the app never uses
// inside Android: src/lib/speech.ts goes to the native YaqeenSpeech plugin first, so the stub changed
// nothing and the button went to the real recogniser, which the emulator does not have.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const cap = window.Capacitor;
  const out = { capacitor: !!cap, pluginsBridge: !!(cap && cap.Plugins) };
  if (!cap || !cap.Plugins) return { ...out, ok: false, why: 'no Capacitor plugin bridge in the page' };
  const listeners = {};
  const stub = {
    available: async () => ({ available: true, service: 'stub' }),
    status: async () => ({ lastEvent: 'stub', lastText: null }),
    requestPermissions: async () => ({ microphone: 'granted' }),
    addListener: async (ev, cb) => {
      listeners[ev] = cb;
      return { remove: () => { delete listeners[ev]; } };
    },
    listen: async () => {
      setTimeout(() => {
        if (listeners.speechResult) listeners.speechResult({ text: 'افتح الاستماع للقرآن' });
        setTimeout(() => { if (listeners.speechEnd) listeners.speechEnd(); }, 120);
      }, 250);
      return { status: 'listening' };
    },
    stop: async () => undefined,
  };
  cap.Plugins.YaqeenSpeech = stub;
  out.stubInstalled = cap.Plugins.YaqeenSpeech === stub;
  const fab = document.querySelector('[data-testid="voice-fab"]');
  out.fab = !!fab;
  if (!fab) return { ...out, ok: false, why: 'voice button not rendered' };
  fab.click();
  let text = '';
  let toast = '';
  for (let i = 0; i < 24; i++) {
    await wait(400);
    text = (document.body.innerText || '').replace(/\s+/g, ' ');
    const t = (text.match(/فتحت[^]{0,24}|تعذر[^]{0,28}|لم أفهم[^]{0,24}/) || [''])[0];
    if (t) toast = t;
    if (text.includes('الاستماع والتحميل')) break;
  }
  return {
    ...out,
    ok: text.includes('الاستماع والتحميل'),
    onListenScreen: text.includes('الاستماع والتحميل'),
    toast,
    head: text.slice(0, 160),
  };
})()

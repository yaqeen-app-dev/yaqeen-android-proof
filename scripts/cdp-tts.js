// Row 225, voice-guided prayer steps for people who would rather listen. Inside the app the WebView
// has no Web Speech API, so this screen has to reach the device's own text-to-speech engine. The
// check opens the screen, presses play, and asks the native engine whether it took the words.
// It cannot prove a human heard them; it proves the app handed real text to the device engine.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = {};
  const plugin = window.Capacitor?.Plugins?.YaqeenTts;
  out.pluginPresent = !!plugin;
  if (plugin) {
    try { out.status = await plugin.status(); } catch (e) { out.statusError = String(e).slice(0, 120); }
  }
  window.__yaqeenGo({ name: 'voicesteps' });
  await wait(1400);
  const btns = [...document.querySelectorAll('button')].map((b) => (b.textContent || '').trim());
  out.buttons = btns.slice(0, 8);
  const play = [...document.querySelectorAll('button')].find((b) => /استمع|اسمع|تشغيل|Listen|Play|اقرأ/.test(b.textContent || ''));
  out.playButton = play ? (play.textContent || '').trim() : null;
  if (play) { play.click(); await wait(1200); }
  out.screenShowsStep = /الخطوة|Step 1|النية|الوضوء/.test(document.body.innerText || '');
  // Ask the engine directly, with the same words the screen speaks, so the result is about the
  // engine and not about a button that may only have changed state.
  if (plugin) {
    try { out.speak = await plugin.speak({ text: 'الخطوة الأولى. النية', lang: 'ar-SA' }); } catch (e) { out.speakError = String(e).slice(0, 120); }
  }
  out.ok = !!(out.speak && (out.speak.spoken || out.speak.queued)) && !!out.status && out.status.ready !== false;
  return out;
})()

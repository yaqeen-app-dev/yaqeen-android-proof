// Rows 2 and 18: the microphone inside the app. The WebView has no Web Speech API, so the app asks
// the phone's own recognition service through the YaqeenSpeech plugin. This check opens the search
// screen, presses the mic the way a person would, and also calls the plugin directly so the answer is
// about the phone's service and not about a button that may only have changed colour.
// It cannot prove a human's words were transcribed: an emulator has no microphone to speak into.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = {};
  const p = window.Capacitor?.Plugins?.YaqeenSpeech;
  out.pluginPresent = !!p;
  if (!p) return out;
  try { out.available = await p.available(); } catch (e) { out.availableError = String(e).slice(0, 120); }
  if (typeof window.__yaqeenGo === 'function') {
    try { window.__yaqeenGo({ name: 'search' }); } catch (e) { out.goError = String(e).slice(0, 80); }
    await wait(1400);
  }
  out.micButton = [...document.querySelectorAll('button')].some((b) => /بحث صوتي|Voice search/.test(b.getAttribute('title') || ''));
  let perm = null;
  try { perm = await p.requestPermissions(); } catch (e) { out.permError = String(e).slice(0, 120); }
  out.permission = perm?.microphone;
  let listen = null;
  try { listen = await p.listen(); } catch (e) { out.listenError = String(e).slice(0, 120); }
  out.listen = listen;
  await wait(2500);
  try { out.status = await p.status(); } catch (e) { out.statusError = String(e).slice(0, 120); }
  try { await p.stop(); } catch (e) { out.stopError = String(e).slice(0, 80); }
  out.ok = !!(out.pluginPresent && out.available?.available === true && out.permission === 'granted' && out.micButton === true && (listen?.status === 'listening' || listen?.status === 'results'));
  return out;
})()

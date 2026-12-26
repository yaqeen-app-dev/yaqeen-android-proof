// Press play on one surah inside the real WebView, so the shell wrapper can compare the device's
// audio state before and after. This script only drives the UI and reports what it pressed; the
// verdict comes from adb, not from the app's own screen.
// Usage: node scripts/audio-probe.mjs <port> <outDir>
import fs from 'node:fs';
const [port, outDir] = process.argv.slice(2);
// Point the probe at one hub entry instead of the listening screen. The sweep can open an entry and
// press a control, but it judges by text, so three audio screens look like nothing happened when they
// played. This mode drives the same entry and lets adb say whether sound came out:
//   AUDIO_ENTRY='قرّاء العالم' AUDIO_CTRL='عبد الباسط عبد الصمد · مرتل' node scripts/audio-probe.mjs ...
const ENTRY = process.env.AUDIO_ENTRY || '';
const CTRL = process.env.AUDIO_CTRL || '';
if (!port || !outDir) { console.error('usage: node scripts/audio-probe.mjs <port> <outDir>'); process.exit(1); }
fs.mkdirSync(outDir, { recursive: true });
const note = (s) => { fs.appendFileSync(outDir + '/audio-press.txt', s + '\n'); console.log(s); };

// openListen reports how it reached the listening screen: 'bridge' through the app's router,
// 'scrolled' by scrolling the hub, 'opened' by a visible row. Any of them is success; anything
// else is a harness stop. Kept in one place, and exercisable without a device:
//   AUDIO_PROBE_SELFTEST=1 node scripts/audio-probe.mjs 9223 /tmp/x
const SCREEN_OK = ['opened', 'bridge', 'scrolled'];
const reachedScreen = (v) => SCREEN_OK.includes(v);
if (process.env.AUDIO_PROBE_SELFTEST === '1') {
  for (const v of ['opened', 'bridge', 'scrolled', 'missing', undefined]) {
    const ok = reachedScreen(v);
    console.log(ok
      ? `CONTINUE  <- openListen returned ${JSON.stringify(v)}: goes on to press play`
      : `STOP exit 4 <- openListen returned ${JSON.stringify(v)}: "could not reach the listening screen; nothing pressed"`);
  }
  process.exit(0);
}

let list = null, lastErr = '';
for (let i = 0; i < 45; i++) {
  try { const r = await fetch(`http://127.0.0.1:${port}/json`); if (r.ok) { list = await r.json(); break; } lastErr = 'HTTP ' + r.status; }
  catch (e) { lastErr = String(e && e.message || e); }
  await new Promise((r) => setTimeout(r, 2000));
}
if (!list) { note('attach-failed: devtools socket never answered: ' + lastErr); process.exit(3); }
const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
if (!page) { note('attach-failed: no page target; saw ' + list.map(t => t.type + ':' + t.url).join(' | ')); process.exit(2); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = () => bad(new Error('websocket failed')); });
let seq = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const evaluate = (expression) => new Promise((ok) => {
  const id = ++seq; pending.set(id, ok);
  ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, userGesture: true } }));
});
const val = async (js) => (await evaluate(js)).result?.result?.value;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const HELP = `
window.__audioProbe = (function(){
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 8 && r.height > 8 && s.display !== 'none' && s.visibility !== 'hidden'; };
  const txt = (el) => (el.innerText || el.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim();
  const click = (re) => { const el = [...document.querySelectorAll('button,[role=button],a[href],div,span,li')].filter(vis).find(e => re.test(txt(e))); if (!el) return false; el.click(); return true; };
  return {
    hub() { const b = document.body.innerText || ''; const n = [...document.querySelectorAll('button,[role=button],a[href]')].filter(vis).length; return { hub: /كل ميزة في قسمها|Every feature in its topic section/.test(b) && n >= 40, head: b.replace(/\\s+/g,' ').slice(0,100) }; },
    toMore() { if (typeof window.__yaqeenGo === 'function') { try { window.__yaqeenGo({name:'more'}); return 'bridge'; } catch(e){} } return click(/^(المزيد|More)$/) ? 'tab' : 'none'; },
    openListen() {
      // The hub lists 140 entries; the listening row is far below the fold, and a visibility filter
      // will never see it (run 51354729015: "open listening screen: missing" with hub:true). Go
      // through the router the app exposes, and fall back to scrolling the hub before giving up.
      if (typeof window.__yaqeenGo === 'function') {
        try { window.__yaqeenGo({ name: 'audio' }); return 'bridge'; } catch (e) {}
      }
      for (let i = 0; i < 12; i++) {
        if (click(/^الاستماع للقرآن/)) return 'scrolled';
        window.scrollBy(0, window.innerHeight * 0.8);
        const sc = [...document.querySelectorAll('*')].filter(e => e.scrollHeight > e.clientHeight + 40);
        sc.forEach(e => { e.scrollTop = e.scrollTop + e.clientHeight * 0.8; });
      }
      return 'missing';
    },
    openEntry(name) {
      const el = [...document.querySelectorAll('button,[role=button],a[href],div,span,li')]
        .filter(vis).find(e => txt(e) === name);
      if (!el) return 'missing';
      el.scrollIntoView({ block: 'center' }); el.click(); return 'opened';
    },
    // Prefer a real control. A row's own div carries the button's text as part of its innerText, so a
    // plain search found the row first and clicked a div with no handler: the stories row pressed
    // «حكاية الفيل ... استمع» and the app never heard it, which the probe then reported as silence.
    pressLabel(label) {
      const all = [...document.querySelectorAll('button,[role=button],a[href]')].filter(vis);
      const loose = [...document.querySelectorAll('div,span,li')].filter(vis);
      const el = all.find(e => txt(e) === label) || loose.find(e => txt(e) === label);
      if (!el) return 'missing';
      el.scrollIntoView({ block: 'center' }); el.click(); return txt(el);
    },
    pressPlay() { const el = [...document.querySelectorAll('button,[role=button]')].filter(vis).find(e => /تشغيل السورة|تشغيل|Play/.test(txt(e))); if (!el) return 'missing'; el.click(); return txt(el); },
    screen() { return (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 220); },
    // The app says out loud when the device cannot speak ("this device cannot read text aloud"). That
    // sentence is the difference between a feature that failed and a machine that cannot answer.
    notice() { const t = document.querySelector('.toast'); return t ? (t.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 160) : ''; },
    // speechSynthesis is a first-class signal, not a special case for one screen: a feature that reads
    // text aloud has no audio element at all, so a probe that counts elements is blind to it by
    // construction and would call every TTS screen silent forever.
    playState() {
      const t = document.body.innerText || '';
      const s = (typeof window !== 'undefined' && 'speechSynthesis' in window) ? window.speechSynthesis : null;
      return {
        stop: /إيقاف|Pause|Stop/.test(t),
        audioEls: document.querySelectorAll('audio,video').length,
        paused: [...document.querySelectorAll('audio,video')].map(a => a.paused),
        ttsSupported: !!s,
        ttsSpeaking: !!(s && s.speaking),
        ttsPending: !!(s && s.pending),
      };
    }
  };
})(); 'ok'`;
await evaluate(HELP);

let hub = await val('JSON.stringify(window.__audioProbe.hub())');
for (let i = 0; i < 6 && !JSON.parse(hub).hub; i++) { await val('window.__audioProbe.toMore()'); await sleep(1200); hub = await val('JSON.stringify(window.__audioProbe.hub())'); }
note('hub: ' + hub);
if (ENTRY) {
  // One entry, named, and one control on it, named. The verdict is still adb's: what this script does is
  // drive the UI and say what it pressed, never whether the app made a sound.
  const op = await val(`window.__audioProbe.openEntry(${JSON.stringify(ENTRY)})`);
  note('open entry ' + JSON.stringify(ENTRY) + ': ' + op);
  if (op !== 'opened') { note('entry not found on the hub: nothing pressed'); process.exit(4); }
  await sleep(2500);
  note('screen: ' + await val('window.__audioProbe.screen()'));
  note('app state before press: ' + await val('JSON.stringify(window.__audioProbe.playState())'));
  const pressed = CTRL
    ? await val(`window.__audioProbe.pressLabel(${JSON.stringify(CTRL)})`)
    : await val('window.__audioProbe.pressPlay()');
  note('pressed: ' + pressed);
  if (pressed === 'missing') { note('control not found on that screen: nothing pressed'); process.exit(4); }
  // A press that selects rather than plays - a reciter pill sets the reciter and clears the surah - leaves
  // nothing playing, and the old probe reported the silence it had created. Ask once more for a play
  // control before judging, and say in the row that we asked twice.
  await sleep(2500);
  const midway = JSON.parse(await val('JSON.stringify(window.__audioProbe.playState())'));
  if (!midway.ttsSpeaking && !(midway.audioEls > 0 && midway.paused.includes(false))) {
    const again = await val('window.__audioProbe.pressPlay()');
    if (again !== 'missing') note('pressed again: ' + again);
  }
  await sleep(7000);
  note('app state after press: ' + await val('JSON.stringify(window.__audioProbe.playState())'));
  note('notice: ' + await val('window.__audioProbe.notice()'));
  note('screen after press: ' + await val('window.__audioProbe.screen()'));
  ws.close();
  process.exit(0);
}

const opened = await val('window.__audioProbe.openListen()');
note('open listening screen: ' + opened);
// Run 51360572526 exited here with 'bridge' because this line still demanded the old single value.
if (!reachedScreen(opened)) { note('could not reach the listening screen; nothing pressed'); process.exit(4); }
await sleep(1500);
note('screen: ' + await val('window.__audioProbe.screen()'));
const before = await val('JSON.stringify(window.__audioProbe.playState())');
note('app state before press: ' + before);
const pressed = await val('window.__audioProbe.pressPlay()');
note('pressed: ' + pressed);
await sleep(9000);
note('app state after press: ' + await val('JSON.stringify(window.__audioProbe.playState())'));
note('screen after press: ' + await val('window.__audioProbe.screen()'));
ws.close();
process.exit(0);

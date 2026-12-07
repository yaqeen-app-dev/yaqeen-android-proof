// Rows 55 (qibla with the camera behind it) and 59 (halal barcode scan) both run on the device
// camera. This drives both from inside the app's WebView and reports what the camera actually did:
// a live video track with real frame width, or the app's own honest message when the camera is
// refused. A device with no camera at all cannot pass this, which is the point.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const text = () => (document.body.innerText || '');
  const out = {};
  window.__yaqeenGo({ name: 'qibla' });
  await wait(1400);
  const qb = [...document.querySelectorAll('button')].find((b) => /بالكاميرا|with camera/i.test(b.textContent || ''));
  out.qiblaButton = !!qb;
  out.qiblaDisabled = qb ? !!qb.disabled : null;
  if (qb && !qb.disabled) { qb.click(); await wait(3500); }
  const v1 = document.querySelector('video');
  out.qiblaVideo = !!v1;
  if (v1) {
    out.qiblaWidth = v1.videoWidth || 0;
    out.qiblaReady = v1.readyState;
    out.qiblaPaused = v1.paused;
    const s = v1.srcObject;
    out.qiblaTracks = s && s.getVideoTracks ? s.getVideoTracks().map((t) => ({ label: t.label, state: t.readyState, enabled: t.enabled })) : null;
  }
  out.qiblaRefused = /لم يُسمح بالكاميرا|Camera denied/.test(text());
  out.qiblaOk = !!(out.qiblaVideo && out.qiblaWidth > 0 && !out.qiblaPaused);

  window.__yaqeenGo({ name: 'halal' });
  await wait(1400);
  out.barcodeDetector = typeof window.BarcodeDetector;
  const sb = [...document.querySelectorAll('button')].find((b) => /مسح بالكاميرا|Scan with camera/i.test(b.textContent || ''));
  out.halalButton = !!sb;
  if (sb) { sb.click(); await wait(4000); }
  const v2 = document.querySelector('video');
  out.halalVideo = !!v2;
  if (v2) { out.halalWidth = v2.videoWidth || 0; out.halalReady = v2.readyState; }
  out.halalScanning = /إيقاف الكاميرا|Stop camera/.test(text());
  out.halalCamError = /تعذّر|الكاميرا غير|Camera/.test(text()) && !out.halalScanning;
  // Passing means the scanner opened a live camera. Detection of a real barcode needs a real
  // package in front of the lens, which an emulator cannot provide; the manual entry path is the
  // documented fallback and is checked separately.
  out.halalOk = !!(out.halalVideo && out.halalWidth > 0 && out.halalScanning);
  return out;
})()

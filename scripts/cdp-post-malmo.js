// Posts one notification on the yaqeen_fajr_malmo channel through the app's own plugin, 6 s from now, with sound adhan_malmo.
(async () => {
  const LN = window.Capacitor?.Plugins?.LocalNotifications;
  if (!LN) return { ok: false, reason: 'no LocalNotifications plugin' };
  await LN.schedule({ notifications: [{ id: 1992, title: 'proof', body: 'yaqeen_fajr_malmo', channelId: 'yaqeen_fajr_malmo', sound: 'adhan_malmo', schedule: { at: new Date(Date.now() + 6000), allowWhileIdle: true } }] });
  const pending = await LN.getPending();
  return { ok: true, pending: (pending.notifications || []).map((n) => n.id) };
})()

// Posts one notification on the yaqeen_adhan_v1 channel through the app's own plugin, 6 s from now, with sound adhan_default.
(async () => {
  const LN = window.Capacitor?.Plugins?.LocalNotifications;
  if (!LN) return { ok: false, reason: 'no LocalNotifications plugin' };
  await LN.schedule({ notifications: [{ id: 1991, title: 'proof', body: 'yaqeen_adhan_v1', channelId: 'yaqeen_adhan_v1', sound: 'adhan_default', schedule: { at: new Date(Date.now() + 6000), allowWhileIdle: true } }] });
  const pending = await LN.getPending();
  return { ok: true, pending: (pending.notifications || []).map((n) => n.id) };
})()

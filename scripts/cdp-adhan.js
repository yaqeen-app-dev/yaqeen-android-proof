// Posts one notification on the adhan channel through the app's own plugin, 6 seconds from now,
// carrying the bundled recording's name. The channel itself was created earlier by the app's real
// scheduler (the reschedule button); this proves a notification on it is delivered and plays.
(async () => {
  const LN = window.Capacitor?.Plugins?.LocalNotifications;
  if (!LN) return { ok: false, reason: 'no LocalNotifications plugin' };
  await LN.schedule({ notifications: [{ id: 1990, title: 'اختبار الأذان', body: 'adhan channel check', channelId: 'yaqeen_adhan_v1', sound: 'adhan', schedule: { at: new Date(Date.now() + 6000), allowWhileIdle: true } }] });
  return { ok: true };
})()

// Posts one notification on the app's own adhan channel, 6 seconds from now, as the control half of the
// Malmo row: same plugin, same channel, so the row can compare it with the Fajr Malmo channel post.
//
// The channel id comes from the app's channel list, never hardcoded, for the reason in cdp-adhan.js: the app
// names the adhan channel per voice, and a post to an id the device does not have is refused by Android.
(async () => {
  const LN = window.Capacitor?.Plugins?.LocalNotifications;
  if (!LN) return { ok: false, reason: 'no LocalNotifications plugin' };
  let channels = [];
  try {
    channels = (await LN.listChannels()).channels || [];
  } catch (e) {
    return { ok: false, reason: 'listChannels failed: ' + String(e) };
  }
  const ch = channels.find((c) => /^yaqeen_adhan_v1/.test(c.id));
  if (!ch) return { ok: false, reason: 'no adhan channel created yet', channels: channels.map((c) => c.id) };
  await LN.schedule({
    notifications: [
      {
        id: 1991,
        title: 'proof',
        body: ch.id,
        channelId: ch.id,
        ...(ch.sound ? { sound: ch.sound } : {}),
        schedule: { at: new Date(Date.now() + 6000), allowWhileIdle: true },
      },
    ],
  });
  const pending = await LN.getPending();
  return { ok: true, channel: ch.id, sound: ch.sound || null, pending: (pending.notifications || []).map((n) => n.id) };
})()

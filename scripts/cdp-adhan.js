// Posts one notification on the channel the app itself created for the adhan voice, 6 seconds from now,
// carrying that channel's own sound. The channel was created earlier by the app's real scheduler (the
// reschedule button), so this proves a notification on it is delivered.
//
// The id is read from the app's channel list, never hardcoded: the app names the channel per voice
// (yaqeen_adhan_v1 for the default recording, yaqeen_adhan_v1_<voice> otherwise), and a post to an id the
// device does not have is dropped by Android with "No Channel found" (run 48274539592, id 1991). The id
// used is returned so the row asserts the same one.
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
        id: 1990,
        title: 'اختبار الأذان',
        body: 'adhan channel check',
        channelId: ch.id,
        ...(ch.sound ? { sound: ch.sound } : {}),
        schedule: { at: new Date(Date.now() + 6000), allowWhileIdle: true },
      },
    ],
  });
  return { ok: true, channel: ch.id, sound: ch.sound || null };
})()

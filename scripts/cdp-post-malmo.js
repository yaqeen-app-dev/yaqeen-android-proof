// Posts one notification on the app's Fajr Malmo channel through the app's own plugin, 6 s from now, with
// that channel's own sound. The id is read from the app's channel list rather than hardcoded: the app names
// the Fajr channel per voice (yaqeen_fajr for the default, yaqeen_fajr_<voice> otherwise), so a hardcoded id
// is only right on the device state the row's setup produced, and a post to a missing id is refused by
// Android ("No Channel found"). The row asserts the id this returns.
(async () => {
  const LN = window.Capacitor?.Plugins?.LocalNotifications;
  if (!LN) return { ok: false, reason: 'no LocalNotifications plugin' };
  let channels = [];
  try {
    channels = (await LN.listChannels()).channels || [];
  } catch (e) {
    return { ok: false, reason: 'listChannels failed: ' + String(e) };
  }
  const ch = channels.find((c) => /^yaqeen_fajr_.*malmo/.test(c.id));
  if (!ch) return { ok: false, reason: 'no Malmo Fajr channel: the voice picker did not select it', channels: channels.map((c) => c.id) };
  await LN.schedule({
    notifications: [
      {
        id: 1992,
        title: 'proof',
        body: ch.id,
        channelId: ch.id,
        ...(ch.sound ? { sound: ch.sound } : {}),
        schedule: { at: new Date(Date.now() + 6000), allowWhileIdle: true },
      },
    ],
  });
  return { ok: true, channel: ch.id, sound: ch.sound || null };
})()

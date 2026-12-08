(async () => {
  // After the language-gate step reloads the app, the Account screen showed the sign-in form while the
  // flow had signed in minutes earlier: the checks that follow it cascade off that one fact. This reads
  // what the app actually holds, so the next run says whether the session was lost or the screen was
  // simply not reached. It changes nothing.
  const keys = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (k.startsWith('sb-') || k.startsWith('yaqeen.')) keys.push(k);
    }
  } catch (e) {
    return { ok: false, why: 'storage blocked' };
  }
  // The app sets storageKey 'yaqeen.auth' on its Supabase client, so the session is there and not under
  // the default sb-<ref>-auth-token. Reading only the default made a signed-in app look signed out.
  const authKey = keys.find((k) => k === 'yaqeen.auth' || /^sb-.*-auth-token/.test(k)) || null;
  let authUser = null;
  let authExpires = null;
  if (authKey) {
    try {
      const v = JSON.parse(localStorage.getItem(authKey) || 'null');
      const s = (v && (v.session || v)) || null;
      authUser = s && s.user ? String(s.user.id).slice(0, 8) : null;
      authExpires = s && s.expires_at ? new Date(s.expires_at * 1000).toISOString() : null;
    } catch (e) {
      authUser = 'unreadable';
    }
  }
  const body = document.body.innerText || '';
  const onSignInForm = /كلمة المرور \(مطلوبة/.test(body) || /Password \(required/i.test(body);
  const accountStores = keys.filter((k) => k.startsWith('yaqeen.settings.v1'));
  return {
    ok: !!authKey && !!authUser,
    authKey: !!authKey,
    authUser,
    authExpires,
    keys,
    accountStores,
    onSignInForm,
    deviceLang: localStorage.getItem('yaqeen.device.lang'),
    screen: body.slice(0, 80),
  };
})()

# Yaqeen 1.0.61

Built and proven on Dec 11, 2026.

| Artifact | File | sha256 |
| --- | --- | --- |
| APK (install on a phone) | app-release.apk (this repo) | a5add9921b1d089ce0f0eab9ab83dafd476287cc7bb572060e47853f510a4716 |
| AAB (Google Play) | yaqeen-1.0.61.aab | 1138b33bd27cd531602cf75c374330e86c432bf7fe8516e16324b7b48a71e83e |
| Web bundle | assets/index-CP2IPHYL.js | served at https://yaqeen-app-dev.github.io/yaqeen-android-proof/ |

Signing: the Yaqeen upload key, alias yaqeen, certificate SHA-256
31156b63e12a094dc34116c463d5446f3fb62a1795a9826f924fa10ec522fb93 (valid to 2056-11-28).
Package com.yaqeen.app, versionCode 61, versionName 1.0.61, minSdk 23, targetSdk 36.

Verdict, run 48720214413: api34 174 rows / 174 passed / 0 failed, api30 56 rows / 56 passed / 0 failed,
api34-speech passed, language-default passed, cold_start PASS (cold_ms 9867).

What changed in this version: the Quran attribution is a link to tanzil.net and Tanzil's copyright
notice ships with the text in the APK, the web bundle and the source tree; the Settings label names the
build it came from; the adhkar licence reads MIT everywhere; the admin panel is out of Settings; and a
phone number is printed once, on its dial line, in Latin.

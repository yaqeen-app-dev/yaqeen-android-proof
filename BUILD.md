# How app-release.apk was built

This APK is a release build of the app source at a single commit, signed with the project's upload key.
Nothing was rebuilt from a prebuilt artifact and no debug build was substituted.

| | |
| --- | --- |
| Source | `yaqeen-app-dev/yaqeen` (private) |
| Branch | `main` |
| Commit | `6cf707ea4c44c97f8cdc4b3c4fb250b612af38bd` |
| Commit date | 2026-12-11T02:51:41+02:00 |
| Built | 2026-12-22, 12:33-12:37 EET (Africa/Cairo) |
| Result | `app-release.apk`, 28,375,248 bytes, sha256 `69dc77a5296bced14c38cb2e35af29ba51af0f208331e15d0246035a527d20d9` |
| Package | `com.yaqeen.app`, versionName 1.0.59, versionCode 59, minSdk 23, targetSdk 36 |
| Web bundle | `assets/public/assets/index-DEkf2Orm.js` |
| Signer | `CN=Yaqeen App, OU=Yaqeen, O=Yaqeen, L=Minya, ST=Minya, C=EG`, SHA-256 `31:15:6B:63:E1:2A:09:4D:C3:41:16:C4:63:D5:44:6F:3F:B6:2A:17:95:A9:82:6F:92:4F:A1:0E:C5:22:FB:93` |

## Steps

Toolchain: Node 22.24.0, npm 10.9.9, Temurin JDK 21.0.13.1+2, Gradle 8.11.1 (the repository's
wrapper), Android Gradle Plugin 8.9.2, Android SDK platform 36, build-tools 35.0.0, Capacitor 7.6.11.

```sh
git clone https://github.com/yaqeen-app-dev/yaqeen.git src
cd src && git checkout 6cf707ea4c44c97f8cdc4b3c4fb250b612af38bd

npm ci
npm run build                       # prebuild checks, tsc, vite build, postbuild asset checks
npx cap sync android                # copies the built web bundle into android/app/src/main/assets/public

cd android
export JAVA_HOME=<jdk21> ANDROID_HOME=<sdk>
echo "sdk.dir=$ANDROID_HOME" > local.properties
./gradlew assembleRelease --no-daemon
```

The web build's own checks passed on this commit: 130 built assets, 22 asset paths present, RTL rule
in the CSS, app base intact, service worker cache name `yaqeen-6cf707e-5ef2a7e8`.

## Signing

The upload keystore is not in either repository and never was; it exists as the sealed Actions secrets
`YAQEEN_KEYSTORE_B64` and `YAQEEN_KEYSTORE_PASS` in this repository, which is why the signing step ran
on a throwaway GitHub runner rather than on the build machine:

1. `./gradlew assembleRelease` produced `app-release-unsigned.apk` with the release `signingConfig`
   removed, because the keystore is not on the build machine. The source tree was not otherwise changed.
2. The unsigned APK was pushed to the temporary branch `build/unsigned-6cf707e` in this repository.
3. The workflow `sign-apk` decoded the sealed keystore on the runner, ran `zipalign -p -f 4`, then
   `apksigner sign --ks-type PKCS12 --ks-key-alias yaqeen`, verified that the signing certificate is
   `31:15:6B:63:...:93`, and committed the signed `app-release.apk` back to that branch.
4. The keystore, its password and the base64 never reached a log, an artifact or this repository.

Verified after signing, on the downloaded file:

```
apksigner verify -v app-release.apk
  Verifies; v1 (JAR) true, v2 true, v3 true
apksigner verify --print-certs app-release.apk
  Signer #1 certificate SHA-256 digest: 31156b63e12a094dc34116c463d5446f3fb62a1795a9826f924fa10ec522fb93
aapt2 dump badging app-release.apk
  package name='com.yaqeen.app' versionCode='59' versionName='1.0.59', targetSdkVersion 36
```

The signer matches the certificate the previous `app-release.apk` on main carries, so this build installs
over it with `adb install -r`; `update-in-place` is the check that proves it.

## Not verified here

The APK was not installed or launched on an emulator as part of this build: the machine that built it
has no KVM and no emulator image. Install, launch, screenshots and the screen-by-screen flow are what
`android-emulator` in this repository runs, against this file.

## Note on signing documentation

`android/SIGNING.md` in the source repo states the upload certificate as
`CC:D7:78:FD:86:4E:BD:BF:23:C7:DF:8D:D4:C6:9A:DA:68:37:D6:78:27:2A:F2:AD:83:B2:B1:8B:A7:9C:39:B1`,
which is not the certificate the sealed key or the shipped APKs carry. The values in `docs/signing.md`
in the source repo and in this repository's README (`31:15:6B:63:...:93`) are the correct ones, and
`31:15:6B:63:...:93` is what signed this APK.

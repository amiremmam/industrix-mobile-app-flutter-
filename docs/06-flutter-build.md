# Flutter build & APK verification (Phase 6 evidence)

## Environment constraint (recorded honestly)
The Arena sandbox cannot install the Flutter/Android toolchain:
`storage.googleapis.com`, `dl.google.com`, `deb.debian.org`, `pub.dev` are blocked,
and no JDK is installed. Flutter's SDK ships only from `storage.googleapis.com`
(the pub package of the same name is an unrelated OAuth library), and the Dart SDK
has no binary distribution on npm/PyPI. Android SDK/Gradle artifacts on the GitHub
release CDN are reachable only as redirects, so they cannot be fetched either.

**Therefore the build runs on GitHub Actions** — a real, reproducible, verifiable build.

## Workflow: `.github/workflows/flutter-apk.yml`
1. `actions/setup-java@v5` (Temurin 21) + `subosito/flutter-action@v2` (stable channel)
2. `flutter pub get`
3. `flutter analyze` (must be clean)
4. `flutter test` — 14 unit + widget tests
5. `flutter build apk --release --split-per-abi` (arm, arm64, x64)
6. `aapt2 dump badging` + `apksigner verify` → evidence in the run summary and check notices
7. Upload `industrix-apk` artifact; attempt a GitHub pre-release (best effort)

## Verified result (latest run — see the release below; evidence is regenerated on every push)
```
package: name='com.industrix.app' versionCode='2001' versionName='1.0.0'
application-label:'INDUSTRIX'
launchable-activity: name='com.industrix.app.MainActivity'
compileSdkVersion='36'  targetSdkVersion:'36'  minSdkVersion:'23'
Verifies
Verified using v2 scheme (APK Signature Scheme v2): true
sha256 (arm64-v8a) = 1df4b72ace7afcb4a940af2b04aeae780eaa2804e06aa94e0cd28f0b332be43c
```
Artifact sizes: arm64-v8a 18.9 MB · armeabi-v7a 16.6 MB · x86_64 20.2 MB.

## How to download (verified)
Every push to this branch builds and publishes a pre-release tagged `apk-<sha7>`.
Find the newest under **Releases** (tags are `apk-<7-char-sha>`); each run also exposes
`industrix-apk` + `industrix-apk-verify` artifacts.

- Example: <https://github.com/amiremmam/industrix-mobile-app-flutter-/releases/tag/apk-535f5af>
  → `industrix-arm64-v8a.apk` (18.9 MB), `industrix-armeabi-v7a.apk` (16.6 MB),
  `industrix-x86_64.apk` (20.2 MB), `SHA256SUMS.txt`
- Alternative: **Actions** → *Flutter APK* → latest green run → *Artifacts* → `industrix-apk`.

Publication uses `softprops/action-gh-release` because the default `gh` CLI path could not
create releases with this workflow token.

## Install on a phone
1. Transfer the `arm64-v8a` APK and allow "install unknown apps".
2. The build embeds `API_BASE_URL` at compile time. Rebuild against your server:
   `flutter build apk --release --dart-define=API_BASE_URL=https://api.example.com/api/v1`
   (the default `http://10.0.2.2:4000/api/v1` only works in the Android emulator).

## Known limitations (not hidden)
- Signature: release keystore when `INDUSTRIX_KEYSTORE_*` secrets exist, otherwise the debug
  key (APK name/version carries `-debugkey`). See `docs/07-security-hardening.md`.
- **Point the app at your server without rebuilding**: *Account → Server settings*. This
  removes the "APK is built against a placeholder URL" limitation.
- iOS needs macOS + Xcode (`flutter create --platforms=ios .` then build).
- No push notifications / offline cache yet.

# INDUSTRIX — Flutter app (Android / iOS source)

Cross-platform client for the unified INDUSTRIX API. The app never talks to a
database directly: all business rules, validation and permissions live in
`../backend`.

## Status (verified)

| Item | Status |
|---|---|
| `flutter analyze` | ✅ clean |
| Unit + widget tests | ✅ 14 tests (money/qty/i18n/status colors + login, session, catalog) |
| Release APK build | ✅ built in GitHub Actions (`Flutter APK` workflow) |
| APK download | ✅ GitHub Releases → tag `apk-<sha>` (arm64-v8a, armeabi-v7a, x86_64) |
| iOS build | ⚠️ source only — requires macOS + Xcode (not buildable in Linux CI) |
| Store signing | ⚠️ currently the Flutter debug keystore (installable, not publishable) |

## Run locally

```bash
cd mobile
flutter pub get
# Android emulator reaches the host machine through 10.0.2.2
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:4000/api/v1
```

Start the API first (`cd ../backend && npm install && npm run migrate && npm run seed && npm start`),
then log in with e.g. `factory@demo.local / Factory123!`.

## Build

```bash
flutter test                     # unit + widget tests
flutter analyze                  # static analysis
flutter build apk --release --split-per-abi \
  --dart-define=API_BASE_URL=https://api.your-domain.com/api/v1
```

Release builds are signed with `INDUSTRIX_KEYSTORE_PATH` / `INDUSTRIX_KEYSTORE_PASSWORD` /
`INDUSTRIX_KEY_ALIAS` / `INDUSTRIX_KEY_PASSWORD` when those environment variables are set;
otherwise Gradle falls back to the debug keystore so CI artifacts stay installable.

## Architecture

```
lib/
  main.dart / app.dart          App shell: persisted theme + locale, RTL/LTR
  core/api/api_client.dart      HTTP + JWT, single rotating refresh on 401, UTF-8 decoding
  core/api/repositories.dart    Catalog / Trading / Auth repositories (Paged envelopes)
  core/l10n/app_strings.dart    Every AR + EN string (no hardcoded UI text)
  core/theme/                   Tokens mirrored from design-tokens.json (Material 3)
  core/util/formatting.dart     Money/qty formatting + status colors
  features/                     auth, home, catalog, rfq, orders, profile
```

## Known gaps (honest list)

- Tokens live in `SharedPreferences`; move to `flutter_secure_storage` before production.
- No push notifications yet (API + storage exist; FCM/APNs wiring is pending).
- No offline cache; screens show a retry state instead.
- iOS project files are not generated yet (`flutter create --platforms=ios .` on macOS).

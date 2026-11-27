# INDUSTRIX Mobile (Flutter)

Clean-Architecture Flutter client for the unified backend (`/api/v1`). Android-first, iOS-ready.

## Run (requires Flutter SDK — not available in the sandbox)
```bash
flutter create . --platforms=android,ios   # regenerate platform folders if missing
flutter pub get
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:4000/api/v1   # Android emulator -> host
flutter run --dart-define=API_BASE_URL=http://localhost:4000/api/v1  # iOS simulator / desktop
```

## Structure
- `lib/core/theme/` — tokens from `design-tokens.json` (light/dark, AA-verified)
- `lib/core/l10n/` — centralized AR/EN strings (no hardcoded UI text)
- `lib/core/api/` — HTTP client + repositories (no direct DB access)
- `lib/features/` — auth, home, catalog, rfq, orders, profile (presentation + data)

All screens support Arabic RTL / English LTR and light/dark mode. No dead buttons: every action calls the API; offline shows an explicit error state.

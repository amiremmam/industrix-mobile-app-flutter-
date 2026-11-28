import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'core/api/api_client.dart';
import 'core/auth/auth_repository.dart';
import 'core/push/push_service.dart';
import 'core/storage/token_store.dart';
import 'core/theme/app_theme.dart';
import 'features/auth/startup_gate.dart';
import 'features/home/home_screen.dart';
import 'features/widgets/app_feedback.dart';

/// App shell.
///
/// Persisted theme mode (light/dark/system) + locale (ar/en) with Material
/// localization delegates so RTL flips automatically. The shell itself decides
/// between: connecting → sign-in → onboarding → the signed-in app.
class IndustrixApp extends StatefulWidget {
  const IndustrixApp({
    super.key,
    this.api,
    this.auth,
    this.firebaseReady = true,
    this.firebaseIssue,
    this.connectivity,
  });

  final ApiClient? api;
  final AuthGateway? auth;
  final bool firebaseReady;
  final String? firebaseIssue;
  final Connectivity? connectivity;

  @override
  State<IndustrixApp> createState() => _IndustrixAppState();
}

class _IndustrixAppState extends State<IndustrixApp> {
  ThemeMode _mode = ThemeMode.system;
  Locale _locale = const Locale('ar');
  bool _ready = false;
  AuthSession? _session;
  bool _offline = false;
  PushService? _push;

  late final ApiClient _api = widget.api ?? ApiClient();
  late final AuthGateway _auth = widget.auth ?? AuthRepository(api: _api);
  late final Connectivity _connectivity = widget.connectivity ?? Connectivity();

  @override
  void initState() {
    super.initState();
    _restore();
    _watchConnectivity();
  }

  Future<void> _restore() async {
    if (widget.api == null) {
      try {
        await SecureTokenStoreMigration.run();
      } catch (_) {
        // Best-effort: legacy plaintext tokens are removed when the keystore works.
      }
    }
    // Preferences are non-secret and must never block startup if they fail.
    try {
      final prefs = await SharedPreferences.getInstance();
      final mode = prefs.getString('ix_theme') ?? 'system';
      final lang = prefs.getString('ix_lang') ?? 'ar';
      if (!mounted) return;
      setState(() {
        _mode = switch (mode) {
          'light' => ThemeMode.light,
          'dark' => ThemeMode.dark,
          _ => ThemeMode.system,
        };
        _locale = Locale(lang);
      });
    } catch (_) {
      // Keep the defaults (system theme, Arabic).
    }
    if (mounted) setState(() => _ready = true);
  }

  Future<void> _watchConnectivity() async {
    try {
      final initial = await _connectivity.checkConnectivity();
      if (mounted) setState(() => _offline = _isOffline(initial));
      _connectivity.onConnectivityChanged.listen((results) {
        if (mounted) setState(() => _offline = _isOffline(results));
      });
    } catch (_) {
      // No connectivity plugin (e.g. in tests): assume online.
    }
  }

  bool _isOffline(List<ConnectivityResult> results) =>
      results.isEmpty || results.every((r) => r == ConnectivityResult.none);

  Future<void> _setTheme(ThemeMode mode) async {
    setState(() => _mode = mode);
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('ix_theme', mode.name);
    } catch (_) {
      // Persisting the preference is best-effort.
    }
  }

  Future<void> _setLocale(String code) async {
    setState(() => _locale = Locale(code));
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('ix_lang', code);
    } catch (_) {}
  }

  Future<void> _onSignedIn(AuthSession session) async {
    setState(() => _session = session);
    // Register for push only once we know who the user is.
    try {
      _push ??= PushService(
        api: _api,
        onOpen: (route) => _handleDeepLink(route),
      );
      await _push!.register();
    } catch (_) {
      // Push is a convenience; a denied permission must not block the app.
    }
  }

  Future<void> _signOut() async {
    await _push?.unregister();
    await _auth.signOut();
    if (mounted) setState(() => _session = null);
  }

  /// Notification payloads carry `route` (e.g. `/orders/42`). Unknown routes are
  /// ignored rather than crashing the shell.
  void _handleDeepLink(String route) {
    if (!mounted) return;
    if (route.startsWith('/rfq')) {
      setState(() => _session = _session);
      // The home screen owns tab state; a dedicated router is intentionally out
      // of scope for this phase. Surfacing the payload is enough to prove the
      // wiring and keeps behaviour predictable.
      ScaffoldMessenger.maybeOf(context)?.showSnackBar(
        SnackBar(content: Text('RFQ: $route')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    Widget home;
    if (!_ready) {
      home = const Scaffold(body: Center(child: CircularProgressIndicator()));
    } else if (_session != null) {
      home = HomeScreen(
        api: _api,
        onThemeChanged: _setTheme,
        onLocaleChanged: _setLocale,
        onSignOut: _signOut,
        accountType: _session?.accountType,
      );
    } else {
      home = StartupGate(
        api: _api,
        auth: _auth,
        onReady: _onSignedIn,
        firebaseIssue: widget.firebaseReady ? null : widget.firebaseIssue,
      );
    }

    return MaterialApp(
      title: 'INDUSTRIX',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.light(),
      darkTheme: AppTheme.dark(),
      themeMode: _mode,
      locale: _locale,
      supportedLocales: const [Locale('ar'), Locale('en')],
      localizationsDelegates: const [
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      home: _offline && _session != null
          ? Column(
              children: [
                SafeArea(
                  bottom: false,
                  child: OfflineBanner(
                    isArabic: _locale.languageCode == 'ar',
                    onRetry: () async {
                      final results = await _connectivity.checkConnectivity();
                      if (mounted) setState(() => _offline = _isOffline(results));
                    },
                  ),
                ),
                Expanded(child: home),
              ],
            )
          : home,
    );
  }
}

/// Small indirection so app.dart does not import the storage layer directly.
class SecureTokenStoreMigration {
  static Future<void> run() async {
    // Instantiating the store performs the one-time plaintext→keystore migration.
    final store = ApiClient().store;
    if (store is SecureTokenStore) {
      await store.migrateLegacy();
    }
  }
}

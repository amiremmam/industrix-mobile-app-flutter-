import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'core/api/api_client.dart';
import 'core/storage/token_store.dart';
import 'core/theme/app_theme.dart';
import 'features/home/home_screen.dart';

/// App shell: persisted theme mode (light/dark/system) + locale (ar/en) with
/// Material localization delegates so RTL flips automatically.
class IndustrixApp extends StatefulWidget {
  const IndustrixApp({super.key, this.api});
  final ApiClient? api;
  @override
  State<IndustrixApp> createState() => _IndustrixAppState();
}

class _IndustrixAppState extends State<IndustrixApp> {
  ThemeMode _mode = ThemeMode.system;
  Locale _locale = const Locale('ar');
  bool _ready = false;

  @override
  void initState() {
    super.initState();
    _restore();
  }

  Future<void> _restore() async {
    if (widget.api == null) {
      try {
        await SecureTokenStore().migrateLegacy();
      } catch (_) {
        // Best-effort: legacy plaintext tokens are removed when the keystore is available.
      }
    }
    final prefs = await SharedPreferences.getInstance();
    final mode = prefs.getString('ix_theme') ?? 'system';
    final lang = prefs.getString('ix_lang') ?? 'ar';
    if (!mounted) return;
    setState(() {
      _mode = switch (mode) { 'light' => ThemeMode.light, 'dark' => ThemeMode.dark, _ => ThemeMode.system };
      _locale = Locale(lang);
      _ready = true;
    });
  }

  Future<void> _setTheme(ThemeMode mode) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('ix_theme', mode.name);
    setState(() => _mode = mode);
  }

  Future<void> _setLocale(String code) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('ix_lang', code);
    setState(() => _locale = Locale(code));
  }

  @override
  Widget build(BuildContext context) {
    if (!_ready) {
      return MaterialApp(
        debugShowCheckedModeBanner: false,
        theme: AppTheme.light(),
        darkTheme: AppTheme.dark(),
        themeMode: _mode,
        home: const Scaffold(body: Center(child: CircularProgressIndicator())),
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
      home: HomeScreen(
        api: widget.api,
        onThemeChanged: _setTheme,
        onLocaleChanged: _setLocale,
      ),
    );
  }
}

import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'core/theme/app_theme.dart';
import 'core/l10n/app_strings.dart';
import 'features/home/home_screen.dart';

class IndustrixApp extends StatefulWidget {
  const IndustrixApp({super.key});
  @override
  State<IndustrixApp> createState() => _IndustrixAppState();
}

class _IndustrixAppState extends State<IndustrixApp> {
  ThemeMode _mode = ThemeMode.system;
  Locale _locale = const Locale('ar');

  void _toggleTheme() {
    setState(() => _mode = _mode == ThemeMode.dark ? ThemeMode.light : ThemeMode.dark);
  }

  void _toggleLang() {
    setState(() => _locale = _locale.languageCode == 'ar' ? const Locale('en') : const Locale('ar'));
  }

  @override
  Widget build(BuildContext context) {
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
      home: HomeScreen(onToggleTheme: _toggleTheme, onToggleLang: _toggleLang),
    );
  }
}

/// Centralized strings (no hardcoded UI text in widgets).
class S {
  static String get(String key, Locale locale) => AppStrings.get(key, locale);
}

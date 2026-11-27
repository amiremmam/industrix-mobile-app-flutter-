import 'package:flutter/material.dart';
import 'app_colors.dart';

abstract class AppTheme {
  /// Card surface for list rows. Uses Material (not a decorated Container) so
  /// ListTile ink splashes stay visible — Flutter asserts otherwise.
  static Widget card(BuildContext context, {required Widget child, EdgeInsets? margin, EdgeInsets? padding}) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    return Padding(
      padding: margin ?? const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
      child: Material(
        color: dark ? AppColors.darkSurface : AppColors.lightSurface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: BorderSide(color: dark ? AppColors.darkBorder : AppColors.lightBorder),
        ),
        clipBehavior: Clip.antiAlias,
        child: Padding(padding: padding ?? EdgeInsets.zero, child: child),
      ),
    );
  }

  static ThemeData light() => _base(
        brightness: Brightness.light,
        scaffold: AppColors.lightBg,
        surface: AppColors.lightSurface,
        border: AppColors.lightBorder,
        text: AppColors.lightText,
        text2: AppColors.lightText2,
      );
  static ThemeData dark() => _base(
        brightness: Brightness.dark,
        scaffold: AppColors.darkBg,
        surface: AppColors.darkSurface,
        border: AppColors.darkBorder,
        text: AppColors.darkText,
        text2: AppColors.darkText2,
      );
  static ThemeData _base({
    required Brightness brightness,
    required Color scaffold,
    required Color surface,
    required Color border,
    required Color text,
    required Color text2,
  }) {
    final scheme = ColorScheme(
      brightness: brightness,
      primary: AppColors.blue,
      onPrimary: Colors.white,
      secondary: AppColors.navy,
      onSecondary: Colors.white,
      surface: surface,
      onSurface: text,
      error: AppColors.danger,
      onError: Colors.white,
    );
    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      scaffoldBackgroundColor: scaffold,
      fontFamily: 'Cairo',
      appBarTheme: const AppBarTheme(
        backgroundColor: AppColors.navy,
        foregroundColor: Colors.white,
        centerTitle: false,
      ),
      inputDecorationTheme: InputDecorationTheme(
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: AppColors.blue, width: 2),
        ),
        filled: true,
        fillColor: surface,
        hintStyle: TextStyle(color: text2),
        labelStyle: TextStyle(color: text2),
      ),
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        backgroundColor: AppColors.navy,
        contentTextStyle: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600),
      ),
      dividerTheme: DividerThemeData(color: border, thickness: 1),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: AppColors.blue,
          foregroundColor: Colors.white,
          minimumSize: const Size(48, 48),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        ),
      ),
      textTheme: TextTheme(
        headlineSmall: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: text),
        titleMedium: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: text),
        bodyMedium: TextStyle(fontSize: 14, height: 1.7, color: text),
        bodySmall: TextStyle(fontSize: 12, height: 1.6, color: text2),
      ),
    );
  }
}

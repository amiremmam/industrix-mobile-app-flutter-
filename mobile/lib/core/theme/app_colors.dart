import 'package:flutter/material.dart';

/// Tokens mirrored from design-tokens.json (single source of truth).
abstract class AppColors {
  static const navy = Color(0xFF0A2A5E);
  static const navy2 = Color(0xFF124A8C);
  static const blue = Color(0xFF0066BB);
  static const sky = Color(0xFF22BBFF); // accent on navy/dark only
  static const success = Color(0xFF15803D);
  static const warning = Color(0xFFB45309);
  static const danger = Color(0xFFB91C1C);
  static const info = Color(0xFF0369A1);

  static const lightBg = Color(0xFFF3F5F9);
  static const lightSurface = Color(0xFFFFFFFF);
  static const lightBorder = Color(0xFFE5E9F0);
  static const lightText = Color(0xFF0F172A);
  static const lightText2 = Color(0xFF475569);

  static const darkBg = Color(0xFF0C1526);
  static const darkSurface = Color(0xFF131F36);
  static const darkBorder = Color(0xFF22314E);
  static const darkText = Color(0xFFE8EEF8);
  static const darkText2 = Color(0xFF93A5C4);
}

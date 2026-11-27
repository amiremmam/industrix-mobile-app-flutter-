import 'package:flutter/material.dart';

/// Arabic-aware number formatting without extra dependencies.
/// Keeps Latin digits (correct for LATAM/EU/EGL business documents) and
/// groups thousands. Currency is always the ISO code from the backend.
String money(Object? value, String currency) {
  final n = value is num ? value : num.tryParse(value?.toString() ?? '');
  if (n == null) return '—';
  final fixed = n.toStringAsFixed(2);
  final parts = fixed.split('.');
  final intPart = parts[0];
  final buf = StringBuffer();
  for (var i = 0; i < intPart.length; i++) {
    if (i > 0 && (intPart.length - i) % 3 == 0) buf.write(',');
    buf.write(intPart[i]);
  }
  return '${buf.toString()}.${parts[1]} $currency';
}

String qty(Object? value) {
  final n = value is num ? value : num.tryParse(value?.toString() ?? '');
  if (n == null) return '—';
  return n == n.roundToDouble() ? n.toInt().toString() : n.toString();
}

/// Status chip colour from design tokens (AA-safe pairs only).
Color statusColor(String status, Brightness brightness) {
  final dark = brightness == Brightness.dark;
  switch (status) {
    case 'delivered':
    case 'completed':
    case 'verified':
    case 'active':
      return dark ? const Color(0xFF4ADE80) : const Color(0xFF15803D);
    case 'cancelled':
    case 'rejected':
    case 'suspended':
      return dark ? const Color(0xFFFCA5A5) : const Color(0xFFB91C1C);
    case 'pending':
    case 'in_transit':
    case 'quoted':
      return dark ? const Color(0xFFFCD34D) : const Color(0xFFB45309);
    default:
      return dark ? const Color(0xFF38BDF8) : const Color(0xFF0369A1);
  }
}

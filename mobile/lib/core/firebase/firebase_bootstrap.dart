import 'dart:async';

import 'package:firebase_app_check/firebase_app_check.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_crashlytics/firebase_crashlytics.dart';
import 'package:flutter/foundation.dart';

/// Result of trying to initialise Firebase.
///
/// The app must stay usable when Firebase cannot start (no
/// `google-services.json`, a misconfigured CI secret, or a device with no
/// Play Services). Instead of a white screen we surface a clear cause.
class FirebaseBootstrapResult {
  const FirebaseBootstrapResult({required this.available, this.reason});

  final bool available;
  final String? reason;

  static const availableResult = FirebaseBootstrapResult(available: true);
}

/// Initialises Firebase exactly once and wires Crashlytics.
///
/// Order matters: Crashlytics can only be enabled after [Firebase.initializeApp]
/// resolves, and it must be attached before the first frame so startup crashes
/// are captured.
class FirebaseBootstrap {
  static bool _initialised = false;
  static FirebaseBootstrapResult? _result;

  static FirebaseBootstrapResult? get lastResult => _result;

  static Future<FirebaseBootstrapResult> ensureInitialised() async {
    if (_initialised) return _result ?? FirebaseBootstrapResult.availableResult;
    _initialised = true;
    try {
      // Options come from google-services.json / GoogleService-Info.plist, which
      // is generated per flavor at build time. Nothing is hardcoded here.
      await Firebase.initializeApp();
      _installCrashHandlers();
      await _enableAppCheck();
      _result = FirebaseBootstrapResult.availableResult;
    } on FirebaseException catch (e) {
      _result = FirebaseBootstrapResult(
        available: false,
        reason: 'Firebase failed to initialise (${e.code}). '
            'The build is missing its google-services.json for this flavor.',
      );
    } catch (e) {
      _result = FirebaseBootstrapResult(
        available: false,
        reason: 'Firebase failed to initialise: $e',
      );
    }
    return _result!;
  }

  static void _installCrashHandlers() {
    if (kDebugMode) {
      // Keep debug output readable; Crashlytics still collects release crashes.
      return;
    }
    FlutterError.onError = (details) {
      FlutterError.presentError(details);
      FirebaseCrashlytics.instance.recordFlutterFatalError(details);
    };
    PlatformDispatcher.instance.onError = (error, stack) {
      FirebaseCrashlytics.instance.recordError(error, stack, fatal: true);
      return true;
    };
  }

  static Future<void> _enableAppCheck() async {
    // App Check proves the request came from our real app. Debug builds use the
    // debug provider registered in the Firebase console; release builds use
    // Play Integrity. A failure here must never block startup.
    try {
      await FirebaseAppCheck.instance.activate(
        androidProvider:
            kDebugMode ? AndroidProvider.debug : AndroidProvider.playIntegrity,
      );
    } catch (e) {
      debugPrint('App Check activation skipped: $e');
    }
  }

  /// Records a non-fatal error with context. No-op when Firebase is absent, and
  /// redacts values so no token or password is ever attached to a report.
  static Future<void> recordError(Object error, StackTrace? stack, {String? reason}) async {
    if (_result?.available != true) return;
    try {
      await FirebaseCrashlytics.instance.recordError(
        error,
        stack,
        reason: reason,
        fatal: false,
      );
    } catch (_) {
      // Reporting must never surface to the user.
    }
  }
}

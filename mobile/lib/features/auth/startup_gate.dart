import 'package:flutter/material.dart';

import '../../core/api/api_client.dart';
import '../../core/auth/auth_repository.dart';
import '../widgets/app_feedback.dart';
import 'login_screen.dart';
import 'onboarding_screen.dart';

/// What the app does before showing anything else.
///
///  1. Prove the backend is reachable (a build pointed at a dead host says so
///     here, with the address it tried — never an empty home screen).
///  2. Restore a Firebase session if one exists.
///  3. Route to onboarding when the account still has required gaps, otherwise
///     to the app.
///
/// Every failure is a screen with a cause and an action.
class StartupGate extends StatefulWidget {
  const StartupGate({
    super.key,
    required this.api,
    required this.auth,
    required this.onReady,
    this.firebaseIssue,
  });

  final ApiClient api;
  final AuthGateway auth;
  final ValueChanged<AuthSession> onReady;

  /// Set when Firebase failed to initialise, so the message is about the build
  /// rather than about the user's password.
  final String? firebaseIssue;

  @override
  State<StartupGate> createState() => _StartupGateState();
}

enum _Phase { checking, unreachable, login, onboarding }

class _StartupGateState extends State<StartupGate> {
  _Phase _phase = _Phase.checking;
  String? _cause;
  AuthSession? _pending;
  bool _firebaseMissing = false;

  bool get _isArabic => Localizations.localeOf(context).languageCode == 'ar';
  String _t(String ar, String en) => _isArabic ? ar : en;

  @override
  void initState() {
    super.initState();
    _bootstrap();
  }

  /// When Firebase is missing there is nothing to restore: show sign-in with the
  /// build problem as the cause, instead of retrying a doomed call.
  bool get _firebaseUnavailable => widget.firebaseIssue != null;

  Future<void> _bootstrap() async {
    setState(() {
      _phase = _Phase.checking;
      _cause = null;
    });

    // Restore the session BEFORE probing the network. The previous order probed
    // first and returned early when the probe failed, which discarded a perfectly
    // valid stored session: a user who lost connection was sent back to sign-in
    // instead of the app they were already signed in to.
    // A probe failure is now only fatal when there is no session to restore.
    if (_firebaseUnavailable) {
      await _probeOrContinue(hasSession: false);
      return;
    }
    AuthSession? restored;
    try {
      restored = await widget.auth.restore();
      if (!mounted) return;
    } on AuthException catch (e) {
      // The identity is gone or invalid: clear the message and fall through to
      // sign-in, but only after reporting what happened.
      if (!mounted) return;
      setState(() {
        _phase = _Phase.login;
        _cause = e.message;
      });
      return;
    } catch (_) {
      if (!mounted) return;
      // Firebase not configured in this build (missing google-services.json).
      _firebaseMissing = true;
      setState(() {
        _phase = _Phase.login;
        _cause = widget.firebaseIssue ??
            _t(
              'هذا الإصدار لا يحتوي على إعداد Firebase، لذلك لا يمكن تسجيل الدخول. أبلغ فريق التطوير.',
              'This build has no Firebase configuration, so sign-in is unavailable. Report it to the app team.',
            );
      });
      return;
    }

    if (restored != null) {
      // A stored session is worth more than a passing probe. Enter the app; the
      // screens carry their own loading/error/retry states for a dead network.
      _route(restored);
      return;
    }

    await _probeOrContinue(hasSession: false);
  }

  /// Probe the backend. With no session this decides between sign-in and the
  /// unreachable screen; the cause is always shown with the address we tried.
  Future<void> _probeOrContinue({required bool hasSession}) async {
    final reachable = await widget.api.ping();
    if (!mounted) return;
    if (!reachable) {
      final base = await widget.api.resolveBaseUrl();
      if (!mounted) return;
      setState(() {
        _phase = _Phase.unreachable;
        _cause = _t(
          'تعذر الوصول إلى الخادم على $base. تحقق من الاتصال بالإنترنت أو من إعدادات الخادم.',
          'Cannot reach the server at $base. Check your internet connection or the server settings.',
        );
      });
      return;
    }

    if (_firebaseUnavailable) {
      setState(() {
        _phase = _Phase.login;
        _firebaseMissing = true;
        _cause = widget.firebaseIssue;
      });
      return;
    }

    // Reachable and no stored session: this is the ordinary first-run path.
    // (Removing the old duplicate restore block also removed this line, which sent
    // a signed-out user to a blank "checking" screen forever; two widget tests
    // caught it in CI.)
    setState(() => _phase = _Phase.login);
  }

  void _route(AuthSession session) {
    // A brand-new or incomplete account sees onboarding once, and may skip it.
    final needsOnboarding =
        session.accountState == 'profile_incomplete' || session.accountState == 'new';
    if (needsOnboarding) {
      setState(() {
        _pending = session;
        _phase = _Phase.onboarding;
      });
      return;
    }
    widget.onReady(session);
  }

  @override
  Widget build(BuildContext context) {
    switch (_phase) {
      case _Phase.checking:
        return Scaffold(
          body: Center(
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                const CircularProgressIndicator(),
                const SizedBox(height: 16),
                Text(_t('جارٍ الاتصال…', 'Connecting…')),
              ],
            ),
          ),
        );
      case _Phase.unreachable:
        return Scaffold(
          body: AppErrorState(
            title: _t('لا يمكن الوصول إلى الخادم', 'Cannot reach the server'),
            cause: _cause ?? '',
            isArabic: _isArabic,
            onRetry: _bootstrap,
            secondaryLabel: _t('تسجيل الدخول على أي حال', 'Open sign-in anyway'),
            onSecondary: () => setState(() => _phase = _Phase.login),
            icon: Icons.cloud_off_outlined,
          ),
        );
      case _Phase.onboarding:
        return OnboardingScreen(
          api: widget.api,
          session: _pending!,
          onDone: () => widget.onReady(_pending!),
        );
      case _Phase.login:
        return LoginScreen(
          api: widget.api,
          auth: widget.auth,
          startupMessage: _cause,
          onLoggedIn: (session) {
            if (_firebaseMissing) return;
            _route(session);
          },
        );
    }
  }
}

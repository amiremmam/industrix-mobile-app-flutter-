import 'package:flutter/material.dart';

import '../../core/api/api_client.dart';
import '../../core/auth/auth_repository.dart';
import '../../core/firebase/firebase_bootstrap.dart';
import '../widgets/app_feedback.dart';
import 'forgot_password_screen.dart';
import 'sign_up_screen.dart';

/// Sign-in screen.
///
/// Firebase authenticates; the backend then issues its own short-lived session
/// whose roles come from PostgreSQL. Credentials are held only in the platform
/// keystore by [ApiClient.store].
class LoginScreen extends StatefulWidget {
  const LoginScreen({
    super.key,
    required this.api,
    required this.auth,
    required this.onLoggedIn,
    this.startupMessage,
  });

  final ApiClient api;
  final AuthGateway auth;
  final ValueChanged<AuthSession> onLoggedIn;

  /// Shown above the form, e.g. "the server is unreachable" from app start.
  final String? startupMessage;

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _email = TextEditingController();
  final _password = TextEditingController();
  bool _busy = false;
  bool _obscure = true;
  AuthException? _error;
  bool _verificationNeeded = false;

  bool get _isArabic => Localizations.localeOf(context).languageCode == 'ar';
  String _t(String ar, String en) => _isArabic ? ar : en;

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _login() async {
    if (_busy) return;
    setState(() { _error = null; _verificationNeeded = false; });
    if (!(_formKey.currentState?.validate() ?? false)) return;
    setState(() => _busy = true);
    try {
      final session = await widget.auth.signIn(
        email: _email.text.trim(),
        password: _password.text,
      );
      if (!mounted) return;
      widget.onLoggedIn(session);
    } on AuthException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e;
        _verificationNeeded = e.failure == AuthFailure.emailNotVerified;
      });
      if (e.failure != AuthFailure.invalidCredentials) {
        await FirebaseBootstrap.recordError(e, StackTrace.current, reason: 'login');
      }
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = AuthException(
            AuthFailure.unknown,
            _t('تعذر تسجيل الدخول. حاول مرة أخرى.', 'Could not sign in. Please try again.'),
          ));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _openSignUp() async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => SignUpScreen(
          auth: widget.auth,
          onSignedIn: (session) {
            Navigator.of(context).popUntil((route) => route.isFirst);
            widget.onLoggedIn(session);
          },
          onUseExistingAccount: () => Navigator.of(context).pop(),
        ),
      ),
    );
  }

  Future<void> _openForgotPassword() async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => ForgotPasswordScreen(
          auth: widget.auth,
          initialEmail: _email.text.trim(),
        ),
      ),
    );
  }

  void _showServerSettings() {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (_) => const _ServerHintSheet(),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final error = _error;
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 440),
            child: Form(
              key: _formKey,
              child: ListView(
                padding: const EdgeInsets.all(24),
                shrinkWrap: true,
                children: [
                  const SizedBox(height: 24),
                  Center(
                    child: Image.asset(
                      'assets/brand/logo_512.png',
                      height: 88,
                      errorBuilder: (_, __, ___) => Icon(
                        Icons.factory_outlined,
                        size: 72,
                        color: theme.colorScheme.primary,
                      ),
                    ),
                  ),
                  const SizedBox(height: 16),
                  Text(
                    'INDUSTRIX',
                    textAlign: TextAlign.center,
                    style: theme.textTheme.headlineSmall?.copyWith(
                      fontWeight: FontWeight.bold,
                      letterSpacing: 2,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    _t('السوق الصناعي المتكامل', 'The integrated industrial market'),
                    textAlign: TextAlign.center,
                    style: theme.textTheme.bodyMedium?.copyWith(
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                  ),
                  const SizedBox(height: 28),
                  if (widget.startupMessage != null) ...[
                    AppErrorBanner(message: widget.startupMessage!, isArabic: _isArabic),
                    const SizedBox(height: 12),
                  ],
                  if (error != null) ...[
                    AppErrorBanner(
                      message: error.message,
                      isArabic: _isArabic,
                      onRetry: error.retryable ? _login : null,
                    ),
                    if (_verificationNeeded) ...[
                      const SizedBox(height: 8),
                      OutlinedButton.icon(
                        onPressed: _busy
                            ? null
                            : () async {
                                try {
                                  await widget.auth.resendVerificationEmail();
                                  if (!context.mounted) return;
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    SnackBar(
                                      content: Text(_t('تم إرسال رابط التأكيد مرة أخرى.',
                                          'Verification email sent again.')),
                                    ),
                                  );
                                } catch (_) {
                                  if (!context.mounted) return;
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    SnackBar(
                                      content: Text(_t('تعذر الإرسال — تحقق من الاتصال.',
                                          'Could not send — check your connection.')),
                                    ),
                                  );
                                }
                              },
                        icon: const Icon(Icons.forward_to_inbox_outlined),
                        label: Text(_t('إعادة إرسال رابط التأكيد', 'Resend verification email')),
                      ),
                    ],
                    const SizedBox(height: 12),
                  ],
                  TextFormField(
                    controller: _email,
                    keyboardType: TextInputType.emailAddress,
                    textInputAction: TextInputAction.next,
                    enabled: !_busy,
                    autofillHints: const [AutofillHints.email],
                    decoration: InputDecoration(
                      labelText: _t('البريد الإلكتروني', 'Email'),
                      prefixIcon: const Icon(Icons.alternate_email),
                    ),
                    validator: (v) {
                      final value = v?.trim() ?? '';
                      if (value.isEmpty) return _t('أدخل بريدك الإلكتروني', 'Enter your email');
                      if (!RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(value)) {
                        return _t('صيغة البريد غير صحيحة', 'That email looks invalid');
                      }
                      return null;
                    },
                  ),
                  const SizedBox(height: 14),
                  TextFormField(
                    controller: _password,
                    obscureText: _obscure,
                    enabled: !_busy,
                    autofillHints: const [AutofillHints.password],
                    onFieldSubmitted: (_) => _login(),
                    decoration: InputDecoration(
                      labelText: _t('كلمة المرور', 'Password'),
                      prefixIcon: const Icon(Icons.lock_outline),
                      suffixIcon: IconButton(
                        onPressed: () => setState(() => _obscure = !_obscure),
                        tooltip: _obscure ? _t('إظهار', 'Show') : _t('إخفاء', 'Hide'),
                        icon: Icon(_obscure
                            ? Icons.visibility_outlined
                            : Icons.visibility_off_outlined),
                      ),
                    ),
                    validator: (v) =>
                        (v == null || v.isEmpty) ? _t('أدخل كلمة المرور', 'Enter your password') : null,
                  ),
                  Align(
                    alignment: AlignmentDirectional.centerEnd,
                    child: TextButton(
                      onPressed: _busy ? null : _openForgotPassword,
                      child: Text(_t('نسيت كلمة المرور؟', 'Forgot password?')),
                    ),
                  ),
                  FilledButton(
                    onPressed: _busy ? null : _login,
                    child: _busy
                        ? const SizedBox(
                            height: 20,
                            width: 20,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : Text(_t('تسجيل الدخول', 'Sign in')),
                  ),
                  const SizedBox(height: 8),
                  OutlinedButton(
                    onPressed: _busy ? null : _openSignUp,
                    child: Text(_t('إنشاء حساب جديد', 'Create an account')),
                  ),
                  const SizedBox(height: 24),
                  Center(
                    child: TextButton.icon(
                      onPressed: _showServerSettings,
                      icon: const Icon(Icons.dns_outlined, size: 16),
                      label: Text(
                        _t('إعدادات الخادم', 'Server settings'),
                        style: theme.textTheme.bodySmall,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Diagnostic sheet: which API the build points at, and whether it answers.
class _ServerHintSheet extends StatefulWidget {
  const _ServerHintSheet();

  @override
  State<_ServerHintSheet> createState() => _ServerHintSheetState();
}

class _ServerHintSheetState extends State<_ServerHintSheet> {
  String? _base;
  String? _status;
  bool _checking = true;

  @override
  void initState() {
    super.initState();
    _probe();
  }

  /// Runs a real request. It used to be called only from initState, while the
  /// "Check again" button merely set `_checking = true` — so pressing it showed a
  /// spinner forever and never re-tested anything.
  Future<void> _probe() async {
    if (mounted) setState(() { _checking = true; _status = null; });
    final api = ApiClient();
    final base = await api.resolveBaseUrl();
    final ok = await api.ping();
    if (!mounted) return;
    setState(() {
      _base = base;
      _status = ok ? 'ok' : 'unreachable';
      _checking = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    final isArabic = Localizations.localeOf(context).languageCode == 'ar';
    return Padding(
      padding: EdgeInsets.only(
        left: 20,
        right: 20,
        top: 20,
        bottom: MediaQuery.of(context).viewInsets.bottom + 24,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            isArabic ? 'اتصال الخادم' : 'Server connection',
            style: Theme.of(context).textTheme.titleMedium,
          ),
          const SizedBox(height: 12),
          if (_checking)
            const LinearProgressIndicator()
          else ...[
            SelectableText(_base ?? '—'),
            const SizedBox(height: 8),
            Text(
              _status == 'ok'
                  ? (isArabic ? 'الخادم يستجيب ✓' : 'Server responds ✓')
                  : (isArabic
                      ? 'تعذر الوصول إلى الخادم — تحقق من الشبكة أو من عنوان الخادم في البناء.'
                      : 'Cannot reach the server — check the network or the API URL baked into this build.'),
            ),
          ],
          const SizedBox(height: 16),
          Row(
            children: [
              TextButton(
                onPressed: _checking ? null : _probe,
                child: Text(isArabic ? 'إعادة الفحص' : 'Check again'),
              ),
              const Spacer(),
              TextButton(
                onPressed: () => Navigator.of(context).pop(),
                child: Text(isArabic ? 'إغلاق' : 'Close'),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

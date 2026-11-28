import 'package:flutter/material.dart';

import '../../core/auth/auth_repository.dart';
import '../widgets/app_feedback.dart';

/// Password reset. Firebase sends the email; the backend never sees a password.
class ForgotPasswordScreen extends StatefulWidget {
  const ForgotPasswordScreen({super.key, required this.auth, this.initialEmail});

  final AuthGateway auth;
  final String? initialEmail;

  @override
  State<ForgotPasswordScreen> createState() => _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends State<ForgotPasswordScreen> {
  late final TextEditingController _email =
      TextEditingController(text: widget.initialEmail ?? '');
  bool _busy = false;
  bool _sent = false;
  AuthException? _error;

  bool get _isArabic => Localizations.localeOf(context).languageCode == 'ar';
  String _t(String ar, String en) => _isArabic ? ar : en;

  @override
  void dispose() {
    _email.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final email = _email.text.trim();
    if (email.isEmpty) {
      setState(() => _error = AuthException(AuthFailure.invalidCredentials,
          _t('أدخل بريدك الإلكتروني', 'Enter your email')));
      return;
    }
    setState(() { _busy = true; _error = null; });
    try {
      await widget.auth.sendPasswordReset(email);
      if (mounted) setState(() => _sent = true);
    } on AuthException catch (e) {
      if (mounted) setState(() => _error = e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(_t('استعادة كلمة المرور', 'Reset password'))),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            if (_sent) ...[
              Icon(Icons.mark_email_read_outlined, size: 64, color: theme.colorScheme.primary),
              const SizedBox(height: 16),
              Text(
                _t('إذا كان هذا البريد مسجلًا فستجد رابط إعادة التعيين في صندوقك خلال دقائق.',
                    'If this email is registered, a reset link will arrive within a few minutes.'),
                textAlign: TextAlign.center,
                style: theme.textTheme.bodyLarge,
              ),
              const SizedBox(height: 8),
              Text(
                _t('لم تصلك الرسالة؟ تحقق من مجلد الرسائل غير المرغوبة أو أعد المحاولة.',
                    'Nothing arrived? Check your spam folder or try again.'),
                textAlign: TextAlign.center,
                style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant),
              ),
              const SizedBox(height: 20),
              OutlinedButton(
                onPressed: () => setState(() => _sent = false),
                child: Text(_t('تجربة بريد آخر', 'Try another email')),
              ),
            ] else ...[
              Text(
                _t('أدخل بريدك الإلكتروني وسنرسل رابط إعادة التعيين.',
                    'Enter your email and we will send a reset link.'),
                style: theme.textTheme.bodyLarge,
              ),
              const SizedBox(height: 20),
              if (_error != null) ...[
                AppErrorBanner(
                  message: _error!.message,
                  isArabic: _isArabic,
                  onRetry: _error!.retryable ? _send : null,
                ),
                const SizedBox(height: 12),
              ],
              TextField(
                controller: _email,
                keyboardType: TextInputType.emailAddress,
                enabled: !_busy,
                textInputAction: TextInputAction.done,
                onSubmitted: (_) => _send(),
                decoration: InputDecoration(
                  labelText: _t('البريد الإلكتروني', 'Email'),
                  prefixIcon: const Icon(Icons.alternate_email),
                ),
              ),
              const SizedBox(height: 20),
              FilledButton(
                onPressed: _busy ? null : _send,
                child: _busy
                    ? const SizedBox(height: 20, width: 20, child: CircularProgressIndicator(strokeWidth: 2))
                    : Text(_t('إرسال الرابط', 'Send the link')),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

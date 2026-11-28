import 'package:flutter/material.dart';

import '../../core/auth/auth_repository.dart';
import '../widgets/app_feedback.dart';

/// Email verification step.
///
/// The account does not exist in PostgreSQL until the address is verified. The
/// screen explains exactly what to do, can resend the email, and re-checks the
/// Firebase state instead of asking the user to sign in again.
class VerifyEmailScreen extends StatefulWidget {
  const VerifyEmailScreen({
    super.key,
    required this.auth,
    required this.email,
    required this.onVerified,
  });

  final AuthGateway auth;
  final String email;
  final ValueChanged<AuthSession> onVerified;

  @override
  State<VerifyEmailScreen> createState() => _VerifyEmailScreenState();
}

class _VerifyEmailScreenState extends State<VerifyEmailScreen> {
  bool _busy = false;
  String? _error;
  bool _resent = false;

  bool get _isArabic => Localizations.localeOf(context).languageCode == 'ar';
  String _t(String ar, String en) => _isArabic ? ar : en;

  Future<void> _check() async {
    if (_busy) return;
    setState(() { _busy = true; _error = null; });
    try {
      final session = await widget.auth.completeSignUp();
      if (!mounted) return;
      widget.onVerified(session);
    } on AuthException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.failure == AuthFailure.emailNotVerified
            ? _t('لم يتم تأكيد البريد بعد. افتح رابط التأكيد في بريدك ثم أعد المحاولة.',
                'Not verified yet. Open the link in your inbox, then retry.')
            : e.message;
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _resend() async {
    if (_busy) return;
    setState(() { _busy = true; _error = null; });
    try {
      await widget.auth.resendVerificationEmail();
      if (mounted) setState(() => _resent = true);
    } on AuthException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (_) {
      if (mounted) {
        setState(() => _error = _t('تعذر إرسال البريد. تحقق من الاتصال.',
            'Could not send the email. Check your connection.'));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(_t('تأكيد البريد', 'Verify email'))),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            Icon(Icons.mark_email_unread_outlined, size: 64, color: theme.colorScheme.primary),
            const SizedBox(height: 20),
            Text(
              _t('أرسلنا رابط التأكيد إلى', 'We sent a verification link to'),
              style: theme.textTheme.titleMedium,
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 6),
            SelectableText(
              widget.email,
              textAlign: TextAlign.center,
              style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 16),
            Text(
              _t('افتح الرسالة واضغط على الرابط، ثم اضغط "تحققت من بريدي" بالأسفل.',
                  'Open the email, tap the link, then press "I verified my email" below.'),
              textAlign: TextAlign.center,
              style: theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant),
            ),
            const SizedBox(height: 24),
            if (_error != null) ...[
              AppErrorBanner(message: _error!, isArabic: _isArabic),
              const SizedBox(height: 12),
            ],
            if (_resent) ...[
              Text(
                _t('تم إرسال رسالة جديدة.', 'A new email has been sent.'),
                textAlign: TextAlign.center,
                style: theme.textTheme.bodySmall,
              ),
              const SizedBox(height: 12),
            ],
            FilledButton(
              onPressed: _busy ? null : _check,
              child: _busy
                  ? const SizedBox(height: 20, width: 20, child: CircularProgressIndicator(strokeWidth: 2))
                  : Text(_t('تحققت من بريدي', 'I verified my email')),
            ),
            const SizedBox(height: 8),
            TextButton(
              onPressed: _busy ? null : _resend,
              child: Text(_t('إعادة إرسال الرابط', 'Resend the link')),
            ),
          ],
        ),
      ),
    );
  }
}

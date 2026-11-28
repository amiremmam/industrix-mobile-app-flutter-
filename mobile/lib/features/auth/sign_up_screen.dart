import 'package:flutter/material.dart';

import '../../core/auth/auth_repository.dart';
import '../../core/firebase/firebase_bootstrap.dart';
import '../widgets/app_feedback.dart';
import 'verify_email_screen.dart';

/// Account types offered at signup. Deliberately the six business realities the
/// platform trades with — no role names, no permissions, no jargon.
const accountTypes = <String, Map<String, String>>{
  'factory': {'ar': 'مصنع / مشتري', 'en': 'Factory / buyer'},
  'supplier': {'ar': 'مورد', 'en': 'Supplier'},
  'maintenance': {'ar': 'صيانة وتركيب', 'en': 'Maintenance & installation'},
  'technician': {'ar': 'فني / استشاري', 'en': 'Technician / consultant'},
  'shipping': {'ar': 'شحن ونقل', 'en': 'Shipping'},
  'buyer': {'ar': 'مشتري فردي', 'en': 'Individual buyer'},
};

/// Signup screen — intentionally ONE short screen.
///
/// Name, email, password + confirmation, account type. Everything else (company,
/// address, tax data, documents) is asked later, only when a feature needs it.
class SignUpScreen extends StatefulWidget {
  const SignUpScreen({
    super.key,
    required this.auth,
    required this.onSignedIn,
    this.onUseExistingAccount,
  });

  final AuthGateway auth;
  final ValueChanged<AuthSession> onSignedIn;
  final VoidCallback? onUseExistingAccount;

  @override
  State<SignUpScreen> createState() => _SignUpScreenState();
}

class _SignUpScreenState extends State<SignUpScreen> {
  final _formKey = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _confirm = TextEditingController();
  String _type = 'factory';
  bool _busy = false;
  bool _obscure = true;
  AuthException? _error;

  bool get _isArabic => Localizations.localeOf(context).languageCode == 'ar';
  String _t(String ar, String en) => _isArabic ? ar : en;

  @override
  void dispose() {
    _name.dispose();
    _email.dispose();
    _password.dispose();
    _confirm.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_busy) return;
    setState(() => _error = null);
    if (!(_formKey.currentState?.validate() ?? false)) return;
    setState(() => _busy = true);
    try {
      await widget.auth.signUp(
        email: _email.text.trim(),
        password: _password.text,
        fullName: _name.text.trim(),
        accountType: _type,
      );
      if (!mounted) return;
      await Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => VerifyEmailScreen(
            auth: widget.auth,
            email: _email.text.trim(),
            onVerified: widget.onSignedIn,
          ),
        ),
      );
    } on AuthException catch (e) {
      if (!mounted) return;
      setState(() => _error = e);
      await FirebaseBootstrap.recordError(e, StackTrace.current, reason: 'signup');
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = AuthException(
            AuthFailure.unknown,
            _t('تعذر إنشاء الحساب. حاول مرة أخرى.', 'Could not create the account. Please try again.'),
          ));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final error = _error;
    return Scaffold(
      appBar: AppBar(title: Text(_t('إنشاء حساب', 'Create account'))),
      body: SafeArea(
        child: Form(
          key: _formKey,
          child: ListView(
            padding: const EdgeInsets.all(20),
            children: [
              Text(
                _t('ثلاث خطوات فقط: بياناتك، تأكيد البريد، ثم نوع النشاط.',
                    'Three steps only: your details, confirm your email, then your business type.'),
                style: theme.textTheme.bodyMedium?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
              const SizedBox(height: 20),
              if (error != null) ...[
                AppErrorBanner(
                  message: error.message,
                  isArabic: _isArabic,
                  onRetry: error.retryable ? _submit : null,
                ),
                const SizedBox(height: 12),
              ],
              TextFormField(
                controller: _name,
                textInputAction: TextInputAction.next,
                enabled: !_busy,
                decoration: InputDecoration(
                  labelText: _t('الاسم الكامل', 'Full name'),
                  prefixIcon: const Icon(Icons.person_outline),
                ),
                validator: (v) => (v == null || v.trim().length < 2)
                    ? _t('أدخل اسمك الكامل', 'Enter your full name')
                    : null,
              ),
              const SizedBox(height: 14),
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
                autofillHints: const [AutofillHints.newPassword],
                decoration: InputDecoration(
                  labelText: _t('كلمة المرور', 'Password'),
                  prefixIcon: const Icon(Icons.lock_outline),
                  suffixIcon: IconButton(
                    onPressed: () => setState(() => _obscure = !_obscure),
                    tooltip: _obscure ? _t('إظهار', 'Show') : _t('إخفاء', 'Hide'),
                    icon: Icon(_obscure ? Icons.visibility_outlined : Icons.visibility_off_outlined),
                  ),
                ),
                validator: (v) => (v == null || v.length < 8)
                    ? _t('٨ أحرف على الأقل', 'At least 8 characters')
                    : null,
              ),
              const SizedBox(height: 14),
              TextFormField(
                controller: _confirm,
                obscureText: _obscure,
                enabled: !_busy,
                decoration: InputDecoration(
                  labelText: _t('تأكيد كلمة المرور', 'Confirm password'),
                  prefixIcon: const Icon(Icons.lock_reset_outlined),
                ),
                validator: (v) =>
                    v != _password.text ? _t('كلمتا المرور غير متطابقتين', 'Passwords do not match') : null,
              ),
              const SizedBox(height: 20),
              Align(
                alignment: AlignmentDirectional.centerStart,
                child: Text(_t('نوع الحساب', 'Account type'), style: theme.textTheme.titleSmall),
              ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: accountTypes.entries.map((entry) {
                  final selected = _type == entry.key;
                  return ChoiceChip(
                    label: Text(_isArabic ? entry.value['ar']! : entry.value['en']!),
                    selected: selected,
                    onSelected: _busy ? null : (_) => setState(() => _type = entry.key),
                  );
                }).toList(),
              ),
              const SizedBox(height: 12),
              Text(
                _t('لن نطلب السجل التجاري أو البطاقة الضريبية الآن — فقط عند الحاجة إليها.',
                    'We will not ask for commercial register or tax data now — only when a feature needs it.'),
                style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant),
              ),
              const SizedBox(height: 24),
              FilledButton(
                onPressed: _busy ? null : _submit,
                child: _busy
                    ? const SizedBox(
                        height: 20,
                        width: 20,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : Text(_t('متابعة', 'Continue')),
              ),
              if (widget.onUseExistingAccount != null)
                TextButton(
                  onPressed: _busy ? null : widget.onUseExistingAccount,
                  child: Text(_t('لدي حساب بالفعل', 'I already have an account')),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

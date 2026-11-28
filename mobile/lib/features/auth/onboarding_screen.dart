import 'package:flutter/material.dart';

import '../../core/api/api_client.dart';
import '../../core/auth/auth_repository.dart';

/// Progressive onboarding.
///
/// Shows only what the account is still missing, one step at a time, and always
/// offers "continue later": a `profile_incomplete` account can browse, search and
/// save products while it waits. Each completed step is sent to the backend,
/// which remains the single judge of what is allowed.
class OnboardingScreen extends StatefulWidget {
  const OnboardingScreen({
    super.key,
    required this.api,
    required this.session,
    required this.onDone,
  });

  final ApiClient api;
  final AuthSession session;
  final VoidCallback onDone;

  @override
  State<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends State<OnboardingScreen> {
  final _companyName = TextEditingController();
  final _address = TextEditingController();
  final _phone = TextEditingController();
  final _commercialReg = TextEditingController();
  final _taxId = TextEditingController();
  // Seeded from the account type chosen at sign-up. It used to be hardcoded to
  // 'supplier', so a factory that signed up and continued onboarding was saved
  // as a supplier if it did not notice the dropdown.
  String _companyType = 'supplier';
  bool _busy = false;
  String? _error;
  Map<String, dynamic>? _status;

  bool get _isArabic => Localizations.localeOf(context).languageCode == 'ar';
  String _t(String ar, String en) => _isArabic ? ar : en;

  /// Sign-up account types -> the values this form offers.
  String _typeFromAccount(String accountType) => switch (accountType) {
        'factory' => 'factory',
        'maintenance' => 'maintenance',
        'shipping' => 'shipping',
        'buyer' => 'buyer',
        _ => 'supplier',
      };

  /// The backend stores a mapped `type` (see POST /onboarding/company:
  /// maintenance -> installer, technician -> freelancer, shipping -> logistics).
  /// Reading it back without reversing that map would show "supplier" for a
  /// logistics company and then overwrite it on save.
  String? _typeFromCompany(String? stored) => switch (stored) {
        'factory' => 'factory',
        'supplier' => 'supplier',
        'installer' || 'maintenance' => 'maintenance',
        'logistics' || 'freight' || 'shipping' => 'shipping',
        'buyer' || 'trader' || 'distributor' || 'importer' => 'buyer',
        _ => null,
      };

  @override
  void initState() {
    super.initState();
    _companyType = _typeFromAccount(widget.session.accountType);
    _load();
  }

  @override
  void dispose() {
    _companyName.dispose();
    _address.dispose();
    _phone.dispose();
    _commercialReg.dispose();
    _taxId.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() { _busy = true; _error = null; });
    try {
      final data = await widget.api.get('/onboarding') as Map<String, dynamic>;
      if (!mounted) return;
      setState(() {
        _status = data;
        // Hydrate the form from what is already stored. Previously the fields were
        // always empty, so a user returning to onboarding could not see -- and
        // could silently overwrite -- the data they had already saved.
        final company = (data['company'] as Map?)?.cast<String, dynamic>();
        if (company != null) {
          if (_companyName.text.isEmpty) _companyName.text = (company['name_ar'] ?? '').toString();
          final storedType = _typeFromCompany(company['type']?.toString());
          if (storedType != null) _companyType = storedType;
        }
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (_) {
      if (mounted) {
        setState(() => _error = _t('تعذر تحميل حالة الحساب. تحقق من الاتصال.',
            'Could not load your account status. Check the connection.'));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _submit(void Function() body, String path, Map<String, dynamic> payload,
      {bool patch = false}) async {
    setState(() { _busy = true; _error = null; });
    try {
      final data = patch
          ? await widget.api.patch(path, payload)
          : await widget.api.post(path, payload);
      final map = (data as Map).cast<String, dynamic>();
      if (mounted) {
        setState(() => _status = (map['onboarding'] as Map?)?.cast<String, dynamic>() ?? map);
      }
    } on ApiException catch (e) {
      if (mounted) {
        final missing = (e.details?['missing'] as List?)?.cast<String>() ?? const <String>[];
        setState(() => _error = missing.isEmpty ? e.message : '${e.message} (${missing.join(', ')})');
      }
    } catch (_) {
      if (mounted) setState(() => _error = _t('تعذر الحفظ. حاول مرة أخرى.', 'Could not save. Try again.'));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _saveCompany() async {
    if (_companyName.text.trim().length < 2) {
      setState(() => _error = _t('أدخل اسم الشركة', 'Enter the company name'));
      return;
    }
    await _submit(() {}, '/onboarding/company', {
      'name_ar': _companyName.text.trim(),
      'type': _companyType,
      if (_address.text.trim().isNotEmpty) 'address': _address.text.trim(),
      if (_phone.text.trim().isNotEmpty) 'phone': _phone.text.trim(),
    });
  }

  Future<void> _saveBusiness() async {
    await _submit(() {}, '/onboarding/business', {
      if (_commercialReg.text.trim().isNotEmpty) 'commercial_reg': _commercialReg.text.trim(),
      if (_taxId.text.trim().isNotEmpty) 'tax_id': _taxId.text.trim(),
    }, patch: true);
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final status = _status;
    final missing = ((status?['missing'] as List?) ?? const []).cast<String>();
    final company = (status?['company'] as Map?)?.cast<String, dynamic>();
    final state = (status?['state'] as String?) ?? widget.session.accountState;
    final verified = company?['verification_status'] == 'verified';

    return Scaffold(
      appBar: AppBar(
        title: Text(_t('إكمال الملف', 'Complete your profile')),
        actions: [
          TextButton(onPressed: widget.onDone, child: Text(_t('لاحقًا', 'Later'))),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            _StateChip(state: state, verified: verified, isArabic: _isArabic),
            const SizedBox(height: 16),
            Text(
              _t('يمكنك التصفح والبحث الآن. نطلب بقية البيانات فقط عند الحاجة إليها.',
                  'You can browse and search now. We ask for the rest only when a feature needs it.'),
              style: theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant),
            ),
            const SizedBox(height: 20),
            if (_error != null) ...[
              Text(
                _error!,
                style: TextStyle(color: theme.colorScheme.error),
              ),
              const SizedBox(height: 12),
            ],
            if (_busy) const LinearProgressIndicator(),
            if (missing.contains('company') || company == null) ...[
              Text(_t('بيانات الشركة', 'Company details'), style: theme.textTheme.titleMedium),
              const SizedBox(height: 8),
              TextField(
                controller: _companyName,
                enabled: !_busy,
                decoration: InputDecoration(labelText: _t('اسم الشركة', 'Company name')),
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                initialValue: _companyType,
                decoration: InputDecoration(labelText: _t('النشاط', 'Business type')),
                items: const [
                  DropdownMenuItem(value: 'factory', child: Text('مصنع')),
                  DropdownMenuItem(value: 'supplier', child: Text('مورد')),
                  DropdownMenuItem(value: 'maintenance', child: Text('صيانة وتركيب')),
                  DropdownMenuItem(value: 'shipping', child: Text('شحن ونقل')),
                  // A buyer is a legitimate self-declared type; omitting it forced
                  // every company to pick a supplier-ish label.
                  DropdownMenuItem(value: 'buyer', child: Text('مشترٍ / تاجر')),
                ],
                onChanged: _busy ? null : (v) => setState(() => _companyType = v ?? 'supplier'),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _address,
                enabled: !_busy,
                maxLines: 2,
                decoration: InputDecoration(labelText: _t('العنوان الرئيسي', 'Primary address')),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _phone,
                enabled: !_busy,
                keyboardType: TextInputType.phone,
                decoration: InputDecoration(labelText: _t('هاتف التواصل', 'Contact phone')),
              ),
              const SizedBox(height: 12),
              FilledButton(
                onPressed: _busy ? null : _saveCompany,
                child: Text(_t('حفظ بيانات الشركة', 'Save company details')),
              ),
              const SizedBox(height: 24),
            ] else ...[
              Text(_t('بيانات النشاط (اختياري الآن)', 'Business data (optional for now)'),
                  style: theme.textTheme.titleMedium),
              const SizedBox(height: 8),
              TextField(
                controller: _commercialReg,
                enabled: !_busy,
                decoration: InputDecoration(labelText: _t('السجل التجاري', 'Commercial register')),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _taxId,
                enabled: !_busy,
                decoration: InputDecoration(labelText: _t('البطاقة الضريبية', 'Tax card number')),
              ),
              const SizedBox(height: 12),
              OutlinedButton(
                onPressed: _busy ? null : _saveBusiness,
                child: Text(_t('حفظ بيانات النشاط', 'Save business data')),
              ),
              const SizedBox(height: 16),
              Text(
                _t('الشركة لا تظهر كـ"موثّقة" حتى يعتمدها فريق INDUSTRIX.',
                    'A company is never shown as verified until the INDUSTRIX team approves it.'),
                style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant),
              ),
            ],
            if (missing.isNotEmpty) ...[
              const SizedBox(height: 16),
              Text(_t('المتبقي:', 'Still missing:'), style: theme.textTheme.labelLarge),
              const SizedBox(height: 6),
              Wrap(
                spacing: 6,
                children: missing
                    .map((m) => Chip(label: Text(m), visualDensity: VisualDensity.compact))
                    .toList(),
              ),
            ],
            const SizedBox(height: 24),
            Center(
              child: TextButton(
                onPressed: widget.onDone,
                child: Text(_t('الدخول إلى التطبيق الآن', 'Enter the app now')),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _StateChip extends StatelessWidget {
  const _StateChip({required this.state, required this.verified, required this.isArabic});

  final String state;
  final bool verified;
  final bool isArabic;

  @override
  Widget build(BuildContext context) {
    final labels = <String, Map<String, String>>{
      'new': {'ar': 'حساب جديد', 'en': 'New account'},
      'profile_incomplete': {'ar': 'الملف غير مكتمل', 'en': 'Profile incomplete'},
      'pending_verification': {'ar': 'قيد المراجعة', 'en': 'Pending review'},
      'verified': {'ar': 'موثّق', 'en': 'Verified'},
      'rejected': {'ar': 'مرفوض — يحتاج مراجعة', 'en': 'Rejected — needs review'},
      'suspended': {'ar': 'موقوف', 'en': 'Suspended'},
    };
    final label = labels[state] ?? labels['profile_incomplete']!;
    final scheme = Theme.of(context).colorScheme;
    return Row(
      children: [
        Chip(
          avatar: Icon(
            verified ? Icons.verified : Icons.pending_outlined,
            size: 18,
            color: verified ? scheme.primary : scheme.outline,
          ),
          label: Text(isArabic ? label['ar']! : label['en']!),
        ),
      ],
    );
  }
}

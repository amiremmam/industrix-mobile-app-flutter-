import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../core/api/api_client.dart';
import '../../core/l10n/app_strings.dart';
import '../settings/server_settings_sheet.dart';
import '../orders/admin_hub_stock_sheet.dart';
import '../ratings/company_ratings_sheet.dart';
import '../interests/interests_sheet.dart';
import '../offers/supplier_offers_sheet.dart';
import '../moderation/moderation_queue_sheet.dart';

class ProfileScreen extends StatefulWidget {
  const ProfileScreen({
    super.key,
    required this.api,
    required this.onThemeChanged,
    required this.onLocaleChanged,
    required this.onLogout,
  });
  final ApiClient api;
  final ValueChanged<ThemeMode> onThemeChanged;
  final ValueChanged<String> onLocaleChanged;
  final VoidCallback onLogout;
  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  Map<String, dynamic>? _me;
  String? _error;
  ThemeMode _mode = ThemeMode.system;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load({bool retry = false}) async {
    if (retry) setState(() { _error = null; });
    final prefs = await SharedPreferences.getInstance();
    final stored = prefs.getString('ix_theme') ?? 'system';
    setState(() {
      _mode = switch (stored) {
        'light' => ThemeMode.light,
        'dark' => ThemeMode.dark,
        _ => ThemeMode.system,
      };
    });
    try {
      // Profile data comes from the backend account endpoint (roles included).
      final me = await widget.api.get('/me') as Map<String, dynamic>;
      if (mounted) setState(() => _me = me);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  Future<void> _setTheme(ThemeMode mode) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('ix_theme', mode.name);
    setState(() => _mode = mode);
    widget.onThemeChanged(mode);
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    final theme = Theme.of(context);
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: ListTile(
            leading: const CircleAvatar(child: Icon(Icons.person)),
            title: Text((_me?['full_name'] ?? '—').toString(),
                style: const TextStyle(fontWeight: FontWeight.w800)),
            subtitle: Text('${_me?['email'] ?? _me?['phone'] ?? ''}\n'
                '${AppStrings.get('roles', locale)}: ${((_me?['roles'] as List?) ?? const []).join(', ')}'),
            isThreeLine: true,
          ),
        ),
        if (_error != null)
          Card(
            child: ListTile(
              leading: const Icon(Icons.error_outline),
              title: Text(AppStrings.get('offline', locale)),
              subtitle: Text(_error!, maxLines: 2, overflow: TextOverflow.ellipsis),
              // The card used to be a dead end. Every other screen offers retry;
              // this one now does too, and clears the stale error while trying.
              trailing: TextButton(
                onPressed: () => _load(retry: true),
                child: Text(AppStrings.get('retry', locale)),
              ),
            ),
          ),
        const SizedBox(height: 12),
        Text(AppStrings.get('myCompanies', locale), style: theme.textTheme.titleMedium),
        ...((( _me?['companies'] as List?) ?? const []).map((c) {
          final m = c as Map<String, dynamic>;
          return Card(
            child: ListTile(
              leading: const Icon(Icons.apartment),
              title: Text((m['name_ar'] ?? '').toString()),
              subtitle: Text('${m['type'] ?? ''} · ${m['verification_status'] ?? ''}'),
              trailing: const Icon(Icons.star_outline),
              onTap: m['id'] is num ? () => showModalBottomSheet<void>(
                context: context, isScrollControlled: true,
                builder: (_) => CompanyRatingsSheet(api: widget.api, companyId: (m['id'] as num).toInt()),
              ) : null,
            ),
          );
        })),
        ...(((_me?['companies'] as List?) ?? const []).where((c) =>
            c is Map<String, dynamic> && c['type'] == 'supplier' && c['id'] is num).map((c) {
          final company = c as Map<String, dynamic>;
          return Column(children: [
          Card(child: ListTile(
            leading: const Icon(Icons.inventory_2_outlined),
            title: Text(AppStrings.get('supplierOffers', locale)),
            subtitle: Text((company['name_ar'] ?? '').toString()),
            onTap: () => showModalBottomSheet<void>(
              context: context, isScrollControlled: true,
              builder: (_) => SupplierOffersSheet(api: widget.api, companyId: (company['id'] as num).toInt()),
            ),
          )),
          Card(child: ListTile(
            leading: const Icon(Icons.tune),
            title: Text(AppStrings.get('supplierInterests', locale)),
            subtitle: Text((company['name_ar'] ?? '').toString()),
            onTap: () => showModalBottomSheet<void>(
              context: context, isScrollControlled: true,
              builder: (_) => InterestsSheet(
                api: widget.api, companyId: (company['id'] as num).toInt(),
                canEdit: company['role_in_company'] == 'owner',
              ),
            ),
          )),
          ]);
        })),
        if (((_me?['permissions'] as List?) ?? const []).contains('content.moderate') ||
            ((_me?['roles'] as List?) ?? const []).contains('super_admin'))
          Card(child: ListTile(
            leading: const Icon(Icons.gavel_outlined),
            title: Text(AppStrings.get('moderationQueue', locale)),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => showModalBottomSheet<void>(
              context: context, isScrollControlled: true,
              builder: (_) => ModerationQueueSheet(
                api: widget.api,
                canReviewProducts: ((_me?['permissions'] as List?) ?? const []).contains('products.review') ||
                    ((_me?['roles'] as List?) ?? const []).contains('super_admin'),
              ),
            ),
          )),
        if (((_me?['permissions'] as List?) ?? const []).contains('reports.view') ||
            ((_me?['roles'] as List?) ?? const []).contains('super_admin'))
          Card(child: ListTile(
            leading: const Icon(Icons.warehouse_outlined),
            title: Text(AppStrings.get('adminHubStock', locale)),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => showModalBottomSheet<void>(
              context: context,
              isScrollControlled: true,
              builder: (_) => AdminHubStockSheet(api: widget.api),
            ),
          )),
        const SizedBox(height: 16),
        Text(AppStrings.get('theme', locale), style: theme.textTheme.titleMedium),
        const SizedBox(height: 8),
        SegmentedButton<ThemeMode>(
          segments: [
            ButtonSegment(value: ThemeMode.system, label: Text(AppStrings.get('themeSystem', locale))),
            ButtonSegment(value: ThemeMode.light, label: Text(AppStrings.get('themeLight', locale))),
            ButtonSegment(value: ThemeMode.dark, label: Text(AppStrings.get('themeDark', locale))),
          ],
          selected: {_mode},
          onSelectionChanged: (s) => _setTheme(s.first),
        ),
        const SizedBox(height: 16),
        Card(
          child: ListTile(
            leading: const Icon(Icons.dns_outlined),
            title: Text(AppStrings.get('serverSettings', locale)),
            subtitle: Text(AppStrings.get('serverUrl', locale), maxLines: 1, overflow: TextOverflow.ellipsis),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => ServerSettingsSheet.show(context, widget.api),
          ),
        ),
        const SizedBox(height: 16),
        Text(AppStrings.get('language', locale), style: theme.textTheme.titleMedium),
        const SizedBox(height: 8),
        SegmentedButton<String>(
          segments: const [
            ButtonSegment(value: 'ar', label: Text('العربية')),
            ButtonSegment(value: 'en', label: Text('English')),
          ],
          selected: {locale.languageCode},
          onSelectionChanged: (s) => widget.onLocaleChanged(s.first),
        ),
        const SizedBox(height: 24),
        OutlinedButton.icon(
          onPressed: widget.onLogout,
          icon: const Icon(Icons.logout),
          label: Text(AppStrings.get('logout', locale)),
        ),
        const SizedBox(height: 24),
        Center(
          child: Text('${AppStrings.get('version', locale)} 1.0.0 (1)',
              style: theme.textTheme.bodySmall),
        ),
      ],
    );
  }
}

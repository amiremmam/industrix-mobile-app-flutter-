import 'package:flutter/material.dart';
import '../../core/api/api_client.dart';
import '../../core/api/repositories.dart';
import '../../core/l10n/app_strings.dart';

/// Editing is limited to the controls represented here. PATCH deliberately omits
/// categories and service areas, so changing availability cannot erase them.
class InterestsSheet extends StatefulWidget {
  const InterestsSheet({super.key, required this.api, required this.companyId, required this.canEdit});
  final ApiClient api;
  final int companyId;
  final bool canEdit;

  @override
  State<InterestsSheet> createState() => _InterestsSheetState();
}

class _InterestsSheetState extends State<InterestsSheet> {
  late final InterestsRepository _repo = InterestsRepository(widget.api);
  Map<String, dynamic>? _data;
  bool _loading = true;
  bool _failed = false;
  bool _saving = false;
  bool _accepting = false;
  String _availability = 'available';

  @override
  void initState() {
    super.initState();
    _load();
  }

  void _apply(Map<String, dynamic> data) {
    final profile = (data['profile'] as Map<String, dynamic>?) ?? {};
    final accepting = profile['accepting_requests'];
    final availability = profile['availability'];
    _data = data;
    _accepting = accepting == true || accepting == 1;
    _availability = ['available', 'limited', 'unavailable'].contains(availability) ? availability as String : 'available';
  }

  Future<void> _load() async {
    setState(() { _loading = true; _failed = false; });
    try {
      final data = await _repo.profile(widget.companyId);
      if (mounted) setState(() { _apply(data); _loading = false; });
    } catch (_) {
      if (mounted) setState(() { _failed = true; _loading = false; });
    }
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    final locale = Localizations.localeOf(context);
    try {
      final data = await _repo.update(widget.companyId, {
        'accepting_requests': _accepting,
        'availability': _availability,
      });
      if (!mounted) return;
      setState(() { _apply(data); _saving = false; });
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(AppStrings.get('interestSaved', locale))));
    } catch (_) {
      if (!mounted) return;
      setState(() => _saving = false);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(AppStrings.get('interestSaveFailed', locale))));
    }
  }

  String _names(String key, Locale locale) {
    final entries = (_data?[key] as List?) ?? const [];
    final values = entries.whereType<Map<String, dynamic>>().map((e) =>
      (locale.languageCode == 'ar' ? e['name_ar'] : e['name_en'] ?? e['name_ar'])?.toString() ?? '').where((s) => s.isNotEmpty);
    return values.isEmpty ? '—' : values.join('، ');
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return SizedBox(height: MediaQuery.sizeOf(context).height * .75,
      child: _loading ? Center(child: Text(AppStrings.get('loading', locale)))
        : _failed ? Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
            Text(AppStrings.get('offline', locale)),
            TextButton(onPressed: _load, child: Text(AppStrings.get('retry', locale))),
          ]))
        : ListView(padding: const EdgeInsets.all(16), children: [
            Text(AppStrings.get('supplierInterests', locale), style: Theme.of(context).textTheme.titleLarge),
            if (!widget.canEdit) Text(AppStrings.get('interestReadOnly', locale)),
            SwitchListTile(
              title: Text(AppStrings.get('interestAccepting', locale)),
              value: _accepting,
              onChanged: widget.canEdit && !_saving ? (value) => setState(() => _accepting = value) : null,
            ),
            DropdownButtonFormField<String>(
              value: _availability,
              decoration: InputDecoration(labelText: AppStrings.get('interestAvailability', locale)),
              items: [
                DropdownMenuItem(value: 'available', child: Text(AppStrings.get('interestAvailable', locale))),
                DropdownMenuItem(value: 'limited', child: Text(AppStrings.get('interestLimited', locale))),
                DropdownMenuItem(value: 'unavailable', child: Text(AppStrings.get('interestUnavailable', locale))),
              ],
              onChanged: widget.canEdit && !_saving ? (value) {
                if (value != null) setState(() => _availability = value);
              } : null,
            ),
            const SizedBox(height: 16),
            Text('${AppStrings.get('interestCategories', locale)}: ${_names('taxonomy_detail', locale)}'),
            Text('${AppStrings.get('interestAreas', locale)}: ${_names('governorates', locale)}'),
            if (widget.canEdit) ElevatedButton(
              onPressed: _saving ? null : _save,
              child: Text(AppStrings.get('save', locale)),
            ),
          ]));
  }
}

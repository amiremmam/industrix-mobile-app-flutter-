import 'package:flutter/material.dart';
import '../../core/api/api_client.dart';
import '../../core/api/repositories.dart';
import '../../core/l10n/app_strings.dart';
import 'interest_picker.dart';

/// Only explicitly changed collections and numeric fields are sent in the PATCH.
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
  final _min = TextEditingController();
  final _max = TextEditingController();
  final _capacity = TextEditingController();
  final _lead = TextEditingController();
  final Set<String> _dirtyNumbers = {};
  Map<int, Map<String, dynamic>> _categories = {};
  Map<int, Map<String, dynamic>> _areas = {};
  bool _categoriesChanged = false;
  bool _areasChanged = false;
  bool _conflict = false;
  String? _snapshot;
  int? _primary;

  @override
  void dispose() {
    _min.dispose(); _max.dispose(); _capacity.dispose(); _lead.dispose();
    super.dispose();
  }

  @override
  void initState() {
    super.initState();
    _load();
  }

  void _apply(Map<String, dynamic> data) {
    final profile = (data['profile'] as Map<String, dynamic>?) ?? {};
    final accepting = profile['accepting_requests'];
    final availability = profile['availability'];
    final snapshot = data['snapshot'];
    if (snapshot is! String || !RegExp(r'^[0-9a-f]{64}$').hasMatch(snapshot)) {
      throw const FormatException('Missing interest snapshot');
    }
    _snapshot = snapshot;
    _conflict = false;
    _data = data;
    _min.text = profile['min_qty']?.toString() ?? '';
    _max.text = profile['max_qty']?.toString() ?? '';
    _capacity.text = profile['monthly_capacity']?.toString() ?? '';
    _lead.text = profile['lead_days']?.toString() ?? '';
    _dirtyNumbers.clear();
    _categories = {for (final e in (data['taxonomy_detail'] as List? ?? []).whereType<Map<String, dynamic>>())
      if (e['taxonomy_node_id'] is num) (e['taxonomy_node_id'] as num).toInt(): e};
    _areas = {for (final e in (data['governorates'] as List? ?? []).whereType<Map<String, dynamic>>())
      if (e['governorate_id'] is num) (e['governorate_id'] as num).toInt(): e};
    _primary = null;
    for (final entry in _categories.entries) {
      if (entry.value['is_primary'] == 1 || entry.value['is_primary'] == true) _primary = entry.key;
    }
    _categoriesChanged = false;
    _areasChanged = false;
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
    final locale = Localizations.localeOf(context);
    final controllers = {'min_qty': _min, 'max_qty': _max, 'monthly_capacity': _capacity, 'lead_days': _lead};
    final parsed = <String, num?>{};
    for (final entry in controllers.entries) {
      final text = entry.value.text.trim();
      final number = text.isEmpty ? null : num.tryParse(text);
      if (text.isNotEmpty && (number == null || !number.isFinite || number < 0 ||
          (entry.key == 'lead_days' && number != number.roundToDouble()))) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(AppStrings.get('interestNumericInvalid', locale))));
        return;
      }
      parsed[entry.key] = number;
    }
    if (parsed['min_qty'] != null && parsed['max_qty'] != null && parsed['min_qty']! > parsed['max_qty']!) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(AppStrings.get('interestNumericInvalid', locale))));
      return;
    }
    final changes = <String, dynamic>{'expected_snapshot': _snapshot, 'accepting_requests': _accepting, 'availability': _availability};
    for (final key in _dirtyNumbers) {
      changes[key] = key == 'lead_days' ? parsed[key]?.toInt() : parsed[key];
    }
    if (_categoriesChanged) {
      changes['taxonomy_node_ids'] = _categories.keys.toList();
      if (_primary != null) changes['primary_node_id'] = _primary;
    }
    if (_areasChanged) changes['governorate_ids'] = _areas.keys.toList();
    setState(() => _saving = true);
    try {
      final data = await _repo.update(widget.companyId, changes);
      if (!mounted) return;
      setState(() { _apply(data); _saving = false; });
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(AppStrings.get('interestSaved', locale))));
    } catch (e) {
      if (!mounted) return;
      setState(() { _saving = false; _conflict = e is ApiException && e.code == 'INTERESTS_STALE'; });
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(AppStrings.get(
        _conflict ? 'interestConflict' : 'interestSaveFailed', locale))));
    }
  }

  Future<void> _editSelection(bool categories) async {
    final selected = await showModalBottomSheet<Map<int, Map<String, dynamic>>>(context: context,
      isScrollControlled: true, builder: (_) => InterestPicker(repo: _repo, categories: categories,
        initial: (categories ? _categories : _areas).values.toList()));
    if (!mounted || selected == null) return;
    setState(() {
      if (categories) {
        _categories = selected;
        if (!_categories.containsKey(_primary)) _primary = _categories.isEmpty ? null : _categories.keys.first;
        _categoriesChanged = true;
      } else {
        _areas = selected;
        _areasChanged = true;
      }
    });
  }

  Widget _numberField(String label, String key, TextEditingController controller, Locale locale) => TextField(
    controller: controller, enabled: widget.canEdit && !_saving,
    keyboardType: const TextInputType.numberWithOptions(decimal: true),
    decoration: InputDecoration(labelText: AppStrings.get(label, locale)),
    onChanged: (_) => _dirtyNumbers.add(key),
  );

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
            if (_conflict) Column(children: [
              Text(AppStrings.get('interestConflict', locale)),
              TextButton(onPressed: _load, child: Text(AppStrings.get('interestReloadDiscard', locale))),
            ]),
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
            Text('${AppStrings.get('interestCategories', locale)}: ${_categoriesChanged ? _categories.values.map((e) => (locale.languageCode == 'ar' ? e['name_ar'] : e['name_en'] ?? e['name_ar']).toString()).join('، ') : _names('taxonomy_detail', locale)}'),
            if (widget.canEdit) TextButton(onPressed: _saving ? null : () => _editSelection(true),
              child: Text(AppStrings.get('interestEditCategories', locale))),
            if (widget.canEdit && _categories.isNotEmpty) DropdownButtonFormField<int>(
              value: _primary, decoration: InputDecoration(labelText: AppStrings.get('interestPrimary', locale)),
              items: _categories.entries.map((e) => DropdownMenuItem(value: e.key,
                child: Text((locale.languageCode == 'ar' ? e.value['name_ar'] : e.value['name_en'] ?? e.value['name_ar']).toString()))).toList(),
              onChanged: _saving ? null : (id) => setState(() { _primary = id; _categoriesChanged = true; })),
            Text('${AppStrings.get('interestAreas', locale)}: ${_areasChanged ? _areas.values.map((e) => (locale.languageCode == 'ar' ? e['name_ar'] : e['name_en'] ?? e['name_ar']).toString()).join('، ') : _names('governorates', locale)}'),
            if (widget.canEdit) TextButton(onPressed: _saving ? null : () => _editSelection(false),
              child: Text(AppStrings.get('interestEditAreas', locale))),
            _numberField('interestMin', 'min_qty', _min, locale),
            _numberField('interestMax', 'max_qty', _max, locale),
            _numberField('interestCapacity', 'monthly_capacity', _capacity, locale),
            _numberField('interestLead', 'lead_days', _lead, locale),
            if (widget.canEdit) ElevatedButton(
              onPressed: _saving || _conflict ? null : _save,
              child: Text(AppStrings.get('save', locale)),
            ),
          ]));
  }
}

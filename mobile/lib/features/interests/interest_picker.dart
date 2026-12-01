import 'package:flutter/material.dart';
import '../../core/api/repositories.dart';
import '../../core/l10n/app_strings.dart';

/// Returns the full selected set only after an explicit save; cancel never edits it.
class InterestPicker extends StatefulWidget {
  const InterestPicker({super.key, required this.repo, required this.categories, required this.initial});
  final InterestsRepository repo;
  final bool categories;
  final List<Map<String, dynamic>> initial;

  @override
  State<InterestPicker> createState() => _InterestPickerState();
}

class _InterestPickerState extends State<InterestPicker> {
  final _query = TextEditingController();
  late final Map<int, Map<String, dynamic>> _selected = {
    for (final item in widget.initial)
      if ((item[widget.categories ? 'taxonomy_node_id' : 'governorate_id'] ?? item['id']) is num)
        ((item[widget.categories ? 'taxonomy_node_id' : 'governorate_id'] ?? item['id']) as num).toInt(): item,
  };
  Future<List<dynamic>>? _future;

  @override
  void initState() {
    super.initState();
    if (!widget.categories) _future = widget.repo.governorates();
  }
  @override
  void dispose() { _query.dispose(); super.dispose(); }

  void _search() {
    final q = _query.text.trim();
    if (q.isEmpty) return;
    setState(() { _future = widget.repo.categories(q); });
  }
  String _name(Map<String, dynamic> item, Locale locale) =>
      (locale.languageCode == 'ar' ? item['name_ar'] : item['name_en'] ?? item['name_ar'])?.toString() ?? '';

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    String tr(String key) => AppStrings.get(key, locale);
    return SafeArea(child: SizedBox(height: MediaQuery.sizeOf(context).height * .85,
      child: Column(children: [
        Padding(padding: const EdgeInsets.all(12), child: Text(tr(widget.categories ? 'interestEditCategories' : 'interestEditAreas'),
          style: Theme.of(context).textTheme.titleLarge)),
        Text(tr('interestSelectHint')),
        if (widget.categories) Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: Row(children: [
          Expanded(child: TextField(controller: _query, decoration: InputDecoration(labelText: tr('interestSearchCategory')),
            onSubmitted: (_) => _search())),
          TextButton(onPressed: _search, child: Text(tr('interestSearch'))),
        ])),
        Text('${tr('interestSelected')}: ${_selected.length}'),
        if (_selected.isNotEmpty) SizedBox(height: 56, child: ListView(scrollDirection: Axis.horizontal, children: [
          for (final entry in _selected.entries) Padding(padding: const EdgeInsets.symmetric(horizontal: 4), child: InputChip(
            label: Text(_name(entry.value, locale)), onDeleted: () => setState(() { _selected.remove(entry.key); }))),
        ])),
        Expanded(child: _future == null ? Center(child: Text(tr('interestSearchCategory'))) : FutureBuilder<List<dynamic>>(
          future: _future, builder: (context, snap) {
            if (snap.connectionState != ConnectionState.done) return Center(child: Text(tr('loading')));
            if (snap.hasError) return Center(child: TextButton(onPressed: () {
              if (widget.categories) { _search(); } else { setState(() { _future = widget.repo.governorates(); }); }
            }, child: Text(tr('retry'))));
            final items = snap.data ?? [];
            if (items.isEmpty) return Center(child: Text(tr('noResults')));
            return ListView.builder(itemCount: items.length, itemBuilder: (context, index) {
              final item = items[index] as Map<String, dynamic>;
              final id = (item['id'] as num).toInt();
              return CheckboxListTile(title: Text(_name(item, locale)), value: _selected.containsKey(id),
                onChanged: (v) => setState(() {
                  if (v == false) { _selected.remove(id); return; }
                  if (_selected.length >= (widget.categories ? 200 : 50)) {
                    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('interestLimit'))));
                    return;
                  }
                  _selected[id] = item;
                }));
            });
          })),
        ElevatedButton(onPressed: () => Navigator.pop(context, _selected), child: Text(tr('save'))),
      ]),
    ));
  }
}

import 'package:flutter/material.dart';
import '../../core/api/api_client.dart';
import '../../core/api/repositories.dart';
import '../../core/l10n/app_strings.dart';

class RfqScreen extends StatefulWidget {
  const RfqScreen({super.key});
  @override
  State<RfqScreen> createState() => _RfqScreenState();
}

class _RfqScreenState extends State<RfqScreen> {
  late final TradingRepository _repo = TradingRepository(ApiClient());
  late Future<List<dynamic>> _future;

  @override
  void initState() {
    super.initState();
    _future = _repo.rfqs();
  }

  Future<void> _create() async {
    final locale = Localizations.localeOf(context);
    final companyId = TextEditingController();
    final title = TextEditingController();
    final items = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => AlertDialog(
        title: Text(AppStrings.get('createRfq', locale)),
        content: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            TextField(controller: companyId, keyboardType: TextInputType.number, decoration: InputDecoration(labelText: AppStrings.get('companyId', locale))),
            TextField(controller: title, decoration: InputDecoration(labelText: AppStrings.get('title', locale))),
            TextField(controller: items, maxLines: 3, decoration: InputDecoration(labelText: AppStrings.get('itemsHint', locale))),
          ]),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('✕')),
          ElevatedButton(
            onPressed: () => Navigator.pop(context, true),
            child: Text(AppStrings.get('create', locale)),
          ),
        ],
      ),
    );
    if (ok != true) return;
    try {
      final parsed = items.text.split('\n').where((l) => l.trim().isNotEmpty).map((line) {
        final parts = line.split(';');
        return {'description': parts[0].trim(), 'qty': parts.length > 1 ? (num.tryParse(parts[1].trim()) ?? 1) : 1};
      }).toList();
      await _repo.createRfq({
        'buyer_company_id': int.tryParse(companyId.text.trim()) ?? 0,
        'title': title.text.trim(),
        'items': parsed,
      });
      setState(() => _future = _repo.rfqs());
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(AppStrings.get('saved', locale))));
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _create,
        icon: const Icon(Icons.add),
        label: Text(AppStrings.get('createRfq', locale)),
      ),
      body: FutureBuilder<List<dynamic>>(
        future: _future,
        builder: (context, snap) {
          if (snap.connectionState == ConnectionState.waiting) return Center(child: Text(AppStrings.get('loading', locale)));
          if (snap.hasError) return Center(child: Text(AppStrings.get('offline', locale)));
          final items = snap.data ?? [];
          if (items.isEmpty) return Center(child: Text(AppStrings.get('noResults', locale)));
          return ListView.builder(
            itemCount: items.length,
            itemBuilder: (context, i) {
              final r = items[i] as Map<String, dynamic>;
              return Card(
                margin: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                child: ListTile(
                  title: Text(r['title']?.toString() ?? '', style: const TextStyle(fontWeight: FontWeight.w800)),
                  subtitle: Text('${r['status'] ?? ''} · ${r['type'] ?? ''}'),
                ),
              );
            },
          );
        },
      ),
    );
  }
}

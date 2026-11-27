import 'package:flutter/material.dart';
import '../../core/api/api_client.dart';
import '../../core/api/repositories.dart';
import '../../core/l10n/app_strings.dart';

class CatalogScreen extends StatefulWidget {
  CatalogScreen({super.key});
  final CatalogRepository _repo = CatalogRepository(ApiClient());
  @override
  State<CatalogScreen> createState() => _CatalogScreenState();
}

class _CatalogScreenState extends State<CatalogScreen> {
  Future<List<dynamic>>? _future;
  final _search = TextEditingController();

  @override
  void initState() {
    super.initState();
    _future = widget._repo.products();
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.all(12),
          child: TextField(
            controller: _search,
            decoration: InputDecoration(
              hintText: AppStrings.get('searchHint', locale),
              prefixIcon: const Icon(Icons.search),
            ),
            onSubmitted: (q) => setState(() => _future = widget._repo.products(q: q)),
          ),
        ),
        Expanded(
          child: FutureBuilder<List<dynamic>>(
            future: _future,
            builder: (context, snap) {
              if (snap.connectionState == ConnectionState.waiting) {
                return Center(child: Text(AppStrings.get('loading', locale)));
              }
              if (snap.hasError) {
                return Center(
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    Text(AppStrings.get('offline', locale), textAlign: TextAlign.center),
                    const SizedBox(height: 12),
                    ElevatedButton(
                      onPressed: () => setState(() => _future = widget._repo.products(q: _search.text)),
                      child: Text(AppStrings.get('retry', locale)),
                    ),
                  ]),
                );
              }
              final items = snap.data ?? [];
              if (items.isEmpty) return Center(child: Text(AppStrings.get('noResults', locale)));
              return ListView.builder(
                itemCount: items.length,
                itemBuilder: (context, i) {
                  final p = items[i] as Map<String, dynamic>;
                  return Card(
                    margin: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                    child: ListTile(
                      title: Text(p['name_ar']?.toString() ?? '', style: const TextStyle(fontWeight: FontWeight.w800)),
                      subtitle: Text('${p['sku'] ?? ''} · ${p['brand_name'] ?? ''} · ${p['status'] ?? ''}'),
                      trailing: const Icon(Icons.chevron_left),
                      onTap: () => _openProduct(context, p['id'] as int),
                    ),
                  );
                },
              );
            },
          ),
        ),
      ],
    );
  }

  Future<void> _openProduct(BuildContext context, int id) async {
    final locale = Localizations.localeOf(context);
    try {
      final p = await widget._repo.product(id) as Map<String, dynamic>;
      if (!context.mounted) return;
      showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        builder: (_) => Padding(
          padding: const EdgeInsets.all(20),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(p['name_ar']?.toString() ?? '', style: Theme.of(context).textTheme.headlineSmall),
            const SizedBox(height: 8),
            Text('${p['sku'] ?? ''} · ${p['brand_name'] ?? ''}'),
            Text(p['description_ar']?.toString() ?? ''),
            const SizedBox(height: 12),
            Text(AppStrings.get('catalog', locale), style: Theme.of(context).textTheme.titleMedium),
            ...((p['offers'] as List?) ?? []).map((o) {
              final m = o as Map<String, dynamic>;
              return ListTile(title: Text(m['company_ar']?.toString() ?? ''), trailing: Text('${m['price']} ${m['currency']}'));
            }),
          ]),
        ),
      );
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }
}

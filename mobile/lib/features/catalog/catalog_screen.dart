import 'package:flutter/material.dart';
import '../../core/api/api_client.dart';
import '../../core/api/repositories.dart';
import '../../core/l10n/app_strings.dart';
import '../../core/theme/app_theme.dart';
import '../../core/util/formatting.dart';
import '../moderation/report_dialog.dart';

class CatalogScreen extends StatefulWidget {
  const CatalogScreen({super.key, this.api});
  final ApiClient? api;
  @override
  State<CatalogScreen> createState() => _CatalogScreenState();
}

class _CatalogScreenState extends State<CatalogScreen> {
  late final CatalogRepository _repo = CatalogRepository(widget.api ?? ApiClient());
  Future<Paged>? _future;
  final _search = TextEditingController();
  String _query = '';
  int _page = 1;

  @override
  void initState() {
    super.initState();
    _future = _repo.products();
  }

  // Start the request first, then hand the Future to the builder: a setState
  // callback must never return a Future (Flutter asserts on async closures).
  void _load([String? q, int page = 1]) {
    final query = (q ?? '').trim();
    final future = _repo.products(q: query, page: page);
    setState(() { _query = query; _page = page; _future = future; });
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 12, 12, 4),
          child: TextField(
            controller: _search,
            textInputAction: TextInputAction.search,
            decoration: InputDecoration(
              hintText: AppStrings.get('searchHint', locale),
              prefixIcon: const Icon(Icons.search),
              suffixIcon: IconButton(
                icon: const Icon(Icons.clear),
                onPressed: () { _search.clear(); _load(); },
              ),
            ),
            onSubmitted: _load,
          ),
        ),
        Expanded(
          child: FutureBuilder<Paged>(
            future: _future,
            builder: (context, snap) {
              if (snap.connectionState == ConnectionState.waiting) {
                return Center(child: Text(AppStrings.get('loading', locale)));
              }
              if (snap.hasError) {
                return Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(mainAxisSize: MainAxisSize.min, children: [
                      Text(AppStrings.get('offline', locale), textAlign: TextAlign.center),
                      const SizedBox(height: 12),
                      ElevatedButton(
                        onPressed: () => _load(_query, _page),
                        child: Text(AppStrings.get('retry', locale)),
                      ),
                    ]),
                  ),
                );
              }
              final paged = snap.data!;
              final items = paged.items;
              return Column(children: [
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
                  child: Align(
                    alignment: AlignmentDirectional.centerStart,
                    child: Text('${paged.total} ${AppStrings.get('productsCount', locale)}',
                        style: Theme.of(context).textTheme.bodySmall),
                  ),
                ),
                Expanded(
                  child: items.isEmpty ? Center(child: Text(AppStrings.get('noResults', locale))) : ListView.builder(
                    itemCount: items.length,
                    itemBuilder: (context, i) {
                      final p = items[i] as Map<String, dynamic>;
                      return AppTheme.card(context, child: ListTile(
                          title: Text(locale.languageCode == 'en'
                              ? (p['name_en'] ?? p['name_ar'] ?? '')
                              : (p['name_ar'] ?? p['name_en'] ?? ''),
                              style: const TextStyle(fontWeight: FontWeight.w800)),
                          subtitle: Text('${p['sku'] ?? ''}'
                              '${p['brand_name'] != null ? ' · ${p['brand_name']}' : ''}'),
                          trailing: const Icon(Icons.chevron_right),
                          onTap: () => _openProduct(p['id'] as int),
                        ));
                    },
                  ),
                ),
                if (paged.limit > 0 && (paged.total > paged.limit || paged.page > 1))
                  Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                    TextButton(onPressed: paged.page > 1 ? () => _load(_query, paged.page - 1) : null,
                      child: Text(AppStrings.get('previousPage', locale))),
                    Text('${paged.page} / ${(paged.total / paged.limit).ceil()}'),
                    TextButton(onPressed: paged.page * paged.limit < paged.total ? () => _load(_query, paged.page + 1) : null,
                      child: Text(AppStrings.get('nextPage', locale))),
                  ]),
              ]);
            },
          ),
        ),
      ],
    );
  }

  Future<void> _openProduct(int id) async {
    final locale = Localizations.localeOf(context);
    try {
      final p = await _repo.product(id);
      if (!mounted) return;
      await showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        builder: (ctx) => DraggableScrollableSheet(
          expand: false,
          initialChildSize: 0.7,
          maxChildSize: 0.95,
          builder: (ctx, scroll) => ListView(
            controller: scroll,
            padding: const EdgeInsets.all(20),
            children: [
              Text(
                locale.languageCode == 'en' ? (p['name_en'] ?? p['name_ar'] ?? '') : (p['name_ar'] ?? ''),
                style: Theme.of(ctx).textTheme.headlineSmall,
              ),
              const SizedBox(height: 6),
              Text('${p['sku'] ?? ''}${p['brand_name'] != null ? ' · ${p['brand_name']}' : ''}',
                  style: Theme.of(ctx).textTheme.bodySmall),
              if ((p['description_ar'] ?? '').toString().isNotEmpty) ...[
                const SizedBox(height: 12),
                Text(locale.languageCode == 'en'
                    ? (p['description_en'] ?? p['description_ar']).toString()
                    : p['description_ar'].toString()),
              ],
              const SizedBox(height: 20),
              Align(alignment: AlignmentDirectional.centerStart, child: TextButton.icon(
                onPressed: () => showDialog<void>(context: ctx, builder: (_) => ReportDialog(
                  api: widget.api ?? ApiClient(), targetKind: 'product', targetId: id,
                )),
                icon: const Icon(Icons.flag_outlined),
                label: Text(AppStrings.get('reportProduct', locale)),
              )),
              Text(AppStrings.get('offersTitle', locale), style: Theme.of(ctx).textTheme.titleMedium),
              if (((p['offers'] as List?) ?? const []).isEmpty)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  child: Text(AppStrings.get('noOffers', locale), style: Theme.of(ctx).textTheme.bodySmall),
                ),
              ...((p['offers'] as List?) ?? const []).map((o) {
                final m = o as Map<String, dynamic>;
                return ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text((m['company_ar'] ?? '').toString()),
                  subtitle: Text('${AppStrings.get('stock', locale)}: ${m['stock_qty'] ?? '-'}'),
                  trailing: Text(
                    money(m['price'], m['currency']?.toString() ?? 'EGP'),
                    style: const TextStyle(fontWeight: FontWeight.w800),
                  ),
                );
              }),
            ],
          ),
        ),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }
}

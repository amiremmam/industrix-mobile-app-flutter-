import 'package:flutter/material.dart';
import '../../core/api/api_client.dart';
import '../../core/api/repositories.dart';
import '../../core/l10n/app_strings.dart';
import '../../core/util/formatting.dart';

/// The server checks both capability and company membership on every request.
class SupplierOffersSheet extends StatefulWidget {
  const SupplierOffersSheet({super.key, required this.api, required this.companyId});
  final ApiClient api;
  final int companyId;

  @override
  State<SupplierOffersSheet> createState() => _SupplierOffersSheetState();
}

class _SupplierOffersSheetState extends State<SupplierOffersSheet> {
  late final SupplierOffersRepository _repo = SupplierOffersRepository(widget.api);
  int _page = 1;
  late Future<Paged> _future = _repo.offers(widget.companyId, page: _page);

  void _load(int page) => setState(() {
    _page = page;
    _future = _repo.offers(widget.companyId, page: page);
  });

  Future<void> _create() async {
    final created = await showModalBottomSheet<bool>(
      context: context, isScrollControlled: true,
      builder: (_) => _CreateOfferSheet(api: widget.api, companyId: widget.companyId),
    );
    if (mounted && created == true) _load(1);
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return SizedBox(height: MediaQuery.sizeOf(context).height * .75,
      child: FutureBuilder<Paged>(future: _future, builder: (context, snap) {
        if (snap.connectionState == ConnectionState.waiting) {
          return Center(child: Text(AppStrings.get('loading', locale)));
        }
        if (snap.hasError) {
          return Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
            Text(AppStrings.get('offline', locale)),
            TextButton(onPressed: () => _load(_page), child: Text(AppStrings.get('retry', locale))),
          ]));
        }
        final data = snap.data!;
        return Column(children: [
          Padding(padding: const EdgeInsets.all(16), child: Text(AppStrings.get('supplierOffers', locale),
            style: Theme.of(context).textTheme.titleLarge)),
          TextButton.icon(onPressed: _create, icon: const Icon(Icons.add),
            label: Text(AppStrings.get('addSupplyOffer', locale))),
          Expanded(child: data.items.isEmpty
            ? Center(child: Text(AppStrings.get('noSupplierOffers', locale)))
            : ListView.builder(itemCount: data.items.length, itemBuilder: (context, index) {
                final offer = data.items[index] as Map<String, dynamic>;
                final name = locale.languageCode == 'ar' ? offer['product_name_ar'] : offer['product_name_en'] ?? offer['product_name_ar'];
                return ListTile(
                  title: Text((name ?? '').toString()),
                  subtitle: Text('${offer['status'] ?? ''} · ${AppStrings.get('stock', locale)}: ${offer['stock_qty'] ?? '—'}'),
                  trailing: Text(money(offer['price'], (offer['currency'] ?? 'EGP').toString())),
                );
              })),
          Row(mainAxisAlignment: MainAxisAlignment.center, children: [
            TextButton(onPressed: _page > 1 ? () => _load(_page - 1) : null,
              child: Text(AppStrings.get('previousPage', locale))),
            Text('$_page'),
            TextButton(onPressed: _page * data.limit < data.total ? () => _load(_page + 1) : null,
              child: Text(AppStrings.get('nextPage', locale))),
          ]),
        ]);
      }));
  }
}

class _CreateOfferSheet extends StatefulWidget {
  const _CreateOfferSheet({required this.api, required this.companyId});
  final ApiClient api;
  final int companyId;

  @override
  State<_CreateOfferSheet> createState() => _CreateOfferSheetState();
}

class _CreateOfferSheetState extends State<_CreateOfferSheet> {
  late final SupplierOffersRepository _repo = SupplierOffersRepository(widget.api);
  late Future<Paged> _products = CatalogRepository(widget.api).products();
  final _search = TextEditingController();
  final _price = TextEditingController();
  final _minimum = TextEditingController(text: '1');
  final _stock = TextEditingController(text: '0');
  int? _productId;
  bool _saving = false;

  @override
  void dispose() {
    _search.dispose();
    _price.dispose();
    _minimum.dispose();
    _stock.dispose();
    super.dispose();
  }

  void _searchProducts() => setState(() {
    _productId = null;
    _products = CatalogRepository(widget.api).products(q: _search.text);
  });

  Future<void> _submit() async {
    final locale = Localizations.localeOf(context);
    final price = double.tryParse(_price.text.trim());
    final minimum = int.tryParse(_minimum.text.trim());
    final stock = int.tryParse(_stock.text.trim());
    if (_productId == null || price == null || !price.isFinite || price < 0 ||
        minimum == null || minimum < 1 || stock == null || stock < 0) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(AppStrings.get('required', locale))));
      return;
    }
    setState(() => _saving = true);
    try {
      await _repo.createOffer({
        'company_id': widget.companyId, 'product_id': _productId, 'price': price,
        'currency': 'EGP', 'moq': minimum, 'stock_qty': stock,
      });
      if (mounted) Navigator.pop(context, true);
    } catch (_) {
      if (!mounted) return;
      setState(() => _saving = false);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(AppStrings.get('offerSaveFailed', locale))));
    }
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return Padding(padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SizedBox(height: MediaQuery.sizeOf(context).height * .7,
        child: FutureBuilder<Paged>(future: _products, builder: (context, snap) {
          if (snap.connectionState == ConnectionState.waiting) return const Center(child: CircularProgressIndicator());
          if (snap.hasError) return Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
            Text(AppStrings.get('offline', locale)),
            TextButton(onPressed: () => setState(() => _products = CatalogRepository(widget.api).products()),
              child: Text(AppStrings.get('retry', locale))),
          ]));
          final products = snap.data!.items.whereType<Map<String, dynamic>>().where((p) => p['id'] is num).toList();
          return ListView(padding: const EdgeInsets.all(16), children: [
            Text(AppStrings.get('addSupplyOffer', locale), style: Theme.of(context).textTheme.titleLarge),
            TextField(
              controller: _search,
              textInputAction: TextInputAction.search,
              decoration: InputDecoration(labelText: AppStrings.get('searchHint', locale),
                suffixIcon: IconButton(icon: const Icon(Icons.search), onPressed: _searchProducts)),
              onSubmitted: (_) => _searchProducts(),
            ),
            DropdownButtonFormField<int>(
              value: _productId,
              decoration: InputDecoration(labelText: AppStrings.get('selectProduct', locale)),
              items: products.map((p) => DropdownMenuItem<int>(
                value: (p['id'] as num).toInt(),
                child: Text((locale.languageCode == 'ar' ? p['name_ar'] : p['name_en'] ?? p['name_ar']).toString()),
              )).toList(),
              onChanged: _saving ? null : (id) => setState(() => _productId = id),
            ),
            TextField(controller: _price, keyboardType: const TextInputType.numberWithOptions(decimal: true),
              decoration: InputDecoration(labelText: AppStrings.get('offerPrice', locale))),
            TextField(controller: _minimum, keyboardType: TextInputType.number,
              decoration: InputDecoration(labelText: AppStrings.get('offerMinimum', locale))),
            TextField(controller: _stock, keyboardType: TextInputType.number,
              decoration: InputDecoration(labelText: AppStrings.get('offerStock', locale))),
            ElevatedButton(onPressed: _saving ? null : _submit, child: Text(AppStrings.get('create', locale))),
          ]);
        })));
  }
}

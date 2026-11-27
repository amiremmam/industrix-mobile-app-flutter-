import 'package:flutter/material.dart';
import '../../core/api/api_client.dart';
import '../../core/api/repositories.dart';
import '../../core/l10n/app_strings.dart';

class OrdersScreen extends StatefulWidget {
  const OrdersScreen({super.key});
  @override
  State<OrdersScreen> createState() => _OrdersScreenState();
}

class _OrdersScreenState extends State<OrdersScreen> {
  late final TradingRepository _repo = TradingRepository(ApiClient());
  late Future<List<dynamic>> _future;

  @override
  void initState() {
    super.initState();
    _future = _repo.orders();
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return FutureBuilder<List<dynamic>>(
      future: _future,
      builder: (context, snap) {
        if (snap.connectionState == ConnectionState.waiting) return Center(child: Text(AppStrings.get('loading', locale)));
        if (snap.hasError) return Center(child: Text(AppStrings.get('offline', locale)));
        final items = snap.data ?? [];
        if (items.isEmpty) return Center(child: Text(AppStrings.get('noResults', locale)));
        return ListView.builder(
          itemCount: items.length,
          itemBuilder: (context, i) {
            final o = items[i] as Map<String, dynamic>;
            return Card(
              margin: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
              child: ListTile(
                title: Text('#${o['id']} · ${o['grand_total']} ${o['currency']}'),
                subtitle: Text('${o['status'] ?? ''} · ${o['buyer_ar'] ?? ''} ← ${o['supplier_ar'] ?? ''}'),
              ),
            );
          },
        );
      },
    );
  }
}

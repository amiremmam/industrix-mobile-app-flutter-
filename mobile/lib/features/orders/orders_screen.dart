import 'package:flutter/material.dart';
import '../../core/api/api_client.dart';
import '../../core/api/repositories.dart';
import '../../core/l10n/app_strings.dart';
import '../../core/theme/app_theme.dart';
import '../../core/util/formatting.dart';

class OrdersScreen extends StatefulWidget {
  const OrdersScreen({super.key, this.api});
  final ApiClient? api;
  @override
  State<OrdersScreen> createState() => _OrdersScreenState();
}

class _OrdersScreenState extends State<OrdersScreen> {
  late final TradingRepository _repo = TradingRepository(widget.api ?? ApiClient());
  Future<Paged>? _future;

  @override
  void initState() {
    super.initState();
    _reload();
  }

  void _reload() {
    final future = _repo.orders();
    setState(() { _future = future; });
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return FutureBuilder<Paged>(
      future: _future,
      builder: (context, snap) {
        if (snap.connectionState == ConnectionState.waiting) {
          return Center(child: Text(AppStrings.get('loading', locale)));
        }
        if (snap.hasError) {
          return Center(
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Text(AppStrings.get('offline', locale)),
              const SizedBox(height: 12),
              ElevatedButton(onPressed: _reload, child: Text(AppStrings.get('retry', locale))),
            ]),
          );
        }
        final items = snap.data?.items ?? const [];
        if (items.isEmpty) return Center(child: Text(AppStrings.get('noOrders', locale)));
        return RefreshIndicator(
          onRefresh: () async => _reload(),
          child: ListView.builder(
            itemCount: items.length,
            itemBuilder: (context, i) {
              final o = items[i] as Map<String, dynamic>;
              final status = (o['status'] ?? '').toString();
              final color = statusColor(status, Theme.of(context).brightness);
              return Container(
                margin: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                decoration: AppTheme.cardDecoration(context),
                child: ListTile(
                  title: Text(
                    '#${o['id']} · ${money(o['grand_total'], (o['currency'] ?? 'EGP').toString())}',
                    style: const TextStyle(fontWeight: FontWeight.w800),
                  ),
                  subtitle: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    const SizedBox(height: 4),
                    Row(children: [
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                        decoration: BoxDecoration(
                          color: color.withValues(alpha: 0.15),
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Text(status, style: TextStyle(fontSize: 11, color: color, fontWeight: FontWeight.w700)),
                      ),
                      const SizedBox(width: 8),
                      Expanded(child: Text((o['created_at'] ?? '').toString().split(' ').first)),
                    ]),
                  ]),
                  trailing: const Icon(Icons.receipt_long),
                  onTap: () => _showOrder(o),
                ),
              );
            },
          ),
        );
      },
    );
  }

  void _showOrder(Map<String, dynamic> o) {
    final locale = Localizations.localeOf(context);
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => Padding(
        padding: const EdgeInsets.all(20),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${AppStrings.get('orderDetail', locale)} #${o['id']}',
              style: Theme.of(ctx).textTheme.headlineSmall),
          const SizedBox(height: 12),
          _row(AppStrings.get('net', locale), money(o['net_total'], (o['currency'] ?? 'EGP').toString())),
          _row(AppStrings.get('vat', locale), money(o['vat_total'], (o['currency'] ?? 'EGP').toString())),
          _row(AppStrings.get('shipping', locale), money(o['shipping_total'], (o['currency'] ?? 'EGP').toString())),
          _row(AppStrings.get('servicesC', locale), money(o['services_total'], (o['currency'] ?? 'EGP').toString())),
          const Divider(height: 24),
          _row(AppStrings.get('grand', locale), money(o['grand_total'], (o['currency'] ?? 'EGP').toString()), bold: true),
        ]),
      ),
    );
  }

  Widget _row(String k, String v, {bool bold = false}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 3),
        child: Row(
          children: [
            Expanded(child: Text(k)),
            Text(v, style: TextStyle(fontWeight: bold ? FontWeight.w900 : FontWeight.w600)),
          ],
        ),
      );
}

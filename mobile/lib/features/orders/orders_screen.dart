import 'package:flutter/material.dart';
import '../../core/api/api_client.dart';
import '../../core/api/repositories.dart';
import '../../core/l10n/app_strings.dart';
import '../../core/theme/app_theme.dart';
import '../../core/util/formatting.dart';
import 'shipment_sheets.dart';
import '../finance/finance_sheet.dart';
import '../messages/threads_sheet.dart';
import 'service_orders_sheet.dart';
import 'shipment_legs_sheet.dart';
import '../disputes/disputes_sheet.dart';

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
        // The service-orders entry point lives here rather than behind a new tab
        // because it is part of the same question: "what did I order?".
        final withServices = Column(children: [
          Align(
            alignment: AlignmentDirectional.centerEnd,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
              // Wrap, not Row: three actions with Arabic labels do not fit a narrow phone,
              // and a horizontal Row would overflow rather than move to a second line.
              child: Wrap(alignment: WrapAlignment.end, spacing: 4, children: [
                TextButton.icon(
                  onPressed: () => showModalBottomSheet<void>(
                    context: context,
                    isScrollControlled: true,
                    builder: (_) => ServiceOrdersSheet(api: widget.api),
                  ),
                  icon: const Icon(Icons.handyman_outlined, size: 18),
                  label: Text(AppStrings.get('serviceOrders', locale)),
                ),
                // Phase 4: what the caller is owed lives next to "what did I order",
                // because that is the question it answers the second half of.
                TextButton.icon(
                  onPressed: () => showModalBottomSheet<void>(
                    context: context,
                    isScrollControlled: true,
                    builder: (_) => FinanceSheet(api: widget.api),
                  ),
                  icon: const Icon(Icons.account_balance_wallet_outlined, size: 18),
                  label: Text(AppStrings.get('finance', locale)),
                ),
                // Phase 5: conversations about those same orders and quotes.
                TextButton.icon(
                  onPressed: () => showModalBottomSheet<void>(
                    context: context,
                    isScrollControlled: true,
                    builder: (_) => ThreadsSheet(api: widget.api),
                  ),
                  icon: const Icon(Icons.forum_outlined, size: 18),
                  label: Text(AppStrings.get('messages', locale)),
                ),
              ]),
            ),
          ),
          Expanded(
            child: items.isEmpty
                ? Center(child: Text(AppStrings.get('noOrders', locale)))
                : _list(context, items),
          ),
        ]);
        return withServices;
      },
    );
  }

  Widget _list(BuildContext context, List<dynamic> items) {
    return RefreshIndicator(
      onRefresh: () async => _reload(),
      child: ListView.builder(
            itemCount: items.length,
            itemBuilder: (context, i) {
              final o = items[i] as Map<String, dynamic>;
              final status = (o['status'] ?? '').toString();
              final color = statusColor(status, Theme.of(context).brightness);
              return AppTheme.card(context, child: ListTile(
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
                ));
            },
          ),
        );
  }

  void _showOrder(Map<String, dynamic> o) {
    final locale = Localizations.localeOf(context);
    // The list row only carries totals. Fetching the order adds its line items,
    // status history and — the part that was missing entirely — its shipments.
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => FutureBuilder<Map<String, dynamic>>(
        future: _repo.order(o['id'] as int),
        builder: (ctx, snap) =>
            _orderSheet(ctx, locale, snap.data ?? o, snap.connectionState == ConnectionState.waiting),
      ),
    );
  }

  Widget _orderSheet(BuildContext ctx, Locale locale, Map<String, dynamic> o, bool loading) {
    final shipments = (o['shipments'] as List?) ?? const [];
    return Padding(
        padding: const EdgeInsets.all(20),
        child: SingleChildScrollView(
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
          if (loading) const Padding(padding: EdgeInsets.only(top: 12), child: LinearProgressIndicator()),
          if (!loading) ...[
            TextButton.icon(
              icon: const Icon(Icons.gavel_outlined),
              label: Text(AppStrings.get('myDisputes', locale)),
              onPressed: () => showModalBottomSheet<void>(
                context: ctx, isScrollControlled: true,
                builder: (_) => DisputesSheet(api: widget.api ?? ApiClient(), orderId: (o['id'] as num).toInt()),
              ),
            ),
            const Divider(height: 24),
            Text(AppStrings.get('shipment', locale), style: Theme.of(ctx).textTheme.titleMedium),
            const SizedBox(height: 8),
            ...shipments.map((raw) {
              final sh = raw as Map<String, dynamic>;
              final status = (sh['status'] ?? '').toString();
              final canConfirm = status == 'out_for_delivery' || status == 'in_transit';
              return Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    Expanded(child: Text('#${sh['id']} · $status')),
                    if (canConfirm)
                      TextButton(
                        onPressed: () => _confirmDelivery(ctx, sh['id'] as int),
                        child: Text(AppStrings.get('confirmDelivery', locale)),
                      ),
                  ]),
                  // Drive the shipment along its event graph. The sheet offers only
                  // the legal next step; the server is still the authority.
                  Wrap(spacing: 8, children: [
                    if (nextShipmentStatus(status) != null)
                      TextButton(
                        onPressed: () => _advanceShipment(ctx, sh),
                        child: Text('${AppStrings.get('markAs', locale)} '
                            '${AppStrings.get(nextShipmentStatus(status)!, locale)}'),
                      ),
                    // Phase 2: a shipment that passed through a hub has more than one
                    // leg, and the single word "shipped" stops answering "where are my
                    // goods?". The journey is always available, and costs nothing to
                    // look at when there is only one leg.
                    TextButton.icon(
                      icon: const Icon(Icons.timeline, size: 18),
                      label: Text(AppStrings.get('journey', locale)),
                      onPressed: () => showModalBottomSheet<void>(
                        context: ctx,
                        isScrollControlled: true,
                        builder: (_) => ShipmentLegsSheet(
                          shipmentId: sh['id'] as int,
                          api: widget.api,
                        ),
                      ),
                    ),
                  ]),
                ]),
              );
            }),
            // No shipment yet: this is the only way to attach a carrier, and until
            // this button existed the app could not create one at all.
            if (shipments.isEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Align(
                  alignment: AlignmentDirectional.centerStart,
                  child: ElevatedButton.icon(
                    icon: const Icon(Icons.local_shipping_outlined, size: 18),
                    label: Text(AppStrings.get('bookCarrier', locale)),
                    onPressed: () => _bookCarrier(ctx, o['id'] as int),
                  ),
                ),
              ),
          ],
        ]),
        ),
    );
  }

  /// Opens the carrier picker, then refreshes so the new shipment appears.
  Future<void> _bookCarrier(BuildContext ctx, int orderId) async {
    final booked = await showBookCarrier(ctx, orderId);
    if (booked && mounted) _reload();
  }

  /// Advances one shipment to its next legal status.
  Future<void> _advanceShipment(BuildContext ctx, Map<String, dynamic> shipment) async {
    final moved = await showShipmentActions(ctx, shipment);
    if (moved && mounted) _reload();
  }

  /// Asks for the delivery code and presents it to the API. The server decides
  /// whether this account is the receiving company; the UI does not.
  Future<void> _confirmDelivery(BuildContext ctx, int shipmentId) async {
    final locale = Localizations.localeOf(ctx);
    final controller = TextEditingController();
    final code = await showDialog<String>(
      context: ctx,
      builder: (d) => AlertDialog(
        title: Text(AppStrings.get('confirmDelivery', locale)),
        content: TextField(
          controller: controller,
          keyboardType: TextInputType.number,
          maxLength: 6,
          decoration: InputDecoration(labelText: AppStrings.get('deliveryCode', locale)),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(d), child: Text(AppStrings.get('cancel', locale))),
          ElevatedButton(onPressed: () => Navigator.pop(d, controller.text.trim()), child: Text(AppStrings.get('confirm', locale))),
        ],
      ),
    );
    if (code == null || code.isEmpty) return;
    try {
      await _repo.confirmDelivery(shipmentId, code);
      if (mounted) _reload();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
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

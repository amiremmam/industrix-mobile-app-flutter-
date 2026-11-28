import 'package:flutter/material.dart';
import '../../core/api/api_client.dart';
import '../../core/api/repositories.dart';
import '../../core/l10n/app_strings.dart';

/// Booking a carrier for an order.
///
/// This screen exists because the API could book a shipment and drive its
/// events, but no screen in the app could: the repository had `bookShipment` and
/// `shipmentEvent` and nothing called them, so no carrier could ever be attached
/// to an order from the client.
///
/// The carrier list is filtered client-side to `logistics`/`freight`: the
/// companies endpoint has no type filter, and the server rejects a carrier that
/// is not one of those types anyway. The client filter is a convenience, never a
/// guarantee — the authority is the server's validation.
class BookCarrierSheet extends StatefulWidget {
  const BookCarrierSheet({
    super.key,
    required this.orderId,
    this.api,
  });

  final int orderId;
  final ApiClient? api;

  @override
  State<BookCarrierSheet> createState() => _BookCarrierSheetState();
}

class _BookCarrierSheetState extends State<BookCarrierSheet> {
  // Two repositories, deliberately: the carrier DIRECTORY belongs to the catalog
  // API (CatalogRepository.companies) while BOOKING belongs to trading
  // (TradingRepository.bookShipment). The first version called _repo.companies()
  // on TradingRepository, which has no such method — three CI errors.
  late final TradingRepository _repo = TradingRepository(widget.api ?? ApiClient());
  late final CatalogRepository _catalog = CatalogRepository(widget.api ?? ApiClient());
  Future<Paged>? _carriers;
  int? _selected;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _reload();
  }

  void _reload() {
    final future = _catalog.companies();
    setState(() {
      _carriers = future;
      _error = null;
    });
  }

  static bool _isCarrier(Map<String, dynamic> c) {
    final type = (c['type'] ?? '').toString();
    return type == 'logistics' || type == 'freight';
  }

  Future<void> _book() async {
    final carrierId = _selected;
    if (carrierId == null) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      // The server decides whether this account may book at all, whether the
      // carrier is real and whether it is the right type. The UI only sends.
      await _repo.bookShipment(widget.orderId, {'carrier_company_id': carrierId});
      if (!mounted) return;
      Navigator.pop(context, true);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = e.toString();
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: SingleChildScrollView(
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(AppStrings.get('chooseCarrier', locale),
                  style: Theme.of(context).textTheme.headlineSmall),
              const SizedBox(height: 12),
              FutureBuilder<Paged>(
                future: _carriers,
                builder: (context, snap) {
                  if (snap.connectionState == ConnectionState.waiting) {
                    return const Padding(
                      padding: EdgeInsets.symmetric(vertical: 24),
                      child: Center(child: CircularProgressIndicator()),
                    );
                  }
                  if (snap.hasError) {
                    return Column(children: [
                      Text(AppStrings.get('offline', locale)),
                      const SizedBox(height: 8),
                      TextButton(onPressed: _reload, child: Text(AppStrings.get('retry', locale))),
                    ]);
                  }
                  final carriers = (snap.data?.items ?? const [])
                      .cast<Map<String, dynamic>>()
                      .where(_isCarrier)
                      .toList();
                  if (carriers.isEmpty) {
                    return Padding(
                      padding: const EdgeInsets.symmetric(vertical: 16),
                      child: Text(AppStrings.get('noCarriers', locale)),
                    );
                  }
                  return Column(children: [
                    for (final c in carriers)
                      // A ListTile with an explicit selected state rather than
                      // RadioListTile: `groupValue`/`onChanged` on Radio are
                      // deprecated on current Flutter stable, and new code should
                      // not adopt an API that is on its way out.
                      ListTile(
                        selected: _selected == c['id'],
                        leading: Icon(_selected == c['id']
                            ? Icons.radio_button_checked
                            : Icons.radio_button_unchecked),
                        title: Text((c['name_ar'] ?? c['name_en'] ?? '#${c['id']}').toString()),
                        subtitle: Text((c['type'] ?? '').toString()),
                        onTap: _busy ? null : () => setState(() => _selected = c['id'] as int),
                      ),
                  ]);
                },
              ),
              if (_error != null) ...[
                const SizedBox(height: 8),
                Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
              ],
              const SizedBox(height: 12),
              Row(mainAxisAlignment: MainAxisAlignment.end, children: [
                TextButton(
                  onPressed: _busy ? null : () => Navigator.pop(context, false),
                  child: Text(AppStrings.get('cancel', locale)),
                ),
                const SizedBox(width: 8),
                ElevatedButton(
                  onPressed: (_selected == null || _busy) ? null : _book,
                  child: _busy
                      ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                      : Text(AppStrings.get('confirm', locale)),
                ),
              ]),
            ],
          ),
        ),
      ),
    );
  }
}

/// The legal next step from a shipment status, mirroring the server's transition
/// graph. Offering an illegal step would only produce a 409, so the UI offers
/// exactly the step the server will accept. `delivered` is never returned: it is
/// reached only by presenting the recipient's code.
///
/// Top-level, not a static on the widget: it was first written as a static on the
/// private State class, which is not reachable as `ShipmentActionsSheet.x` — CI
/// caught it with three `undefined_method` errors in both the app and its test.
String? nextShipmentStatus(String current) {
  switch (current) {
    case 'booked':
      return 'picked_up';
    case 'picked_up':
      return 'in_transit';
    case 'in_transit':
      return 'out_for_delivery';
    default:
      return null;
  }
}

/// Moving a shipment along its event graph, in the order the server allows.
///
/// `delivered` is deliberately not offered: it is reachable only by presenting
/// the recipient's code, which stays in the order sheet's confirm-delivery flow.
class ShipmentActionsSheet extends StatefulWidget {
  const ShipmentActionsSheet({
    super.key,
    required this.shipment,
    this.api,
  });

  final Map<String, dynamic> shipment;
  final ApiClient? api;

  @override
  State<ShipmentActionsSheet> createState() => _ShipmentActionsSheetState();
}

class _ShipmentActionsSheetState extends State<ShipmentActionsSheet> {
  late final TradingRepository _repo = TradingRepository(widget.api ?? ApiClient());
  bool _busy = false;
  String? _error;

  Future<void> _advance(String target) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await _repo.shipmentEvent(widget.shipment['id'] as int, target);
      if (!mounted) return;
      Navigator.pop(context, true);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = e.toString();
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    final status = (widget.shipment['status'] ?? '').toString();
    final next = nextShipmentStatus(status);
    return Padding(
      padding: const EdgeInsets.all(20),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('${AppStrings.get('shipment', locale)} #${widget.shipment['id']}',
              style: Theme.of(context).textTheme.headlineSmall),
          const SizedBox(height: 8),
          Text(status),
          const SizedBox(height: 16),
          if (next == null)
            Text(AppStrings.get('noShipmentStep', locale))
          else
            ElevatedButton(
              onPressed: _busy ? null : () => _advance(next),
              child: _busy
                  ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                  : Text('${AppStrings.get('markAs', locale)} ${AppStrings.get(next, locale)}'),
            ),
          if (_error != null) ...[
            const SizedBox(height: 8),
            Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
          ],
          const SizedBox(height: 12),
          Align(
            alignment: AlignmentDirectional.centerEnd,
            child: TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: Text(AppStrings.get('cancel', locale)),
            ),
          ),
        ],
      ),
    );
  }
}

/// Small wrapper so the order sheet can open the booking flow and refresh itself.
Future<bool> showBookCarrier(BuildContext context, int orderId, {ApiClient? api}) async {
  final booked = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    builder: (_) => BookCarrierSheet(orderId: orderId, api: api),
  );
  return booked ?? false;
}

Future<bool> showShipmentActions(BuildContext context, Map<String, dynamic> shipment, {ApiClient? api}) async {
  final moved = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    builder: (_) => ShipmentActionsSheet(shipment: shipment, api: api),
  );
  return moved ?? false;
}

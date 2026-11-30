import 'package:flutter/material.dart';
import '../../core/api/api_client.dart';
import '../../core/api/repositories.dart';
import '../../core/l10n/app_strings.dart';
import '../../core/theme/app_theme.dart';
import '../../core/util/formatting.dart';

/// Phase 2 — one journey, however many stops.
///
/// A hub movement is two legs of the same shipment, so tracking must not show the buyer
/// two unrelated journeys. This sheet renders the legs in order and marks which one the
/// goods are on now.
///
/// The reason this is a screen and not a detail in the order row: when goods go through
/// a hub, "shipped" stops answering "where are my goods?", and the honest answer is the
/// leg list. A buyer who cannot see the stop in the middle will assume the order is
/// lost, which is exactly the support call this phase exists to prevent.
class ShipmentLegsSheet extends StatefulWidget {
  const ShipmentLegsSheet({super.key, required this.shipmentId, this.api});
  final int shipmentId;
  final ApiClient? api;
  @override
  State<ShipmentLegsSheet> createState() => _ShipmentLegsSheetState();
}

class _ShipmentLegsSheetState extends State<ShipmentLegsSheet> {
  late final HubsRepository _repo = HubsRepository(widget.api ?? ApiClient());
  late Future<Map<String, dynamic>> _future = _repo.legs(widget.shipmentId);

  void _reload() => setState(() => _future = _repo.legs(widget.shipmentId));

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: FutureBuilder<Map<String, dynamic>>(
        future: _future,
        builder: (context, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return SizedBox(
              height: 200,
              child: Center(child: Text(AppStrings.get('loading', locale))),
            );
          }
          if (snap.hasError) {
            return Padding(
              padding: const EdgeInsets.all(24),
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                Text(AppStrings.get('offline', locale), textAlign: TextAlign.center),
                const SizedBox(height: 12),
                ElevatedButton(onPressed: _reload, child: Text(AppStrings.get('retry', locale))),
              ]),
            );
          }
          final legs = (snap.data?['legs'] as List?) ?? const [];
          return ListView(
            shrinkWrap: true,
            padding: const EdgeInsets.all(16),
            children: [
              Text(AppStrings.get('journey', locale),
                  style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
              const SizedBox(height: 4),
              Text(AppStrings.get('journeyHint', locale),
                  style: TextStyle(fontSize: 12, color: Theme.of(context).hintColor)),
              const SizedBox(height: 12),
              if (legs.isEmpty) Text(AppStrings.get('noLegs', locale)),
              for (final raw in legs) _leg(context, locale, raw as Map<String, dynamic>),
            ],
          );
        },
      ),
    );
  }

  Widget _leg(BuildContext context, Locale locale, Map<String, dynamic> leg) {
    final status = (leg['status'] ?? '').toString();
    final current = leg['current'] == true;
    final color = statusColor(status, Theme.of(context).brightness);
    final viaHub = leg['hub_id'] != null;
    return AppTheme.card(
      context,
      child: Row(children: [
        // The number is the order of travel; `leg_number` is null for a direct
        // shipment, which is a single leg and needs no numbering.
        CircleAvatar(
          radius: 14,
          backgroundColor: color.withValues(alpha: current ? 0.85 : 0.18),
          child: Text(
            (leg['leg_number'] ?? 1).toString(),
            style: TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w800,
              color: current ? Colors.white : color,
            ),
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(
              current ? AppStrings.get('legCurrent', locale) : AppStrings.get('legScheduled', locale),
              style: TextStyle(fontWeight: current ? FontWeight.w800 : FontWeight.w600),
            ),
            const SizedBox(height: 2),
            Text(
              // Shipment statuses, not service-order statuses: `svc_*` keys belong to
              // installation/consultation orders and have no `in_transit`, so using
              // that prefix here rendered the raw English key to an Arabic user. The
              // app already has the shipment vocabulary; this uses it.
              '${AppStrings.get(status, locale)}'
              '${viaHub ? ' · ${AppStrings.get('viaHub', locale)}' : ''}',
              style: TextStyle(fontSize: 12, color: Theme.of(context).hintColor),
            ),
          ]),
        ),
      ]),
    );
  }
}

import 'package:flutter/material.dart';
import '../../core/api/api_client.dart';
import '../../core/api/repositories.dart';
import '../../core/l10n/app_strings.dart';
import '../../core/theme/app_theme.dart';
import '../../core/util/formatting.dart';

/// Phase 1 — the installation/consultation jobs the caller is a party to.
///
/// This exists because checkout charges for installation and, before this phase,
/// nothing could be read back. The sheet shows the orders AND the open requests
/// that still have no provider: a buyer who paid for installation is entitled to see
/// that it is waiting for one, rather than infer it from silence.
///
/// Whether a button is offered is a UX decision. Whether the transition is allowed is
/// the server's — it refuses the wrong side, illegal hops and the `tech_receipt ->
/// warranty` step while no warranty period is configured (OD-09). This sheet must not
/// duplicate that logic, only avoid offering absurd choices.
class ServiceOrdersSheet extends StatefulWidget {
  const ServiceOrdersSheet({super.key, this.api, this.kind});
  final ApiClient? api;
  final String? kind;
  @override
  State<ServiceOrdersSheet> createState() => _ServiceOrdersSheetState();
}

class _ServiceOrdersSheetState extends State<ServiceOrdersSheet> {
  late final ServicesRepository _repo = ServicesRepository(widget.api ?? ApiClient());
  late Future<Paged> _future = _repo.orders(kind: widget.kind);
  bool _busy = false;

  void _reload() => setState(() => _future = _repo.orders(kind: widget.kind));

  /// Provider-side steps and buyer-side steps move the job from opposite ends.
  static const _providerNext = {
    'pending': 'accepted',
    'accepted': 'scheduled',
    'scheduled': 'in_progress',
    'in_progress': 'tech_receipt',
    'delivered': 'approved',
  };
  static const _buyerNext = {
    'tech_receipt': 'warranty',
    'accepted': 'in_progress',
    'in_progress': 'delivered',
    'approved': 'closed',
  };

  Future<void> _advance(Map<String, dynamic> order, String status) async {
    final locale = Localizations.localeOf(context);
    setState(() => _busy = true);
    try {
      await _repo.setStatus(order['id'] as int, status, kind: (order['kind'] ?? 'installation').toString());
      if (mounted) _reload();
    } catch (e) {
      if (!mounted) return;
      // The server's refusal is shown verbatim: "warranty not configured" is
      // actionable information, and paraphrasing it would lose the reason.
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('${AppStrings.get('actionFailed', locale)}: ${_messageOf(e)}')),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String _messageOf(Object e) {
    final s = e.toString();
    final i = s.indexOf('{');
    return i >= 0 ? s.substring(i) : s;
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: DraggableScrollableSheet(
        // Fills the height it is given: a modal sheet gives it a fraction of the
        // screen, and a full-screen page gives it all of it.
        expand: true,
        builder: (context, controller) => FutureBuilder<Paged>(
          future: _future,
          builder: (context, snap) {
            final waiting = snap.connectionState == ConnectionState.waiting;
            if (waiting) {
              return Center(child: Text(AppStrings.get('loading', locale)));
            }
            if (snap.hasError) {
              return Center(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    Text(AppStrings.get('offline', locale), textAlign: TextAlign.center),
                    const SizedBox(height: 12),
                    ElevatedButton(onPressed: _reload, child: Text(AppStrings.get('retry', locale))),
                  ]),
                ),
              );
            }
            final items = snap.data?.items ?? const [];
            return ListView(
              controller: controller,
              padding: const EdgeInsets.all(16),
              children: [
                Text(AppStrings.get('serviceOrders', locale),
                    style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                const SizedBox(height: 4),
                Text(AppStrings.get('serviceOrdersHint', locale),
                    style: TextStyle(fontSize: 12, color: Theme.of(context).hintColor)),
                const SizedBox(height: 12),
                if (items.isEmpty)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 32),
                    child: Text(AppStrings.get('noServiceOrders', locale), textAlign: TextAlign.center),
                  ),
                for (final raw in items) _card(context, locale, raw as Map<String, dynamic>),
              ],
            );
          },
        ),
      ),
    );
  }

  Widget _card(BuildContext context, Locale locale, Map<String, dynamic> o) {
    final status = (o['status'] ?? '').toString();
    final kind = (o['kind'] ?? 'installation').toString();
    final color = statusColor(status, Theme.of(context).brightness);
    // The map lookups are nullable; a set literal typed <String> would reject them
    // before whereType could filter. Typing the literal as <String?> keeps the nulls
    // out of the final list instead of failing to compile.
    final next = <String?>{_providerNext[status], _buyerNext[status]}
        .whereType<String>()
        .toList();
    return AppTheme.card(
      context,
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(
            child: Text(
              '#${o['id']} · ${kind == 'consultation' ? AppStrings.get('consultation', locale) : AppStrings.get('installation', locale)}',
              style: const TextStyle(fontWeight: FontWeight.w800),
            ),
          ),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
            decoration: BoxDecoration(
              color: color.withValues(alpha: 0.15),
              borderRadius: BorderRadius.circular(999),
            ),
            child: Text(AppStrings.get('svc_$status', locale),
                style: TextStyle(fontSize: 11, color: color, fontWeight: FontWeight.w700)),
          ),
        ]),
        const SizedBox(height: 6),
        Text('${AppStrings.get('provider', locale)}: ${o['provider_ar'] ?? '—'}',
            style: const TextStyle(fontSize: 12)),
        if (o['warranty_until'] != null)
          Text('${AppStrings.get('warrantyUntil', locale)}: ${o['warranty_until']}',
              style: const TextStyle(fontSize: 12)),
        const SizedBox(height: 4),
        Text(money(o['amount'], (o['currency'] ?? 'EGP').toString()),
            style: TextStyle(fontSize: 13, color: Theme.of(context).hintColor)),
        if (next.isNotEmpty) ...[
          const SizedBox(height: 8),
          Wrap(spacing: 8, children: [
            for (final s in next)
              OutlinedButton(
                onPressed: _busy ? null : () => _advance(o, s),
                child: Text(AppStrings.get('svc_$s', locale)),
              ),
          ]),
        ],
      ]),
    );
  }
}

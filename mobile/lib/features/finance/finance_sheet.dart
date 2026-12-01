import 'package:flutter/material.dart';
import '../../core/api/api_client.dart';
import '../../core/api/repositories.dart';
import '../../core/l10n/app_strings.dart';
import '../../core/theme/app_theme.dart';
import '../../core/util/formatting.dart';

/// Phase 4 — what the caller is owed, and on what basis.
///
/// READ-ONLY, and that is a deliberate boundary rather than an unfinished screen.
/// Setting a commission rate and releasing a settlement are operator actions
/// (`finance.manage`); a rate changed by accident on a handset is a rate that settles
/// wrong for months. The phone shows the record; the decisions stay where the audit
/// trail can see them.
///
/// The one thing this screen must never do is render an unset commission as `0.00`.
/// Zero is a number; "nobody has set a rate" is a different fact, and a screen that
/// shows the first when it means the second has told the user something false.
class FinanceSheet extends StatefulWidget {
  const FinanceSheet({super.key, this.api});
  final ApiClient? api;
  @override
  State<FinanceSheet> createState() => _FinanceSheetState();
}

class _FinanceSheetState extends State<FinanceSheet> {
  late final TradingRepository _repo = TradingRepository(widget.api ?? ApiClient());
  late Future<Map<String, dynamic>> _future = _repo.myFinance();

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return FutureBuilder<Map<String, dynamic>>(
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
                  onPressed: () => setState(() => _future = _repo.myFinance()),
                  child: Text(AppStrings.get('retry', locale)),
                ),
              ]),
            ),
          );
        }
        final data = snap.data ?? const <String, dynamic>{};
        final obligations = ((data['obligations'] as List?) ?? const []).cast<Map<String, dynamic>>();
        final totals = (data['totals'] as Map?) ?? const {};
        return ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text(AppStrings.get('obligations', locale),
                style: Theme.of(context).textTheme.headlineSmall),
            const SizedBox(height: 12),
            // Two figures, side by side, never netted into one. A supplier shown a single
            // "balance" cannot tell whether it is money coming or money going.
            Row(children: [
              Expanded(child: _figure(context, AppStrings.get('receivable', locale), totals['receivable'])),
              const SizedBox(width: 12),
              Expanded(child: _figure(context, AppStrings.get('payable', locale), totals['payable'])),
            ]),
            const SizedBox(height: 16),
            if (obligations.isEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 24),
                child: Text(AppStrings.get('noObligations', locale),
                    textAlign: TextAlign.center, style: Theme.of(context).textTheme.bodySmall),
              ),
            ...obligations.map((o) => _card(context, locale, o)),
          ],
        );
      },
    );
  }

  Widget _figure(BuildContext context, String label, Object? value) => AppTheme.card(
        context,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(label, style: const TextStyle(fontSize: 11)),
            const SizedBox(height: 4),
            Text(money(value, 'EGP'), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
          ]),
        ),
      );

  Widget _card(BuildContext context, Locale locale, Map<String, dynamic> o) {
    final kind = (o['party_kind'] ?? '').toString();
    final code = o['commission_code'];
    final commission = o['commission_amount'];
    return AppTheme.card(
      context,
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Expanded(
              child: Text(_partyLabel(kind, locale), style: const TextStyle(fontWeight: FontWeight.w800)),
            ),
            Text(money(o['amount'], (o['currency'] ?? 'EGP').toString()),
                style: const TextStyle(fontWeight: FontWeight.w800)),
          ]),
          const SizedBox(height: 6),
          // The basis, spelled out: "why is it this number?" is the question an
          // obligation must be able to answer on its own face.
          Text('${AppStrings.get('basis', locale)}: ${(o['basis_kind'] ?? '').toString()} · '
              '${money(o['basis_amount'], '')}',
              style: Theme.of(context).textTheme.bodySmall),
          const SizedBox(height: 2),
          // The distinction this whole phase turns on: a missing commission is a FACT,
          // not a zero.
          if (commission == null && code != null)
            Chip(
              visualDensity: VisualDensity.compact,
              avatar: const Icon(Icons.help_outline, size: 14),
              label: Text(AppStrings.get('commissionNotSet', locale)),
            )
          else if (commission != null)
            Text('${AppStrings.get('commission', locale)}: ${money(commission, '')}',
                style: Theme.of(context).textTheme.bodySmall),
          if ((o['status'] ?? '') == 'withheld')
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Chip(
                visualDensity: VisualDensity.compact,
                avatar: const Icon(Icons.pause_circle_outline, size: 14),
                label: Text(AppStrings.get('settlementWithheld', locale)),
              ),
            ),
        ]),
      ),
    );
  }

  static String _partyLabel(String kind, Locale locale) {
    switch (kind) {
      case 'supplier':
        return AppStrings.get('partySupplier', locale);
      case 'carrier':
        return AppStrings.get('partyCarrier', locale);
      case 'installer':
        return AppStrings.get('partyInstaller', locale);
      case 'consultant':
        return AppStrings.get('partyConsultant', locale);
      case 'platform':
        return AppStrings.get('partyPlatform', locale);
      default:
        return kind;
    }
  }
}

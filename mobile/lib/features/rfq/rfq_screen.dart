import 'package:flutter/material.dart';
import '../../core/api/api_client.dart';
import '../../core/api/repositories.dart';
import '../../core/l10n/app_strings.dart';
import '../../core/theme/app_theme.dart';
import '../../core/util/formatting.dart';

class RfqScreen extends StatefulWidget {
  const RfqScreen({super.key, this.api, this.accountType});
  final ApiClient? api;

  /// The signed-in account type (`buyer`, `factory`, `supplier`, ...). Used only
  /// to decide whether to *offer* the award action; the server decides whether it
  /// is allowed, and refuses otherwise.
  final String? accountType;
  @override
  State<RfqScreen> createState() => _RfqScreenState();
}

class _RfqScreenState extends State<RfqScreen> {
  late final ApiClient _api = widget.api ?? ApiClient();
  late final TradingRepository _repo = TradingRepository(_api);
  Future<Paged>? _future;
  bool _creating = false;

  @override
  void initState() {
    super.initState();
    _reload();
  }

  void _reload() {
    final future = _repo.rfqs();
    setState(() { _future = future; });
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return Scaffold(
      backgroundColor: Colors.transparent,
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _creating ? null : _openCreate,
        icon: const Icon(Icons.add),
        label: Text(AppStrings.get('createRfq', locale)),
      ),
      body: FutureBuilder<Paged>(
        future: _future,
        builder: (context, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return Center(child: Text(AppStrings.get('loading', locale)));
          }
          if (snap.hasError) return _error(AppStrings.get('offline', locale));
          final items = snap.data?.items ?? const [];
          if (items.isEmpty) return Center(child: Text(AppStrings.get('noRfqs', locale)));
          return ListView.builder(
            padding: const EdgeInsets.only(bottom: 88),
            itemCount: items.length,
            itemBuilder: (context, i) {
              final r = items[i] as Map<String, dynamic>;
              final status = (r['status'] ?? '').toString();
              return AppTheme.card(context, child: ListTile(
                  leading: CircleAvatar(
                    backgroundColor: statusColor(status, Theme.of(context).brightness).withValues(alpha: 0.15),
                    child: Icon(Icons.request_quote, color: statusColor(status, Theme.of(context).brightness)),
                  ),
                  title: Text((r['title'] ?? '').toString(), style: const TextStyle(fontWeight: FontWeight.w800)),
                  subtitle: Text('#${r['id']} · $status · ${r['quotes_count'] ?? 0} ${AppStrings.get('quotesCount', locale)}'),
                  trailing: r['needed_by'] != null ? Text(r['needed_by'].toString().split(' ').first) : null,
                  onTap: () => _openDetail(r['id'] as int),
                ));
            },
          );
        },
      ),
    );
  }

  Widget _error(String msg) => Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Text(msg, textAlign: TextAlign.center),
            const SizedBox(height: 12),
            ElevatedButton(onPressed: _reload, child: const Text('↻')),
          ]),
        ),
      );

  Future<void> _openCreate() async {
    final locale = Localizations.localeOf(context);
    setState(() => _creating = true);
    try {
      final companies = (await CatalogRepository(_api).companies()).items;
      if (!mounted) return;
      if (companies.isEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(AppStrings.get('needCompany', locale))),
        );
        return;
      }
      await showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        builder: (_) => Padding(
          padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
          child: _CreateRfqForm(
            api: _api,
            companies: companies.cast<Map<String, dynamic>>(),
            onCreated: _reload,
          ),
        ),
      );
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    } finally {
      if (mounted) setState(() => _creating = false);
    }
  }

  Future<void> _openDetail(int id) async {
    try {
      final rfq = await _repo.rfq(id);
      // Phase 3: the trail and the versions are read alongside the RFQ. Both are
      // additive, so a failure here degrades the sheet rather than blocking it — an
      // operator on an older deployment should still be able to award.
      List<Map<String, dynamic>> trail = const [];
      try {
        trail = await _repo.negotiation(id);
      } catch (_) {
        trail = const [];
      }
      if (!mounted) return;
      await showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        builder: (_) => DraggableScrollableSheet(
          expand: false,
          initialChildSize: 0.75,
          builder: (ctx, scroll) {
            final locale = Localizations.localeOf(ctx);
            final items = (rfq['items'] as List?) ?? const [];
            final quotes = (rfq['quotes'] as List?) ?? const [];
            return ListView(
              controller: scroll,
              padding: const EdgeInsets.all(20),
              children: [
                Text((rfq['title'] ?? '').toString(), style: Theme.of(ctx).textTheme.headlineSmall),
                const SizedBox(height: 6),
                Text('#${rfq['id']} · ${rfq['status']} · ${rfq['type'] ?? ''}',
                    style: Theme.of(ctx).textTheme.bodySmall),
                const Divider(height: 28),
                Text(AppStrings.get('items', locale), style: Theme.of(ctx).textTheme.titleMedium),
                ...items.map((it) {
                  final m = it as Map<String, dynamic>;
                  return ListTile(
                    contentPadding: EdgeInsets.zero,
                    title: Text((m['description'] ?? m['name'] ?? '').toString()),
                    trailing: Text('×${qty(m['qty'])}'),
                  );
                }),
                if (trail.isNotEmpty) ...[
                  const Divider(height: 28),
                  Text(AppStrings.get('negotiation', locale),
                      style: Theme.of(ctx).textTheme.titleMedium),
                  const SizedBox(height: 4),
                  // The trail is rendered in the order the server returns it, which is
                  // the order it happened. A trail sorted by anything else stops being a
                  // record.
                  ...trail.map((e) => _TrailRow(event: e, locale: locale)),
                ],
                const Divider(height: 28),
                Text('${AppStrings.get('compare', locale)} (${quotes.length})',
                    style: Theme.of(ctx).textTheme.titleMedium),
                if (quotes.isEmpty)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    child: Text(AppStrings.get('noQuotes', locale), style: Theme.of(ctx).textTheme.bodySmall),
                  ),
                ...quotes.map((q) {
                  final m = q as Map<String, dynamic>;
                  return Card(
                    child: Padding(
                      padding: const EdgeInsets.all(12),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Row(children: [
                          Expanded(child: Text((m['supplier_ar'] ?? m['supplier'] ?? '').toString(),
                              style: const TextStyle(fontWeight: FontWeight.w800))),
                          Text(money(m['grand_total'], (m['currency'] ?? 'EGP').toString()),
                              style: const TextStyle(fontWeight: FontWeight.w800)),
                        ]),
                        const SizedBox(height: 8),
                        Wrap(spacing: 12, children: [
                          _kv(AppStrings.get('net', locale), money(m['net_total'], '')),
                          _kv(AppStrings.get('vat', locale), money(m['vat_total'], '')),
                          _kv(AppStrings.get('shipping', locale), money(m['shipping_total'], '')),
                          _kv(AppStrings.get('servicesC', locale), money(m['services_total'], '')),
                        ]),
                        const SizedBox(height: 4),
                        Text('${AppStrings.get('delivery', locale)}: ${m['delivery_days'] ?? '-'} '
                            '${AppStrings.get('days', locale)}',
                            style: Theme.of(ctx).textTheme.bodySmall),
                        // A revised price must LOOK revised: the buyer has to be able to
                        // tell "the supplier came down" from "I misread the number".
                        if (m['revised'] == true) ...[
                          const SizedBox(height: 6),
                          Wrap(spacing: 8, children: [
                            Chip(
                              visualDensity: VisualDensity.compact,
                              label: Text('${AppStrings.get('revised', locale)} · '
                                  '${AppStrings.get('versionN', locale)} ${m['version'] ?? 1}'),
                            ),
                            TextButton.icon(
                              icon: const Icon(Icons.history, size: 18),
                              label: Text(AppStrings.get('versions', locale)),
                              onPressed: () => _openVersions(ctx, m['id'] as int),
                            ),
                          ]),
                        ],
                        // Awarding used to be impossible from the app: the RFQ
                        // sheet stopped at "compare". The buyer can now accept a
                        // quote and the server creates the order.
                        if (m['status'] == 'submitted' && _canAward)
                          Align(
                            alignment: AlignmentDirectional.centerEnd,
                            child: TextButton.icon(
                              icon: const Icon(Icons.check_circle_outline, size: 18),
                              label: Text(AppStrings.get('acceptQuote', locale)),
                              onPressed: () => _acceptQuote(ctx, m['id'] as int, m['grand_total']),
                            ),
                          ),
                      ]),
                    ),
                  );
                }),
              ],
            );
          },
        ),
      );
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  /// Every version of one offer, with the current head marked.
  ///
  /// Earlier versions are shown exactly as they were captured — including their own
  /// totals — because that is the question being asked: not "what is the price now"
  /// (the compare card answers that) but "what was it before, and when".
  Future<void> _openVersions(BuildContext ctx, int quoteId) async {
    final locale = Localizations.localeOf(ctx);
    List<Map<String, dynamic>> versions;
    try {
      versions = await _repo.quoteVersions(quoteId);
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(ctx).showSnackBar(SnackBar(content: Text(e.toString())));
      return;
    }
    if (!mounted) return;
    await showModalBottomSheet<void>(
      context: ctx,
      isScrollControlled: true,
      builder: (_) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.6,
        builder: (inner, scroll) => ListView(
          controller: scroll,
          padding: const EdgeInsets.all(20),
          children: [
            Text(AppStrings.get('versions', locale), style: Theme.of(inner).textTheme.headlineSmall),
            const SizedBox(height: 12),
            ...versions.map((v) {
              final totals = (v['snapshot'] as Map?)?['totals'] as Map?;
              final net = totals?['net'];
              final isCurrent = v['current'] == true;
              return Card(
                child: ListTile(
                  leading: CircleAvatar(child: Text('${v['version']}')),
                  title: Text(isCurrent
                      ? AppStrings.get('currentVersion', locale)
                      : AppStrings.get('versionN', locale) + ' ${v['version']}'),
                  subtitle: Text((v['created_at'] ?? '').toString()),
                  trailing: net == null
                      ? null
                      : Text(money(net, 'EGP'), style: const TextStyle(fontWeight: FontWeight.w800)),
                ),
              );
            }),
          ],
        ),
      ),
    );
  }

  /// True when this device's session belongs to the RFQ's buying company.
  /// The server re-checks it; this only decides whether to show the button.
  bool get _canAward {
    final role = widget.accountType;
    // A carrier or a pure service account is not a buyer; hide the action rather
    // than let the user press a button that the server will always refuse.
    // Unknown (null) keeps it visible: the server is the authority either way.
    if (role == null) return true;
    return const {'buyer', 'factory', 'supplier', 'distributor', 'importer', 'trader'}
        .contains(role);
  }

  Future<void> _acceptQuote(BuildContext ctx, int quoteId, Object? amount) async {
    final locale = Localizations.localeOf(ctx);
    final confirmed = await showDialog<bool>(
      context: ctx,
      builder: (d) => AlertDialog(
        title: Text(AppStrings.get('acceptQuote', locale)),
        content: Text('${AppStrings.get('acceptQuoteConfirm', locale)}\n'
            '${money(amount, 'EGP')}'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(d, false), child: Text(AppStrings.get('cancel', locale))),
          ElevatedButton(onPressed: () => Navigator.pop(d, true), child: Text(AppStrings.get('confirm', locale))),
        ],
      ),
    );
    if (confirmed != true) return;
    try {
      await _repo.acceptQuote(quoteId);
      if (!mounted) return;
      Navigator.of(ctx).pop();
      _reload();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(AppStrings.get('orderCreated', locale))),
      );
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Widget _kv(String k, String v) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(k, style: const TextStyle(fontSize: 11)),
          Text(v, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
        ],
      );
}

class _CreateRfqForm extends StatefulWidget {
  const _CreateRfqForm({required this.api, required this.companies, required this.onCreated});
  final ApiClient api;
  final List<Map<String, dynamic>> companies;
  final VoidCallback onCreated;
  @override
  State<_CreateRfqForm> createState() => _CreateRfqFormState();
}

class _CreateRfqFormState extends State<_CreateRfqForm> {
  final _title = TextEditingController();
  final _desc = TextEditingController();
  final List<Map<String, dynamic>> _lines = [
    {'description': '', 'qty': 1.0}
  ];
  late int _companyId = (widget.companies.first['id'] as num).toInt();
  bool _busy = false;

  @override
  void dispose() {
    _title.dispose();
    _desc.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final locale = Localizations.localeOf(context);
    final lines = _lines
        .where((l) => (l['description'] ?? '').toString().trim().isNotEmpty)
        .map((l) => {'description': l['description'].toString().trim(), 'qty': l['qty']})
        .toList();
    if (_title.text.trim().isEmpty || lines.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(AppStrings.get('required', locale))),
      );
      return;
    }
    setState(() => _busy = true);
    try {
      await TradingRepository(widget.api).createRfq({
        'buyer_company_id': _companyId,
        'title': _title.text.trim(),
        if (_desc.text.trim().isNotEmpty) 'description': _desc.text.trim(),
        'items': lines,
      });
      if (!mounted) return;
      Navigator.pop(context);
      widget.onCreated();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(AppStrings.get('created', locale))),
      );
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return SingleChildScrollView(
      padding: const EdgeInsets.all(20),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(AppStrings.get('createRfq', locale), style: Theme.of(context).textTheme.headlineSmall),
        const SizedBox(height: 16),
        DropdownButtonFormField<int>(
          value: _companyId,
          decoration: InputDecoration(labelText: AppStrings.get('buyerCompany', locale)),
          items: widget.companies
              .map((c) => DropdownMenuItem<int>(
                    value: (c['id'] as num).toInt(),
                    child: Text((c['name_ar'] ?? '').toString()),
                  ))
              .toList(),
          onChanged: (v) => setState(() => _companyId = v ?? _companyId),
        ),
        const SizedBox(height: 12),
        TextField(controller: _title, decoration: InputDecoration(labelText: AppStrings.get('title', locale))),
        const SizedBox(height: 12),
        TextField(
          controller: _desc,
          maxLines: 2,
          decoration: InputDecoration(labelText: AppStrings.get('description', locale)),
        ),
        const SizedBox(height: 16),
        Text(AppStrings.get('items', locale), style: Theme.of(context).textTheme.titleMedium),
        ...List.generate(_lines.length, (i) => Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Row(children: [
                Expanded(
                  flex: 3,
                  child: TextFormField(
                    initialValue: _lines[i]['description'] as String,
                    decoration: InputDecoration(labelText: AppStrings.get('description', locale)),
                    onChanged: (v) => _lines[i]['description'] = v,
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: TextFormField(
                    initialValue: '1',
                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                    decoration: InputDecoration(labelText: AppStrings.get('qty', locale)),
                    onChanged: (v) => _lines[i]['qty'] = num.tryParse(v) ?? 1,
                  ),
                ),
                IconButton(
                  onPressed: _lines.length == 1 ? null : () => setState(() => _lines.removeAt(i)),
                  icon: const Icon(Icons.remove_circle_outline),
                ),
              ]),
            )),
        TextButton.icon(
          onPressed: () => setState(() => _lines.add({'description': '', 'qty': 1.0})),
          icon: const Icon(Icons.add),
          label: Text(AppStrings.get('addItem', locale)),
        ),
        const SizedBox(height: 12),
        SizedBox(
          width: double.infinity,
          child: ElevatedButton(
            onPressed: _busy ? null : _submit,
            child: _busy
                ? const SizedBox(height: 18, width: 18, child: CircularProgressIndicator(strokeWidth: 2))
                : Text(AppStrings.get('create', locale)),
          ),
        ),
      ]),
    );
  }
}

/// One row of the negotiation trail.
///
/// The kind is translated through [AppStrings] rather than printed raw: the server
/// speaks a stable vocabulary (`revise`, `close_without_award`) that is not a thing to
/// show a user, and an untranslated key is how a screen ends up half Arabic.
class _TrailRow extends StatelessWidget {
  const _TrailRow({required this.event, required this.locale});
  final Map<String, dynamic> event;
  final Locale locale;

  @override
  Widget build(BuildContext context) {
    final kind = (event['kind'] ?? '').toString();
    final before = event['amount_before'];
    final after = event['amount_after'];
    // The price movement is the point of showing a revision at all.
    final change = (before != null && after != null)
        ? '${money(before, 'EGP')} ← ${money(after, 'EGP')}'
        : null;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Icon(_icon(kind), size: 16),
        const SizedBox(width: 8),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(AppStrings.get(kind, locale), style: const TextStyle(fontWeight: FontWeight.w700)),
            if (change != null)
              Text('${AppStrings.get('amountChange', locale)}: $change',
                  style: Theme.of(context).textTheme.bodySmall),
            if (event['note'] != null)
              Text(event['note'].toString(), style: Theme.of(context).textTheme.bodySmall),
          ]),
        ),
      ]),
    );
  }

  static IconData _icon(String kind) {
    switch (kind) {
      case 'clarify':
        return Icons.help_outline;
      case 'answer':
        return Icons.question_answer_outlined;
      case 'revise':
        return Icons.trending_down;
      case 'withdraw':
        return Icons.undo;
      case 'reject':
        return Icons.cancel_outlined;
      case 'accept':
        return Icons.verified_outlined;
      case 'close_without_award':
        return Icons.lock_outline;
      default:
        return Icons.circle_outlined;
    }
  }
}

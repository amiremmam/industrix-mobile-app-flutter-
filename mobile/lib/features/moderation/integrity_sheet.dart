import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../core/api/api_client.dart';
import '../../core/api/repositories.dart';
import '../../core/l10n/app_strings.dart';

const _flags = {
  'brand_new_no_activity': 'flagBrandNew', 'no_verified_member': 'flagUnverified',
  'dispute_share_high': 'flagDisputes', 'rating_concentration': 'flagConcentration',
  'mutual_rating_pairs': 'flagMutual', 'one_star_share_high': 'flagOneStar',
  'has_hidden_ratings': 'flagHidden',
};

class IntegritySheet extends StatefulWidget {
  const IntegritySheet({super.key, required this.api});
  final ApiClient api;
  @override
  State<IntegritySheet> createState() => _IntegritySheetState();
}

class _IntegritySheetState extends State<IntegritySheet> {
  late final _repo = ModerationRepository(widget.api);
  final _id = TextEditingController();
  Future<Map<String, dynamic>>? _future;
  @override
  void dispose() { _id.dispose(); super.dispose(); }

  void _lookup() {
    final id = int.tryParse(_id.text.trim());
    if (id == null || id <= 0) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(AppStrings.get('required', Localizations.localeOf(context)))));
      return;
    }
    setState(() { _future = _repo.companyIntegrity(id); });
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    String tr(String k) => AppStrings.get(k, locale);
    String value(dynamic v) => v == null ? tr('integrityNoData') : v is bool ? tr(v ? 'integrityYes' : 'integrityNo') : v.toString();
    Widget row(String label, dynamic v) => Text('${tr(label)}: ${value(v)}');
    return SafeArea(child: SizedBox(height: MediaQuery.sizeOf(context).height * .85,
      child: ListView(padding: const EdgeInsets.all(16), children: [
        Text(tr('integrityTitle'), style: Theme.of(context).textTheme.titleLarge),
        Text(tr('integrityDisclaimer')),
        TextField(controller: _id, keyboardType: TextInputType.number,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly],
          decoration: InputDecoration(labelText: tr('integrityCompanyId'))),
        ElevatedButton(onPressed: _lookup, child: Text(tr('integrityLookup'))),
        if (_future != null) FutureBuilder<Map<String, dynamic>>(future: _future, builder: (context, snap) {
          if (snap.connectionState != ConnectionState.done) return Center(child: Text(tr('loading')));
          if (snap.hasError || !snap.hasData) return Column(children: [
            Text(tr('moderationLoadFailure')), TextButton(onPressed: _lookup, child: Text(tr('retry'))),
          ]);
          final account = snap.data!['account'] as Map<String, dynamic>;
          final ratings = snap.data!['ratings'] as Map<String, dynamic>;
          final flags = [...((account['flags'] as List?) ?? const []), ...((ratings['flags'] as List?) ?? const [])];
          final share = ratings['one_star_share'];
          return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Divider(), Text((account['name_ar'] ?? '').toString(), style: Theme.of(context).textTheme.titleMedium),
            Text(tr('integrityAccount'), style: Theme.of(context).textTheme.titleMedium),
            row('integrityAge', account['age_days']), row('integrityOrders', account['completed_orders']),
            row('integrityMembers', account['members']), row('integrityVerifiedMembers', account['verified_members']),
            row('integrityDocuments', account['documents_on_file']), row('integrityPaperwork', account['paperwork_complete']),
            row('integrityDisputes', account['disputes_opened']),
            const Divider(), Text(tr('integrityRatings'), style: Theme.of(context).textTheme.titleMedium),
            row('integrityTotalRatings', ratings['ratings_total']), row('integrityHiddenRatings', ratings['ratings_hidden']),
            row('integrityAuthors', ratings['distinct_authors']), row('integrityRepeatAuthors', ratings['authors_with_multiple_ratings']),
            row('integrityMutual', ratings['mutual_pairs']),
            row('integrityOneStar', share is num ? '${(share * 100).toStringAsFixed(1)}%' : null),
            const Divider(), Text(tr('integrityFlags'), style: Theme.of(context).textTheme.titleMedium),
            if (flags.isEmpty) Text(tr('integrityNoFlags')),
            for (final flag in flags) Text('• ${_flags.containsKey(flag) ? tr(_flags[flag]!) : flag}'),
          ]);
        }),
      ]),
    ));
  }
}

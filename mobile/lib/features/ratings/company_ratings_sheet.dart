import 'package:flutter/material.dart';
import '../../core/api/api_client.dart';
import '../../core/api/repositories.dart';
import '../../core/l10n/app_strings.dart';
import '../moderation/report_dialog.dart';

class CompanyRatingsSheet extends StatefulWidget {
  const CompanyRatingsSheet({super.key, required this.api, required this.companyId});
  final ApiClient api;
  final int companyId;

  @override
  State<CompanyRatingsSheet> createState() => _CompanyRatingsSheetState();
}

class _CompanyRatingsSheetState extends State<CompanyRatingsSheet> {
  late final CatalogRepository _repo = CatalogRepository(widget.api);
  late Future<Map<String, dynamic>> _future = _repo.companyRatings(widget.companyId);

  void _retry() => setState(() => _future = _repo.companyRatings(widget.companyId));

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return SizedBox(height: MediaQuery.sizeOf(context).height * .7,
      child: FutureBuilder<Map<String, dynamic>>(
        future: _future,
        builder: (context, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return Center(child: Text(AppStrings.get('loading', locale)));
          }
          if (snap.hasError) {
            return Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
              Text(AppStrings.get('offline', locale)),
              TextButton(onPressed: _retry, child: Text(AppStrings.get('retry', locale))),
            ]));
          }
          final data = snap.data!;
          final ratings = (data['ratings'] as List?) ?? const [];
          return ListView(padding: const EdgeInsets.all(16), children: [
            Text(AppStrings.get('companyRatings', locale), style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: 12),
            Text('${AppStrings.get('ratingAverage', locale)}: ${data['average'] ?? '—'}'),
            Text('${AppStrings.get('ratingCount', locale)}: ${data['count'] ?? 0}'),
            if ((data['hidden_count'] as num? ?? 0) > 0)
              Text('${AppStrings.get('ratingHidden', locale)}: ${data['hidden_count']}'),
            const Divider(),
            if (ratings.isEmpty) Text(AppStrings.get('noRatings', locale)),
            for (final raw in ratings)
              ListTile(
                leading: const Icon(Icons.star_outline),
                title: Text('${(raw as Map<String, dynamic>)['rating']} / 5'),
                subtitle: raw['comment'] == null ? null : Text(raw['comment'].toString()),
                trailing: raw['id'] is num ? IconButton(
                  tooltip: AppStrings.get('reportRating', locale),
                  icon: const Icon(Icons.flag_outlined),
                  onPressed: () => showDialog<void>(context: context, builder: (_) =>
                    ReportDialog(api: widget.api, targetKind: 'rating', targetId: (raw['id'] as num).toInt())),
                ) : null,
              ),
          ]);
        },
      ));
  }
}

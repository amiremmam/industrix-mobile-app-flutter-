import 'package:flutter/material.dart';
import '../../core/api/api_client.dart';
import '../../core/api/repositories.dart';
import '../../core/l10n/app_strings.dart';

/// Cross-company stock is authorized by the server, not by this entry point.
class AdminHubStockSheet extends StatefulWidget {
  const AdminHubStockSheet({super.key, required this.api});
  final ApiClient api;

  @override
  State<AdminHubStockSheet> createState() => _AdminHubStockSheetState();
}

class _AdminHubStockSheetState extends State<AdminHubStockSheet> {
  late final HubsRepository _repo = HubsRepository(widget.api);
  int _page = 1;
  late Future<Paged> _future = _repo.adminStock(page: _page);

  void _load(int page) => setState(() {
    _page = page;
    _future = _repo.adminStock(page: page);
  });

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return SizedBox(
      height: MediaQuery.sizeOf(context).height * .75,
      child: FutureBuilder<Paged>(
        future: _future,
        builder: (context, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return Center(child: Text(AppStrings.get('loading', locale)));
          }
          if (snap.hasError) {
            return Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
              Text(AppStrings.get('offline', locale)),
              TextButton(onPressed: () => _load(_page), child: Text(AppStrings.get('retry', locale))),
            ]));
          }
          final data = snap.data!;
          return Column(children: [
            Padding(padding: const EdgeInsets.all(16), child: Text(
              AppStrings.get('adminHubStock', locale), style: Theme.of(context).textTheme.titleLarge)),
            Expanded(child: data.items.isEmpty
              ? Center(child: Text(AppStrings.get('noResults', locale)))
              : ListView.builder(
                  itemCount: data.items.length,
                  itemBuilder: (context, index) {
                    final lot = data.items[index] as Map<String, dynamic>;
                    final consistent = lot['ledger_consistent'] == true;
                    return ListTile(
                      title: Text((lot['description'] ?? '').toString()),
                      subtitle: Text('${lot['hub_name_ar'] ?? ''} · '
                        '${AppStrings.get('hubAvailable', locale)}: ${lot['available']}\n'
                        '${AppStrings.get(consistent ? 'ledgerVerified' : 'ledgerMismatch', locale)}'),
                      isThreeLine: true,
                      trailing: Icon(consistent ? Icons.check_circle_outline : Icons.warning_amber,
                        color: consistent ? null : Theme.of(context).colorScheme.error),
                    );
                  },
                )),
            Row(mainAxisAlignment: MainAxisAlignment.center, children: [
              TextButton(onPressed: _page > 1 ? () => _load(_page - 1) : null,
                child: Text(AppStrings.get('previousPage', locale))),
              Text('$_page'),
              TextButton(onPressed: _page * data.limit < data.total ? () => _load(_page + 1) : null,
                child: Text(AppStrings.get('nextPage', locale))),
            ]),
          ]);
        },
      ),
    );
  }
}

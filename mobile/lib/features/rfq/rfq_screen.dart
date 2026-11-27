import 'package:flutter/material.dart';
import '../../core/api/api_client.dart';
import '../../core/api/repositories.dart';
import '../../core/l10n/app_strings.dart';

class RfqScreen extends StatefulWidget {
  const RfqScreen({super.key});
  @override
  State<RfqScreen> createState() => _RfqScreenState();
}

class _RfqScreenState extends State<RfqScreen> {
  late final TradingRepository _repo = TradingRepository(ApiClient());
  late Future<List<dynamic>> _future;

  @override
  void initState() {
    super.initState();
    _future = _repo.rfqs();
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return FutureBuilder<List<dynamic>>(
      future: _future,
      builder: (context, snap) {
        if (snap.connectionState == ConnectionState.waiting) return Center(child: Text(AppStrings.get('loading', locale)));
        if (snap.hasError) return Center(child: Text(AppStrings.get('offline', locale)));
        final items = snap.data ?? [];
        if (items.isEmpty) return Center(child: Text(AppStrings.get('noResults', locale)));
        return ListView.builder(
          itemCount: items.length,
          itemBuilder: (context, i) {
            final r = items[i] as Map<String, dynamic>;
            return Card(
              margin: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
              child: ListTile(
                title: Text(r['title']?.toString() ?? '', style: const TextStyle(fontWeight: FontWeight.w800)),
                subtitle: Text('${r['status'] ?? ''} · ${r['type'] ?? ''}'),
              ),
            );
          },
        );
      },
    );
  }
}

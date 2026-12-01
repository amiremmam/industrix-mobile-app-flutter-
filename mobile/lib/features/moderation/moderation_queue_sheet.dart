import 'package:flutter/material.dart';

import '../../core/api/api_client.dart';
import '../../core/api/repositories.dart';
import '../../core/l10n/app_strings.dart';
import 'integrity_sheet.dart';

const _statusKeys = {
  'open': 'moderationOpen',
  'under_review': 'moderationReview',
  'resolved': 'moderationResolved',
  'dismissed': 'moderationDismissed',
};

/// Server authorization is authoritative; the profile entry is only a UI hint.
class ModerationQueueSheet extends StatefulWidget {
  const ModerationQueueSheet({super.key, required this.api, required this.canReviewProducts});
  final ApiClient api;
  final bool canReviewProducts;

  @override
  State<ModerationQueueSheet> createState() => _ModerationQueueSheetState();
}

class _ModerationQueueSheetState extends State<ModerationQueueSheet> {
  late final ModerationRepository _repo = ModerationRepository(widget.api);
  String _status = 'open';
  int _page = 1;
  late Future<Paged> _future = _repo.reports(_status, page: _page);

  void _load({int? page, String? status}) => setState(() {
    _status = status ?? _status;
    _page = page ?? _page;
    _future = _repo.reports(_status, page: _page);
  });

  Future<void> _open(int id) async {
    await showModalBottomSheet<void>(context: context, isScrollControlled: true,
      builder: (_) => _ReportDetailSheet(repo: _repo, reportId: id, canReviewProducts: widget.canReviewProducts));
    if (mounted) _load();
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    String tr(String key) => AppStrings.get(key, locale);
    return SafeArea(child: SizedBox(
      height: MediaQuery.sizeOf(context).height * .85,
      child: Column(children: [
        Padding(padding: const EdgeInsets.all(16), child: Text(tr('moderationQueue'),
          style: Theme.of(context).textTheme.titleLarge)),
        TextButton.icon(onPressed: () => showModalBottomSheet<void>(context: context,
          isScrollControlled: true, builder: (_) => IntegritySheet(api: widget.api)),
          icon: const Icon(Icons.insights_outlined), label: Text(tr('integrityTitle'))),
        Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: DropdownButtonFormField<String>(
          initialValue: _status,
          decoration: InputDecoration(labelText: tr('moderationStatus')),
          items: _statusKeys.entries.map((e) => DropdownMenuItem(value: e.key, child: Text(tr(e.value)))).toList(),
          onChanged: (value) { if (value != null) _load(status: value, page: 1); },
        )),
        Expanded(child: FutureBuilder<Paged>(future: _future, builder: (context, snap) {
          if (snap.connectionState != ConnectionState.done) return Center(child: Text(tr('loading')));
          if (snap.hasError) return Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
            Text(tr('moderationLoadFailure')), TextButton(onPressed: _load, child: Text(tr('retry'))),
          ]));
          final data = snap.data!;
          return Column(children: [
            Expanded(child: data.items.isEmpty ? Center(child: Text(tr('noResults'))) : ListView.builder(
              itemCount: data.items.length,
              itemBuilder: (context, index) {
                final row = data.items[index] as Map<String, dynamic>;
                final id = (row['id'] as num).toInt();
                final kind = row['target_kind'] == 'rating' ? tr('reportRating') : tr('reportProduct');
                return ListTile(key: ValueKey('report-$id'), title: Text('$kind #${row['target_id']}'),
                  subtitle: Text((row['reason'] ?? '').toString(), maxLines: 2, overflow: TextOverflow.ellipsis),
                  trailing: const Icon(Icons.chevron_right), onTap: () => _open(id));
              },
            )),
            Row(mainAxisAlignment: MainAxisAlignment.center, children: [
              TextButton(onPressed: _page > 1 ? () => _load(page: _page - 1) : null, child: Text(tr('previousPage'))),
              Text('$_page'),
              TextButton(onPressed: _page * data.limit < data.total ? () => _load(page: _page + 1) : null, child: Text(tr('nextPage'))),
            ]),
          ]);
        })),
      ]),
    ));
  }
}

class _ReportDetailSheet extends StatefulWidget {
  const _ReportDetailSheet({required this.repo, required this.reportId, required this.canReviewProducts});
  final ModerationRepository repo;
  final int reportId;
  final bool canReviewProducts;

  @override
  State<_ReportDetailSheet> createState() => _ReportDetailSheetState();
}

class _ReportDetailSheetState extends State<_ReportDetailSheet> {
  late Future<Map<String, dynamic>> _future = widget.repo.report(widget.reportId);
  bool _busy = false;

  void _reload() => setState(() => _future = widget.repo.report(widget.reportId));

  Future<void> _action(String label, Future<void> Function(String) submit, {bool archive = false}) async {
    final reason = await showDialog<String>(context: context,
      builder: (_) => _DecisionDialog(label: label, archive: archive));
    if (reason == null || !mounted) return;
    setState(() => _busy = true);
    try {
      await submit(reason);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(AppStrings.get('moderationSuccess', Localizations.localeOf(context)))));
      _reload();
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(AppStrings.get('moderationFailure', Localizations.localeOf(context)))));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    String tr(String key) => AppStrings.get(key, locale);
    return SafeArea(child: SizedBox(height: MediaQuery.sizeOf(context).height * .9,
      child: FutureBuilder<Map<String, dynamic>>(future: _future, builder: (context, snap) {
        if (snap.connectionState != ConnectionState.done) return Center(child: Text(tr('loading')));
        if (snap.hasError) return Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
          Text(tr('moderationLoadFailure')), TextButton(onPressed: _reload, child: Text(tr('retry'))),
        ]));
        final data = snap.data!;
        final report = data['report'] as Map<String, dynamic>;
        final target = data['target'] as Map<String, dynamic>?;
        final moderation = data['moderation'] as Map<String, dynamic>?;
        final kind = report['target_kind'];
        final status = report['status']?.toString() ?? '';
        final active = status == 'open' || status == 'under_review';
        final targetId = (report['target_id'] as num).toInt();
        final hidden = moderation?['hidden'] == true;
        final history = (moderation?['actions'] as List?) ?? const [];
        return ListView(padding: const EdgeInsets.all(16), children: [
          Text('${tr('moderationDetail')} #${widget.reportId}', style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 8),
          Text('${tr('moderationStatus')}: ${tr(_statusKeys[status] ?? 'moderationOpen')}'),
          Text('${tr('reportReason')}: ${report['reason'] ?? ''}'),
          if (report['resolution'] != null) Text('${tr('moderationDecisionReason')}: ${report['resolution']}'),
          const Divider(),
          Text(tr('moderationTarget'), style: Theme.of(context).textTheme.titleMedium),
          if (target == null) Text(tr('moderationMissing'))
          else if (kind == 'rating') ...[
            Text('${target['rating'] ?? ''} / 5 · ${target['author_company_ar'] ?? target['author_company_en'] ?? ''}'),
            Text((target['comment'] ?? '').toString()),
            Text(tr(hidden ? 'moderationHidden' : 'moderationVisible')),
          ] else ...[
            Text((locale.languageCode == 'ar' ? target['name_ar'] : target['name_en'] ?? target['name_ar'])?.toString() ?? ''),
            Text((target['sku'] ?? '').toString()),
            Text((locale.languageCode == 'ar' ? target['description_ar'] : target['description_en'] ?? target['description_ar'])?.toString() ?? ''),
          ],
          if (kind == 'rating') ...[
            const Divider(), Text(tr('moderationHistory'), style: Theme.of(context).textTheme.titleMedium),
            if (history.isEmpty) Text(tr('moderationNoHistory')),
            ...history.map((item) {
              final h = item as Map<String, dynamic>;
              return ListTile(dense: true, title: Text(tr(h['action'] == 'hid' ? 'moderationHide' : 'moderationRestore')),
                subtitle: Text('${h['reason'] ?? ''}\n${h['actor'] ?? ''} · ${h['created_at'] ?? ''}'));
            }),
            Text(tr('moderationRatingNote')),
            if (target != null) OutlinedButton(
              onPressed: _busy ? null : () => _action(tr(hidden ? 'moderationRestore' : 'moderationHide'),
                (reason) => widget.repo.decideRating(targetId, hidden ? 'restored' : 'hid', reason)),
              child: Text(tr(hidden ? 'moderationRestore' : 'moderationHide'))),
          ],
          if (kind == 'product' && active && target != null) ...[
            if (!widget.canReviewProducts) Text(tr('moderationProductPermission')),
            if (widget.canReviewProducts) OutlinedButton(
              onPressed: _busy ? null : () => _action(tr('moderationArchive'),
                (reason) => widget.repo.archiveReportedProduct(widget.reportId, reason), archive: true),
              child: Text(tr('moderationArchive'))),
          ],
          if (active) ...[
            const Divider(),
            if (status == 'open') TextButton(onPressed: _busy ? null : () => _action(tr('moderationStartReview'),
              (reason) => widget.repo.setReportStatus(widget.reportId, 'under_review', reason)), child: Text(tr('moderationStartReview'))),
            TextButton(onPressed: _busy ? null : () => _action(tr('moderationResolve'),
              (reason) => widget.repo.setReportStatus(widget.reportId, 'resolved', reason)), child: Text(tr('moderationResolve'))),
            TextButton(onPressed: _busy ? null : () => _action(tr('moderationDismiss'),
              (reason) => widget.repo.setReportStatus(widget.reportId, 'dismissed', reason)), child: Text(tr('moderationDismiss'))),
          ],
          if (_busy) const Center(child: CircularProgressIndicator()),
        ]);
      }),
    ));
  }
}

class _DecisionDialog extends StatefulWidget {
  const _DecisionDialog({required this.label, required this.archive});
  final String label;
  final bool archive;
  @override
  State<_DecisionDialog> createState() => _DecisionDialogState();
}

class _DecisionDialogState extends State<_DecisionDialog> {
  final _reason = TextEditingController();
  bool _invalid = false;
  @override
  void dispose() { _reason.dispose(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return AlertDialog(title: Text(widget.label), content: SingleChildScrollView(child: Column(
      mainAxisSize: MainAxisSize.min, children: [
        if (widget.archive) Text(AppStrings.get('moderationArchiveWarning', locale)),
        TextField(controller: _reason, maxLength: 500, maxLines: 3,
          decoration: InputDecoration(labelText: AppStrings.get('moderationDecisionReason', locale),
            errorText: _invalid ? AppStrings.get('required', locale) : null)),
      ])), actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: Text(MaterialLocalizations.of(context).cancelButtonLabel)),
        ElevatedButton(onPressed: () {
          final text = _reason.text.trim();
          if (text.length < 3) { setState(() => _invalid = true); return; }
          Navigator.pop(context, text);
        }, child: Text(AppStrings.get('moderationConfirm', locale))),
      ]);
  }
}

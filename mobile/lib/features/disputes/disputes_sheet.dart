import 'package:flutter/material.dart';
import 'package:file_picker/file_picker.dart';
import '../../core/api/api_client.dart';
import '../../core/api/repositories.dart';
import '../../core/l10n/app_strings.dart';

class DisputesSheet extends StatefulWidget {
  const DisputesSheet({super.key, required this.api, required this.orderId});
  final ApiClient api;
  final int orderId;

  @override
  State<DisputesSheet> createState() => _DisputesSheetState();
}

class _DisputesSheetState extends State<DisputesSheet> {
  late final TradingRepository _repo = TradingRepository(widget.api);
  late Future<List<Map<String, dynamic>>> _future = _repo.disputes(widget.orderId);
  final _reason = TextEditingController();
  final _details = TextEditingController();
  bool _saving = false;

  @override
  void dispose() {
    _reason.dispose();
    _details.dispose();
    super.dispose();
  }

  void _reload() => setState(() => _future = _repo.disputes(widget.orderId));

  Future<void> _open() async {
    final locale = Localizations.localeOf(context);
    if (_reason.text.trim().length < 3) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(AppStrings.get('required', locale))));
      return;
    }
    setState(() => _saving = true);
    try {
      await _repo.openDispute(widget.orderId, _reason.text.trim(), _details.text.trim());
      if (!mounted) return;
      _reason.clear();
      _details.clear();
      setState(() { _saving = false; _future = _repo.disputes(widget.orderId); });
    } catch (_) {
      if (!mounted) return;
      setState(() => _saving = false);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(AppStrings.get('disputeFailed', locale))));
    }
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SizedBox(height: MediaQuery.sizeOf(context).height * .75,
        child: FutureBuilder<List<Map<String, dynamic>>>(
          future: _future,
          builder: (context, snap) {
            if (snap.connectionState == ConnectionState.waiting) {
              return Center(child: Text(AppStrings.get('loading', locale)));
            }
            if (snap.hasError) {
              return Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
                Text(AppStrings.get('offline', locale)),
                TextButton(onPressed: _reload, child: Text(AppStrings.get('retry', locale))),
              ]));
            }
            final disputes = snap.data ?? [];
            return ListView(padding: const EdgeInsets.all(16), children: [
              Text(AppStrings.get('myDisputes', locale), style: Theme.of(context).textTheme.titleLarge),
              Text(AppStrings.get('myDisputesHint', locale)),
              if (disputes.isEmpty) Text(AppStrings.get('noDisputes', locale)),
              for (final dispute in disputes)
                ListTile(
                  title: Text((dispute['reason'] ?? '').toString()),
                  subtitle: Text((dispute['status'] ?? '').toString()),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => showModalBottomSheet<void>(
                    context: context, isScrollControlled: true,
                    builder: (_) => _DisputeDetail(repo: _repo, id: (dispute['id'] as num).toInt()),
                  ),
                ),
              const Divider(),
              TextField(controller: _reason, maxLength: 200,
                decoration: InputDecoration(labelText: AppStrings.get('disputeReason', locale))),
              TextField(controller: _details, maxLength: 5000, maxLines: 2,
                decoration: InputDecoration(labelText: AppStrings.get('disputeDetails', locale))),
              ElevatedButton(onPressed: _saving ? null : _open,
                child: Text(AppStrings.get('openDispute', locale))),
            ]);
          },
        )),
    );
  }
}

class _DisputeDetail extends StatefulWidget {
  const _DisputeDetail({required this.repo, required this.id});
  final TradingRepository repo;
  final int id;

  @override
  State<_DisputeDetail> createState() => _DisputeDetailState();
}

class _DisputeDetailState extends State<_DisputeDetail> {
  late Future<Map<String, dynamic>> _future = widget.repo.dispute(widget.id);
  final _note = TextEditingController();
  bool _saving = false;
  int? _pendingFileId;
  String? _pendingFileName;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _addNote() async {
    if (_note.text.trim().isEmpty) return;
    final locale = Localizations.localeOf(context);
    setState(() => _saving = true);
    try {
      await widget.repo.addDisputeNote(widget.id, _note.text.trim());
      if (!mounted) return;
      _note.clear();
      setState(() { _saving = false; _future = widget.repo.dispute(widget.id); });
    } catch (_) {
      if (!mounted) return;
      setState(() => _saving = false);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(AppStrings.get('evidenceFailed', locale))));
    }
  }

  Future<void> _attachFile() async {
    final locale = Localizations.localeOf(context);
    setState(() => _saving = true);
    try {
      if (_pendingFileId == null) {
        final picked = await FilePicker.platform.pickFiles(
          type: FileType.custom, allowedExtensions: ['pdf', 'jpg', 'jpeg', 'png', 'webp'], withData: true,
        );
        if (!mounted) return;
        if (picked == null) { setState(() => _saving = false); return; }
        final file = picked.files.single;
        final bytes = file.bytes;
        final extension = file.name.split('.').last.toLowerCase();
        const types = {'pdf': 'application/pdf', 'jpg': 'image/jpeg', 'jpeg': 'image/jpeg',
          'png': 'image/png', 'webp': 'image/webp'};
        final mime = types[extension];
        if (bytes == null || bytes.isEmpty || bytes.length > 10 * 1024 * 1024 || mime == null) {
          setState(() => _saving = false);
          ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(AppStrings.get('evidenceFileInvalid', locale))));
          return;
        }
        final uploaded = await widget.repo.uploadEvidenceFile(bytes, file.name, mime);
        if (!mounted) return;
        final id = uploaded['id'];
        if (id is! num) throw const FormatException('Missing file id');
        _pendingFileId = id.toInt();
        _pendingFileName = file.name;
      }
      // If this second request fails, keep the uploaded ID for a retry instead of
      // silently uploading another private file every time the user retries.
      await widget.repo.addDisputeFile(widget.id, _pendingFileId!);
      if (!mounted) return;
      setState(() {
        _pendingFileId = null;
        _pendingFileName = null;
        _saving = false;
        _future = widget.repo.dispute(widget.id);
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _saving = false);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(AppStrings.get('evidenceFailed', locale))));
    }
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return Padding(padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SizedBox(height: MediaQuery.sizeOf(context).height * .6,
      child: FutureBuilder<Map<String, dynamic>>(
        future: _future,
        builder: (context, snap) {
          if (snap.connectionState == ConnectionState.waiting) return const Center(child: CircularProgressIndicator());
          if (snap.hasError || !snap.hasData) return Center(child: Text(AppStrings.get('offline', locale)));
          final d = snap.data!;
          final evidence = (d['evidence'] as List?) ?? const [];
          return ListView(padding: const EdgeInsets.all(16), children: [
            Text((d['reason'] ?? '').toString(), style: Theme.of(context).textTheme.titleLarge),
            Text((d['status'] ?? '').toString()),
            if (d['details'] != null) Text(d['details'].toString()),
            if (d['resolution'] != null) Text(d['resolution'].toString()),
            const Divider(),
            Text(AppStrings.get('disputeEvidence', locale)),
            for (final entry in evidence)
              ListTile(title: Text(((entry as Map<String, dynamic>)['note'] ?? entry['kind'] ?? '').toString())),
            if (d['status'] == 'open' || d['status'] == 'under_review') ...[
              TextField(controller: _note, maxLength: 5000,
                decoration: InputDecoration(labelText: AppStrings.get('disputeNote', locale))),
              ElevatedButton(onPressed: _saving ? null : _addNote,
                child: Text(AppStrings.get('addEvidence', locale))),
              Text(AppStrings.get('evidenceFileTypes', locale)),
              if (_pendingFileName != null) Text(_pendingFileName!),
              OutlinedButton.icon(
                onPressed: _saving ? null : _attachFile,
                icon: const Icon(Icons.attach_file),
                label: Text(AppStrings.get(_pendingFileId == null ? 'addEvidenceFile' : 'retryEvidenceFile', locale)),
              ),
            ],
          ]);
        },
      )));
  }
}

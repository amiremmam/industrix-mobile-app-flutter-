import 'package:flutter/material.dart';
import '../../core/api/api_client.dart';
import '../../core/api/repositories.dart';
import '../../core/l10n/app_strings.dart';

class ReportDialog extends StatefulWidget {
  const ReportDialog({super.key, required this.api, required this.targetKind, required this.targetId});
  final ApiClient api;
  final String targetKind;
  final int targetId;

  @override
  State<ReportDialog> createState() => _ReportDialogState();
}

class _ReportDialogState extends State<ReportDialog> {
  final _reason = TextEditingController();
  bool _saving = false;

  @override
  void dispose() { _reason.dispose(); super.dispose(); }

  Future<void> _submit() async {
    final locale = Localizations.localeOf(context);
    if (_reason.text.trim().length < 3) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(AppStrings.get('required', locale))));
      return;
    }
    setState(() => _saving = true);
    try {
      await ModerationRepository(widget.api).reportContent(widget.targetKind, widget.targetId, _reason.text.trim());
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(AppStrings.get('reportSent', locale))));
      Navigator.pop(context);
    } catch (_) {
      if (!mounted) return;
      setState(() => _saving = false);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(AppStrings.get('reportFailed', locale))));
    }
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return AlertDialog(
      title: Text(AppStrings.get(widget.targetKind == 'product' ? 'reportProduct' : 'reportRating', locale)),
      content: TextField(controller: _reason, maxLength: 1000, maxLines: 3,
        decoration: InputDecoration(labelText: AppStrings.get('reportReason', locale))),
      actions: [
        TextButton(onPressed: _saving ? null : () => Navigator.pop(context),
          child: Text(MaterialLocalizations.of(context).cancelButtonLabel)),
        ElevatedButton(onPressed: _saving ? null : _submit, child: Text(AppStrings.get(widget.targetKind == 'product' ? 'reportProduct' : 'reportRating', locale))),
      ],
    );
  }
}

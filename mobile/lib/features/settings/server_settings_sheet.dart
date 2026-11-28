import 'package:flutter/material.dart';
import '../../core/api/api_client.dart';
import '../../core/l10n/app_strings.dart';

/// Lets the user point the app at any backend at runtime (no rebuild needed)
/// and verify the connection before saving. Fixes the "APK talks to a
/// placeholder URL" problem: the shipped build is usable against a real server.
class ServerSettingsSheet extends StatefulWidget {
  const ServerSettingsSheet({super.key, required this.api});
  final ApiClient api;

  static Future<void> show(BuildContext context, ApiClient api) => showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        builder: (_) => ServerSettingsSheet(api: api),
      );

  @override
  State<ServerSettingsSheet> createState() => _ServerSettingsSheetState();
}

class _ServerSettingsSheetState extends State<ServerSettingsSheet> {
  final _url = TextEditingController();
  bool _busy = false;
  String? _status;
  bool _ok = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final current = await widget.api.resolveBaseUrl();
    if (mounted) setState(() => _url.text = current);
  }

  @override
  void dispose() {
    _url.dispose();
    super.dispose();
  }

  Future<void> _save({bool probeFirst = true}) async {
    final locale = Localizations.localeOf(context);
    setState(() { _busy = true; _status = null; });
    try {
      await widget.api.setBaseUrl(_url.text);
      if (probeFirst) {
        final ok = await widget.api.ping();
        if (!mounted) return;
        setState(() {
          _ok = ok;
          _status = ok
              ? AppStrings.get('serverOk', locale)
              : AppStrings.get('serverFail', locale);
        });
        if (!ok) return;
      }
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(AppStrings.get('saved', locale))),
      );
    } catch (e) {
      if (mounted) setState(() { _ok = false; _status = e.toString(); });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(20),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(AppStrings.get('serverSettings', locale), style: Theme.of(context).textTheme.headlineSmall),
          const SizedBox(height: 8),
          Text(AppStrings.get('serverHint', locale), style: Theme.of(context).textTheme.bodySmall),
          const SizedBox(height: 16),
          TextField(
            controller: _url,
            keyboardType: TextInputType.url,
            autocorrect: false,
            decoration: InputDecoration(
              labelText: AppStrings.get('serverUrl', locale),
              hintText: 'https://api.your-domain.com',
            ),
          ),
          if (_status != null) ...[
            const SizedBox(height: 12),
            Row(children: [
              Icon(_ok ? Icons.check_circle : Icons.error_outline,
                  size: 18, color: _ok ? Colors.green : Theme.of(context).colorScheme.error),
              const SizedBox(width: 8),
              Expanded(child: Text(_status!)),
            ]),
          ],
          const SizedBox(height: 20),
          Row(children: [
            Expanded(
              child: OutlinedButton(
                onPressed: _busy ? null : () => _save(probeFirst: true),
                child: Text(AppStrings.get('testConnection', locale)),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: ElevatedButton(
                onPressed: _busy ? null : () => _save(probeFirst: false),
                child: _busy
                    ? const SizedBox(height: 18, width: 18, child: CircularProgressIndicator(strokeWidth: 2))
                    : Text(AppStrings.get('save', locale)),
              ),
            ),
          ]),
        ]),
      ),
    );
  }
}

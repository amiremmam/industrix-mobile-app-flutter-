import 'package:flutter/material.dart';
import '../../core/api/api_client.dart';
import '../../core/api/repositories.dart';
import '../../core/l10n/app_strings.dart';
import '../../core/theme/app_theme.dart';

/// Phase 5 — the caller's conversations, with their unread counts.
///
/// A thread is about an ENTITY, so every row says what it is about. "Supplier A" is not
/// a conversation topic; "quote #12 with supplier A" is, and the difference is the whole
/// reason the old pair-keyed table was retired.
///
/// The badge is per MEMBER, not per thread: it counts what THIS user has not read. A
/// screen that showed a company-wide count would tell a colleague's unread messages to
/// everybody in the company.
class ThreadsSheet extends StatefulWidget {
  const ThreadsSheet({super.key, this.api});
  final ApiClient? api;
  @override
  State<ThreadsSheet> createState() => _ThreadsSheetState();
}

class _ThreadsSheetState extends State<ThreadsSheet> {
  late final TradingRepository _repo = TradingRepository(widget.api ?? ApiClient());
  late Future<List<Map<String, dynamic>>> _future = _repo.threads();

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return FutureBuilder<List<Map<String, dynamic>>>(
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
                  onPressed: () => setState(() => _future = _repo.threads()),
                  child: Text(AppStrings.get('retry', locale)),
                ),
              ]),
            ),
          );
        }
        final threads = snap.data ?? const <Map<String, dynamic>>[];
        return Column(children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
            child: Align(
              alignment: AlignmentDirectional.centerStart,
              child: Text(AppStrings.get('messages', locale),
                  style: Theme.of(context).textTheme.headlineSmall),
            ),
          ),
          Expanded(
            child: threads.isEmpty
                ? Center(child: Text(AppStrings.get('noMessages', locale)))
                : ListView.builder(
                    itemCount: threads.length,
                    itemBuilder: (context, i) {
                      final t = threads[i];
                      final unread = _countOf(t['unread']);
                      final members = ((t['members'] as List?) ?? const [])
                          .cast<Map<String, dynamic>>();
                      // The other side, not "me": a thread row that lists both parties is
                      // a thread row that says nothing.
                      final other = members.firstWhere(
                        (m) => (m['side'] ?? '') != (t['my_side'] ?? ''),
                        orElse: () => members.isEmpty ? <String, dynamic>{} : members.first,
                      );
                      return AppTheme.card(
                        context,
                        child: ListTile(
                          leading: CircleAvatar(
                            child: Text('${t['entity_kind'] ?? ''}'.substring(0, 1).toUpperCase()),
                          ),
                          title: Text(
                            '${AppStrings.get('aboutEntity', locale)} ${_entityLabel(t, locale)}',
                            style: const TextStyle(fontWeight: FontWeight.w800),
                          ),
                          subtitle: Text(_sideLabel((other['side'] ?? '').toString(), locale)),
                          // Only an unread count appears as a badge. Zero is not a badge;
                          // a badge reading 0 is a notification that says "nothing".
                          trailing: unread > 0
                              ? CircleAvatar(
                                  radius: 12,
                                  child: Text('$unread', style: const TextStyle(fontSize: 11)),
                                )
                              : null,
                          onTap: () => _openThread(context, t['id'] as int),
                        ),
                      );
                    },
                  ),
          ),
        ]);
      },
    );
  }

  static String _entityLabel(Map<String, dynamic> t, Locale locale) =>
      '${t['entity_kind'] ?? ''} #${t['entity_id'] ?? ''}';

  static String _sideLabel(String side, Locale locale) {
    switch (side) {
      case 'buyer':
        return AppStrings.get('sideBuyer', locale);
      case 'supplier':
        return AppStrings.get('sideSupplier', locale);
      case 'carrier':
        return AppStrings.get('sideCarrier', locale);
      case 'hub':
        return AppStrings.get('sideHub', locale);
      case 'provider':
        return AppStrings.get('sideProvider', locale);
      default:
        return side;
    }
  }

  Future<void> _openThread(BuildContext context, int threadId) async {
    await Navigator.of(context).push(MaterialPageRoute<void>(
      builder: (_) => ThreadScreen(threadId: threadId, api: widget.api),
    ));
    // Reading a thread marks it read on the server, so the badge must be recomputed when
    // the user comes back — otherwise the list shows a count for messages they just read.
    if (mounted) setState(() => _future = _repo.threads());
  }
}

/// One conversation: the messages, and a box to add another.
///
/// There is no edit and no delete, because there is no endpoint for either — and a UI that
/// offered them would be offering a request the server answers with 404.
class ThreadScreen extends StatefulWidget {
  const ThreadScreen({super.key, required this.threadId, this.api});
  final int threadId;
  final ApiClient? api;
  @override
  State<ThreadScreen> createState() => _ThreadScreenState();
}

class _ThreadScreenState extends State<ThreadScreen> {
  late final TradingRepository _repo = TradingRepository(widget.api ?? ApiClient());
  late Future<Map<String, dynamic>> _future = _repo.thread(widget.threadId);
  final _input = TextEditingController();
  bool _sending = false;

  @override
  void dispose() {
    _input.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final text = _input.text.trim();
    if (text.isEmpty || _sending) return;
    setState(() => _sending = true);
    try {
      await _repo.sendMessage(widget.threadId, text);
      _input.clear();
      if (!mounted) return;
      setState(() => _future = _repo.thread(widget.threadId));
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return Scaffold(
      appBar: AppBar(title: Text(AppStrings.get('messages', locale))),
      body: FutureBuilder<Map<String, dynamic>>(
        future: _future,
        builder: (context, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return Center(child: Text(AppStrings.get('loading', locale)));
          }
          if (snap.hasError) {
            return Center(child: Text(AppStrings.get('offline', locale)));
          }
          final data = snap.data ?? const <String, dynamic>{};
          final messages = ((data['messages'] as List?) ?? const []).cast<Map<String, dynamic>>();
          // Messages are rendered in server order (oldest first): a record of a
          // conversation reads in the order it happened.
          return Column(children: [
            Expanded(
              child: messages.isEmpty
                  ? Center(child: Text(AppStrings.get('noMessages', locale)))
                  : ListView.builder(
                      padding: const EdgeInsets.all(12),
                      itemCount: messages.length,
                      itemBuilder: (context, i) {
                        final m = messages[i];
                        return AppTheme.card(
                          context,
                          child: Padding(
                            padding: const EdgeInsets.all(12),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text((m['body'] ?? '').toString()),
                                const SizedBox(height: 4),
                                Text((m['created_at'] ?? '').toString(),
                                    style: Theme.of(context).textTheme.bodySmall),
                              ],
                            ),
                          ),
                        );
                      },
                    ),
            ),
            SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Row(children: [
                  Expanded(
                    child: TextField(
                      controller: _input,
                      decoration: InputDecoration(hintText: AppStrings.get('messageHint', locale)),
                      onSubmitted: (_) => _send(),
                    ),
                  ),
                  const SizedBox(width: 8),
                  ElevatedButton(
                    onPressed: _sending ? null : _send,
                    child: Text(AppStrings.get('send', locale)),
                  ),
                ]),
              ),
            ),
          ]);
        },
      ),
    );
  }
}

/// A tolerant numeric read: the payload uses JSON numbers, and a missing or null field
/// must read as zero rather than crash a list. Lower-case because Dart's naming rules
/// apply to functions as well as variables, and `flutter analyze` treats the alternative
/// as a lint.
int _countOf(Object? v) => v is num ? v.toInt() : 0;

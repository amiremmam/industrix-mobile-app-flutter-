import 'dart:convert';

import '../../core/api/api_client.dart';

/// A pending upload is scoped to the authenticated account, backend and dispute.
/// Only an ID and display name are stored, never the file bytes or access token.
class PendingEvidenceStore {
  PendingEvidenceStore(this.api);
  final ApiClient api;

  Future<String> keyFor(int disputeId) async {
    final me = await api.get('/me') as Map<String, dynamic>;
    final id = me['id'];
    if (id is! num || id <= 0) throw const FormatException('Missing user id');
    final origin = base64Url.encode(utf8.encode(await api.resolveBaseUrl()));
    return 'pending_dispute_evidence:$origin:${id.toInt()}:$disputeId';
  }

  Future<Map<String, dynamic>?> load(String key) async {
    final raw = await api.store.read(key);
    if (raw == null) return null;
    final data = jsonDecode(raw);
    if (data is! Map<String, dynamic> || data['id'] is! int || data['name'] is! String) {
      throw const FormatException('Invalid pending evidence');
    }
    return data;
  }

  Future<void> save(String key, int id, String name) =>
      api.store.write(key, jsonEncode({'id': id, 'name': name}));

  Future<void> clear(String key) => api.store.delete(key);
}

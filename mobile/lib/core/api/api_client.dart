import 'dart:async';
import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

/// Unified API client. Base URL via --dart-define=API_BASE_URL=...
/// Never connects directly to any database: all business rules live in the backend.
///
/// Token handling: access token is sent as Bearer; on 401 the client tries a
/// single refresh (rotating refresh token) and replays the original request.
class ApiClient {
  ApiClient({http.Client? client}) : _client = client ?? http.Client();

  final http.Client _client;
  static const base = String.fromEnvironment('API_BASE_URL', defaultValue: 'http://10.0.2.2:4000/api/v1');
  static const _tokenKey = 'ix_token';
  static const _refreshKey = 'ix_refresh';

  Future<Map<String, String>> _headers({bool json = false}) async {
    final prefs = await SharedPreferences.getInstance();
    final token = prefs.getString(_tokenKey);
    return {
      'Accept': 'application/json',
      if (json) 'Content-Type': 'application/json',
      if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
    };
  }

  /// Returns the unwrapped `data` payload (single resources); throws [ApiException].
  Future<dynamic> get(String path) => _send(() async => _client.get(_uri(path), headers: await _headers()));

  /// Returns the full response envelope `{data, page, limit, total}` for list endpoints.
  Future<Map<String, dynamic>> getEnvelope(String path) async {
    final raw = await _send(() async => _client.get(_uri(path), headers: await _headers()), envelope: true);
    return raw is Map<String, dynamic> ? raw : <String, dynamic>{'data': raw};
  }

  Future<dynamic> post(String path, Map<String, dynamic> body) => _send(
        () async => _client.post(_uri(path), headers: await _headers(json: true), body: jsonEncode(body)),
      );

  Future<dynamic> patch(String path, Map<String, dynamic> body) => _send(
        () async => _client.patch(_uri(path), headers: await _headers(json: true), body: jsonEncode(body)),
      );

  Uri _uri(String path) => Uri.parse('$base$path');

  Future<dynamic> _send(Future<http.Response> Function() request, {bool envelope = false}) async {
    var res = await request();
    if (res.statusCode == 401 && await _refresh()) {
      res = await request();
    }
    return _decode(res, envelope: envelope);
  }

  Future<bool> _refresh() async {
    final prefs = await SharedPreferences.getInstance();
    final refresh = prefs.getString(_refreshKey);
    if (refresh == null || refresh.isEmpty) return false;
    try {
      final res = await _client.post(
        _uri('/auth/refresh'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({'refreshToken': refresh}),
      );
      if (res.statusCode != 200) return false;
      final data = (jsonDecode(res.body) as Map<String, dynamic>)['data'] as Map<String, dynamic>?;
      final access = data?['accessToken'] as String?;
      final newRefresh = data?['refreshToken'] as String? ?? refresh;
      if (access == null) return false;
      await prefs.setString(_tokenKey, access);
      await prefs.setString(_refreshKey, newRefresh);
      return true;
    } catch (_) {
      return false;
    }
  }

  dynamic _decode(http.Response res, {bool envelope = false}) {
    // Always decode UTF-8: Arabic payloads must not depend on the server's
    // charset header (http defaults to latin1 when it is missing).
    final body = res.bodyBytes.isEmpty ? '' : utf8.decode(res.bodyBytes, allowMalformed: true);
    final decoded = body.isEmpty ? null : jsonDecode(body);
    final json = decoded is Map<String, dynamic> ? decoded : null;
    if (res.statusCode >= 200 && res.statusCode < 300) {
      if (envelope) return json;
      return json != null && json.containsKey('data') ? json['data'] : json;
    }
    final err = json?['error'] as Map<String, dynamic>?;
    throw ApiException(err?['message']?.toString() ?? 'HTTP ${res.statusCode}', res.statusCode);
  }
}

class ApiException implements Exception {
  ApiException(this.message, this.statusCode);
  final String message;
  final int statusCode;
  @override
  String toString() => message;
}

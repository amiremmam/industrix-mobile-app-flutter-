import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:http_parser/http_parser.dart';
import '../storage/token_store.dart';

/// Unified API client. Never talks to a database — all rules live in the backend.
///
/// API origin resolution order:
///  1. a URL saved by the user in Settings (runtime override, stored securely),
///  2. `--dart-define=API_BASE_URL=...` baked at build time,
///  3. the Android emulator default (`10.0.2.2`).
/// So a downloaded APK can be pointed at a real server without a rebuild.
class ApiClient {
  ApiClient({http.Client? client, TokenStore? store})
      : _client = client ?? http.Client(),
        _store = store ?? SecureTokenStore();

  final http.Client _client;
  final TokenStore _store;

  /// Storage used for tokens/config — injected in tests, keystore in production.
  TokenStore get store => _store;

  static const buildBaseUrl = String.fromEnvironment('API_BASE_URL', defaultValue: 'http://10.0.2.2:4000/api/v1');

  static const tokenKey = 'ix_token';
  static const refreshKey = 'ix_refresh';
  static const baseUrlKey = 'ix_api_base';

  /// Placeholder hosts that must never ship in a store build.
  static bool isPlaceholder(String base) =>
      base.contains('example.com') || base.contains('industrix.example');

  Future<String> resolveBaseUrl() async {
    final override_ = await _store.read(baseUrlKey);
    if (override_ != null && override_.trim().isNotEmpty) return _normalize(override_);
    return _normalize(buildBaseUrl);
  }

  static String _normalize(String raw) {
    var url = raw.trim();
    while (url.endsWith('/')) {
      url = url.substring(0, url.length - 1);
    }
    if (!url.endsWith('/api/v1')) url = '$url/api/v1';
    return url;
  }

  /// Stores a runtime API address (pass an empty string to fall back to the build default).
  Future<void> setBaseUrl(String raw) async {
    if (raw.trim().isEmpty) {
      await _store.delete(baseUrlKey);
    } else {
      await _store.write(baseUrlKey, _normalize(raw));
    }
  }

  Future<Map<String, String>> _headers({bool json = false}) async {
    final token = await _store.read(tokenKey);
    return {
      'Accept': 'application/json',
      if (json) 'Content-Type': 'application/json',
      if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
    };
  }

  Future<Uri> _uri(String path) async => Uri.parse('${await resolveBaseUrl()}$path');

  /// Single resource: returns the unwrapped `data` payload.
  Future<dynamic> get(String path) async =>
      _decode(await _send(() async => _client.get(await _uri(path), headers: await _headers())));

  /// List endpoint: returns the full `{data, page, limit, total}` envelope.
  Future<Map<String, dynamic>> getEnvelope(String path) async {
    final res = await _send(() async => _client.get(await _uri(path), headers: await _headers()));
    final raw = _decodeEnvelope(res);
    return raw;
  }

  Future<dynamic> post(String path, Map<String, dynamic> body) async => _decode(
        await _send(() async => _client.post(
              await _uri(path),
              headers: await _headers(json: true),
              body: jsonEncode(body),
            )),
      );

  Future<dynamic> patch(String path, Map<String, dynamic> body) async => _decode(
        await _send(() async => _client.patch(
              await _uri(path),
              headers: await _headers(json: true),
              body: jsonEncode(body),
            )),
      );

  /// Upload a private document. A fresh multipart request is built on retry,
  /// because a MultipartRequest cannot be sent twice after token refresh.
  Future<dynamic> uploadFile(String path, {required Uint8List bytes, required String filename,
      required String mimeType}) async => _decode(await _send(() async {
    final request = http.MultipartRequest('POST', await _uri(path));
    request.headers.addAll(await _headers());
    request.fields['purpose'] = 'document';
    request.files.add(http.MultipartFile.fromBytes('file', bytes,
      filename: filename, contentType: MediaType.parse(mimeType)));
    return http.Response.fromStream(await _client.send(request));
  }));

  /// Health probe used by "test connection" in Settings.
  Future<bool> ping() async {
    try {
      final res = await _client.get(await _uri('/health'), headers: const {'Accept': 'application/json'});
      return res.statusCode == 200;
    } catch (_) {
      return false;
    }
  }

  Future<http.Response> _send(Future<http.Response> Function() request) async {
    var res = await request();
    if (res.statusCode == 401 && await _refresh()) res = await request();
    return res;
  }

  /// Decodes a list payload keeping `{data, page, limit, total}` intact.
  Map<String, dynamic> _decodeEnvelope(http.Response res) {
    final body = res.bodyBytes.isEmpty ? '' : utf8.decode(res.bodyBytes, allowMalformed: true);
    final decoded = body.isEmpty ? null : jsonDecode(body);
    final map = decoded is Map<String, dynamic> ? decoded : null;
    if (res.statusCode >= 200 && res.statusCode < 300) {
      if (map == null) throw ApiException('Unexpected response shape', res.statusCode);
      return map;
    }
    throw _apiException(map, res.statusCode);
  }

  Future<bool> _refresh() async {
    final refresh = await _store.read(refreshKey);
    if (refresh == null || refresh.isEmpty) return false;
    try {
      final res = await _client.post(
        await _uri('/auth/refresh'),
        headers: const {'Content-Type': 'application/json'},
        body: jsonEncode({'refreshToken': refresh}),
      );
      if (res.statusCode != 200) return false;
      final data = (jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>)['data'] as Map<String, dynamic>?;
      final access = data?['accessToken'] as String?;
      if (access == null) return false;
      await _store.write(tokenKey, access);
      await _store.write(refreshKey, data?['refreshToken'] as String? ?? refresh);
      return true;
    } catch (_) {
      return false;
    }
  }

  dynamic _decode(http.Response res) {
    // Always decode UTF-8: Arabic must not depend on the server's charset header.
    final body = res.bodyBytes.isEmpty ? '' : utf8.decode(res.bodyBytes, allowMalformed: true);
    final decoded = body.isEmpty ? null : jsonDecode(body);
    final json = decoded is Map<String, dynamic> ? decoded : null;
    if (res.statusCode >= 200 && res.statusCode < 300) {
      return json != null && json.containsKey('data') ? json['data'] : json;
    }
    throw _apiException(json, res.statusCode);
  }

  static ApiException _apiException(Map<String, dynamic>? json, int status) {
    final err = json?['error'] as Map<String, dynamic>?;
    return ApiException(
      err?['message']?.toString() ?? 'HTTP $status',
      status,
      code: err?['code']?.toString(),
      details: (err?['details'] as Map?)?.cast<String, dynamic>(),
    );
  }
}

class ApiException implements Exception {
  ApiException(this.message, this.statusCode, {this.code, this.details});

  final String message;
  final int statusCode;

  /// Machine-readable backend code (`EMAIL_NOT_VERIFIED`, `RATE_LIMITED`, …).
  /// The UI maps these to a specific message and next action.
  final String? code;

  /// Structured details (e.g. which onboarding fields are missing).
  final Map<String, dynamic>? details;

  bool get isRetryable => statusCode >= 500 || statusCode == 429;
  bool get isAuthError => statusCode == 401;

  @override
  String toString() => message;
}

/// Debug-only helper so the UI can warn when a build carries a placeholder URL.
bool usesPlaceholderBackend(String base) => kDebugMode == false && ApiClient.isPlaceholder(base);

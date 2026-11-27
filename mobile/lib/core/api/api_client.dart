import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

/// Unified API client. Base URL via --dart-define=API_BASE_URL=...
/// Never connects directly to any database.
class ApiClient {
  ApiClient({http.Client? client}) : _client = client ?? http.Client();

  final http.Client _client;
  static const _base = String.fromEnvironment('API_BASE_URL', defaultValue: 'http://10.0.2.2:4000/api/v1');

  Future<String?> _token() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getString('ix_token');
  }

  Future<dynamic> get(String path) async {
    final token = await _token();
    final res = await _client.get(
      Uri.parse('$_base$path'),
      headers: {'Accept': 'application/json', if (token != null) 'Authorization': 'Bearer $token'},
    );
    return _decode(res);
  }

  Future<dynamic> post(String path, Map<String, dynamic> body) async {
    final token = await _token();
    final res = await _client.post(
      Uri.parse('$_base$path'),
      headers: {'Content-Type': 'application/json', if (token != null) 'Authorization': 'Bearer $token'},
      body: jsonEncode(body),
    );
    return _decode(res);
  }

  dynamic _decode(http.Response res) {
    final json = jsonDecode(res.body) as Map<String, dynamic>?;
    if (res.statusCode >= 200 && res.statusCode < 300) return json?['data'];
    final err = json?['error'] as Map<String, dynamic>?;
    throw ApiException(err?['message'] ?? 'HTTP ${res.statusCode}', res.statusCode);
  }
}

class ApiException implements Exception {
  ApiException(this.message, this.statusCode);
  final String message;
  final int statusCode;
  @override
  String toString() => message;
}

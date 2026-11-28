import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:industrix/core/api/api_client.dart';
import 'package:industrix/core/storage/token_store.dart';

const _json = {'content-type': 'application/json; charset=utf-8'};

void main() {
  test('base URL normalization adds /api/v1 and trims slashes', () async {
    final store = MemoryTokenStore();
    final api = ApiClient(client: MockClient((_) async => http.Response('{}', 200)), store: store);
    await api.setBaseUrl('https://api.example.org/');
    expect(await api.resolveBaseUrl(), 'https://api.example.org/api/v1');
    await api.setBaseUrl('https://api.example.org/api/v1/');
    expect(await api.resolveBaseUrl(), 'https://api.example.org/api/v1');
  });

  test('saved override wins over the compiled-in URL', () async {
    final store = MemoryTokenStore({'ix_api_base': 'https://real-server.test/api/v1'});
    final api = ApiClient(client: MockClient((_) async => http.Response('{}', 200)), store: store);
    expect(await api.resolveBaseUrl(), 'https://real-server.test/api/v1');
  });

  test('placeholder detection flags example hosts', () {
    expect(ApiClient.isPlaceholder('https://api.industrix.example/api/v1'), isTrue);
    expect(ApiClient.isPlaceholder('https://api.myfactory.com/api/v1'), isFalse);
  });

  test('tokens are read from the store and sent as a Bearer header', () async {
    late http.Request seen;
    final api = ApiClient(
      store: MemoryTokenStore({'ix_token': 'jwt-123', 'ix_api_base': 'https://s.test'}),
      client: MockClient((req) async {
        seen = req as http.Request;
        return http.Response(jsonEncode({'data': {'ok': true}}), 200, headers: _json);
      }),
    );
    await api.get('/me');
    expect(seen.url.toString(), 'https://s.test/api/v1/me');
    expect(seen.headers['Authorization'], 'Bearer jwt-123');
  });

  test('401 triggers one refresh and replays the original request', () async {
    var calls = 0;
    final store = MemoryTokenStore({'ix_token': 'expired', 'ix_refresh': 'refresh-1', 'ix_api_base': 'https://s.test'});
    final api = ApiClient(
      store: store,
      client: MockClient((req) async {
        if (req.url.path.endsWith('/auth/refresh')) {
          return http.Response(
            jsonEncode({'data': {'accessToken': 'fresh', 'refreshToken': 'refresh-2'}}),
            200,
            headers: _json,
          );
        }
        calls++;
        final auth = req.headers['Authorization'];
        if (auth == 'Bearer fresh') {
          return http.Response(jsonEncode({'data': {'user': 'ok'}}), 200, headers: _json);
        }
        return http.Response(jsonEncode({'error': {'message': 'expired'}}), 401, headers: _json);
      }),
    );
    final data = await api.get('/me');
    expect((data as Map)['user'], 'ok');
    expect(calls, 2);
    expect(await store.read('ix_token'), 'fresh');
    expect(await store.read('ix_refresh'), 'refresh-2');
  });

  test('API errors surface status + message', () async {
    final api = ApiClient(
      store: MemoryTokenStore({'ix_api_base': 'https://s.test'}),
      client: MockClient((_) async =>
          http.Response(jsonEncode({'error': {'code': 'FORBIDDEN', 'message': 'Forbidden'}}), 403, headers: _json)),
    );
    await expectLater(
      api.get('/admin/users'),
      throwsA(isA<ApiException>().having((e) => e.statusCode, 'status', 403)),
    );
  });

  test('Arabic payloads decode as UTF-8', () async {
    final api = ApiClient(
      store: MemoryTokenStore({'ix_api_base': 'https://s.test'}),
      client: MockClient((_) async => http.Response.bytes(
            utf8.encode(jsonEncode({'data': {'name_ar': 'مضخة طرد مركزي'}})),
            200,
            headers: _json,
          )),
    );
    final data = await api.get('/products/1') as Map<String, dynamic>;
    expect(data['name_ar'], 'مضخة طرد مركزي');
  });

  test('ping() reports reachability without throwing', () async {
    final okApi = ApiClient(
      store: MemoryTokenStore({'ix_api_base': 'https://s.test'}),
      client: MockClient((_) async => http.Response(jsonEncode({'data': {'status': 'ok'}}), 200, headers: _json)),
    );
    expect(await okApi.ping(), isTrue);
    final downApi = ApiClient(
      store: MemoryTokenStore({'ix_api_base': 'https://s.test'}),
      client: MockClient((_) async => throw http.ClientException('offline')),
    );
    expect(await downApi.ping(), isFalse);
  });
}

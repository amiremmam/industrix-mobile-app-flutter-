import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:industrix/app.dart';
import 'package:industrix/core/api/api_client.dart';
import 'package:industrix/core/storage/token_store.dart';
import 'package:industrix/core/api/repositories.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Mocked API — widget tests never touch a real network or database.
const _json = {'content-type': 'application/json; charset=utf-8'};

MockClient _mock({int loginStatus = 200}) {
  return MockClient((req) async {
    final path = req.url.path;
    if (path.endsWith('/auth/login')) {
      if (loginStatus != 200) {
        return http.Response(jsonEncode({'error': {'code': 'UNAUTHORIZED', 'message': 'Invalid credentials'}}), 401, headers: _json);
      }
      return http.Response(jsonEncode({
        'data': {
          'user': {'id': 1, 'full_name': 'Tester', 'email': 't@x.local'},
          'accessToken': 'access',
          'refreshToken': 'refresh',
        }
      }), 200, headers: _json);
    }
    if (path.endsWith('/me')) {
      return http.Response(jsonEncode({
        'data': {'id': 1, 'full_name': 'Tester', 'email': 't@x.local', 'roles': ['buyer'], 'companies': []}
      }), 200, headers: _json);
    }
    if (path.endsWith('/products')) {
      return http.Response(jsonEncode({
        'data': [
          {'id': 1, 'sku': 'IND-1', 'name_ar': 'مضخة', 'name_en': 'Pump'},
          {'id': 2, 'sku': 'IND-2', 'name_ar': 'محرك', 'name_en': 'Motor'},
        ],
        'page': 1, 'limit': 20, 'total': 2
      }), 200, headers: _json);
    }
    if (path.endsWith('/rfqs') || path.endsWith('/orders') || path.endsWith('/companies')) {
      return http.Response(jsonEncode({'data': [], 'page': 1, 'limit': 20, 'total': 0}), 200, headers: _json);
    }
    return http.Response(jsonEncode({'data': {}}), 200, headers: _json);
  });
}

List<String> _visibleTexts(WidgetTester tester) => tester
    .widgetList<Text>(find.byType(Text))
    .map((t) => t.data ?? t.textSpan?.toPlainText() ?? '')
    .where((t) => t.isNotEmpty)
    .toList();

void main() {
  setUp(() => SharedPreferences.setMockInitialValues({}));

  testWidgets('shows login screen when no token is stored', (tester) async {
    await tester.pumpWidget(IndustrixApp(api: ApiClient(client: _mock(), store: MemoryTokenStore())));
    await tester.pumpAndSettle();
    expect(find.byType(TextFormField), findsNWidgets(2));
    expect(find.text('INDUSTRIX'), findsNothing); // app bar only appears when signed in
  });

  testWidgets('successful login reveals catalog with API data', (tester) async {
    await tester.pumpWidget(IndustrixApp(api: ApiClient(client: _mock(), store: MemoryTokenStore())));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextFormField).first, 'factory@demo.local');
    await tester.enterText(find.byType(TextFormField).last, 'Factory123!');
    await tester.tap(find.byType(ElevatedButton));
    await tester.pumpAndSettle();
    // Signed-in shell: 4 destinations + product list from the API
    expect(find.byType(NavigationBar), findsOneWidget);
    expect(find.text('مضخة'), findsOneWidget, reason: 'visible: ${_visibleTexts(tester)}');
    expect(find.text('محرك'), findsOneWidget, reason: 'visible: ${_visibleTexts(tester)}');
  });

  testWidgets('invalid credentials keep the user on the login screen', (tester) async {
    await tester.pumpWidget(IndustrixApp(api: ApiClient(client: _mock(loginStatus: 401), store: MemoryTokenStore())));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextFormField).first, 'bad@x.local');
    await tester.enterText(find.byType(TextFormField).last, 'WrongPass1');
    await tester.tap(find.byType(ElevatedButton));
    await tester.pumpAndSettle();
    expect(find.byType(NavigationBar), findsNothing);
    expect(find.text('بيانات الدخول غير صحيحة'), findsOneWidget);
  });

  testWidgets('Stored token skips login and shows the shell', (tester) async {
    await tester.pumpWidget(IndustrixApp(
      api: ApiClient(
        client: _mock(),
        store: MemoryTokenStore({'ix_token': 'access', 'ix_refresh': 'refresh'}),
      ),
    ));
    await tester.pumpAndSettle();
    expect(find.byType(NavigationBar), findsOneWidget);
    expect(find.text('مضخة'), findsOneWidget, reason: 'visible: ${_visibleTexts(tester)}');
  });

  test('Paged parses list envelopes and tolerates partial payloads', () {
    final p = Paged.from({'data': [1, 2], 'page': 2, 'limit': 10, 'total': 42});
    expect(p.items.length, 2);
    expect(p.page, 2);
    expect(p.total, 42);
    final empty = Paged.from(null);
    expect(empty.items, isEmpty);
    expect(empty.total, 0);
  });
}

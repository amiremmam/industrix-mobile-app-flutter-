import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:industrix/core/api/api_client.dart';
import 'package:industrix/core/storage/token_store.dart';
import 'package:industrix/features/catalog/catalog_screen.dart';

void main() {
  testWidgets('catalog pages forward and back and search resets page', (tester) async {
    final requests = <Uri>[];
    final client = MockClient((request) async {
      requests.add(request.url);
      final page = int.parse(request.url.queryParameters['page']!);
      final q = request.url.queryParameters['q'];
      return http.Response(jsonEncode({'data': [
        {'id': page, 'name_en': 'Result $page', 'name_ar': 'نتيجة $page', 'sku': 'SKU-$page'}
      ], 'page': page, 'limit': 20, 'total': q == null ? 40 : 1}), 200,
        headers: {'content-type': 'application/json'});
    });
    final api = ApiClient(client: client, store: MemoryTokenStore());
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: CatalogScreen(api: api))));
    await tester.pumpAndSettle();
    expect(find.text('Result 1'), findsOneWidget);
    await tester.tap(find.text('Next')); await tester.pumpAndSettle();
    expect(find.text('Result 2'), findsOneWidget);
    expect(requests.last.queryParameters['page'], '2');
    await tester.tap(find.text('Previous')); await tester.pumpAndSettle();
    expect(find.text('Result 1'), findsOneWidget);
    await tester.tap(find.text('Next')); await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'CT17X101X1');
    await tester.testTextInput.receiveAction(TextInputAction.search);
    await tester.pumpAndSettle();
    expect(requests.last.queryParameters['page'], '1');
    expect(requests.last.queryParameters['q'], 'CT17X101X1');
    expect(find.text('Next'), findsNothing);
    await tester.pumpWidget(const SizedBox.shrink());
    client.close();
  });
}

import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:industrix/core/api/api_client.dart';
import 'package:industrix/core/storage/token_store.dart';
import 'package:industrix/features/interests/interests_sheet.dart';

void main() {
  testWidgets('owner edits categories, areas and capacity without clearing other fields', (tester) async {
    Map<String, dynamic>? saved;
    final client = MockClient((req) async {
      Object data;
      if (req.url.path.endsWith('/companies/42/interests')) {
        if (req.method == 'PATCH') saved = jsonDecode(req.body) as Map<String, dynamic>;
        data = {'snapshot': 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'profile': {'accepting_requests': 1, 'availability': 'available', 'min_qty': 2, 'max_qty': 10, 'monthly_capacity': null, 'lead_days': 3},
          'taxonomy_detail': [{'taxonomy_node_id': 1, 'is_primary': 1, 'name_en': 'Old', 'name_ar': 'قديم'}],
          'governorates': [{'governorate_id': 1, 'name_en': 'Cairo', 'name_ar': 'القاهرة'}]};
      } else if (req.url.path.endsWith('/taxonomy/nodes')) {
        data = [{'id': 2, 'name_en': 'Pumps', 'name_ar': 'مضخات'}];
      } else if (req.url.path.endsWith('/geo/governorates')) {
        data = [{'id': 1, 'name_en': 'Cairo', 'name_ar': 'القاهرة'}, {'id': 2, 'name_en': 'Giza', 'name_ar': 'الجيزة'}];
      } else { fail('unexpected ${req.url}'); }
      return http.Response(jsonEncode({'data': data}), 200, headers: {'content-type': 'application/json'});
    });
    final api = ApiClient(client: client, store: MemoryTokenStore());
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: InterestsSheet(api: api, companyId: 42, canEdit: true))));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Edit categories'));
    await tester.tap(find.text('Edit categories'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).last, 'Pump');
    await tester.tap(find.text('Search'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Pumps'));
    await tester.tap(find.text('Save').last);
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Edit service areas'));
    await tester.tap(find.text('Edit service areas'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Giza'));
    await tester.tap(find.text('Save').last);
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.widgetWithText(TextField, 'Monthly capacity'), 180, scrollable: find.byType(Scrollable).first);
    await tester.enterText(find.widgetWithText(TextField, 'Monthly capacity'), '40');
    await tester.scrollUntilVisible(find.text('Save'), 180, scrollable: find.byType(Scrollable).first);
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(saved, {'expected_snapshot': 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'accepting_requests': true, 'availability': 'available', 'monthly_capacity': 40,
      'taxonomy_node_ids': [1, 2], 'primary_node_id': 1, 'governorate_ids': [1, 2]});
  });
  testWidgets('member cannot edit and invalid ranges never submit', (tester) async {
    var writes = 0;
    final client = MockClient((req) async {
      if (req.method == 'PATCH') writes++;
      return http.Response(jsonEncode({'data': {
        'snapshot': 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'profile': {'accepting_requests': 1, 'availability': 'available', 'min_qty': 2, 'max_qty': 10},
        'taxonomy_detail': [], 'governorates': [],
      }}), 200, headers: {'content-type': 'application/json'});
    });
    final api = ApiClient(client: client, store: MemoryTokenStore());
    Widget sheet(bool canEdit) => MaterialApp(home: Scaffold(body: InterestsSheet(
      key: ValueKey(canEdit), api: api, companyId: 42, canEdit: canEdit)));
    await tester.pumpWidget(sheet(false));
    await tester.pumpAndSettle();
    expect(find.text('Edit categories'), findsNothing);
    expect(find.text('Only the owner can edit interests'), findsOneWidget);
    await tester.pumpWidget(sheet(true));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.widgetWithText(TextField, 'Minimum quantity'), 180,
      scrollable: find.byType(Scrollable).first);
    await tester.enterText(find.widgetWithText(TextField, 'Minimum quantity'), '20');
    await tester.scrollUntilVisible(find.text('Save'), 180, scrollable: find.byType(Scrollable).first);
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(writes, 0);
    expect(find.textContaining('minimum no greater than maximum'), findsOneWidget);
  });

  testWidgets('stale edit requires explicit reload and keeps the local draft', (tester) async {
    var writes = 0;
    final client = MockClient((req) async {
      if (req.method == 'PATCH') {
        writes++;
        return http.Response(jsonEncode({'error': {'code': 'INTERESTS_STALE', 'message': 'changed'}}), 409,
          headers: {'content-type': 'application/json'});
      }
      return http.Response(jsonEncode({'data': {
        'snapshot': 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'profile': {'accepting_requests': 1, 'availability': 'available', 'min_qty': 2, 'max_qty': 10},
        'taxonomy_detail': [], 'governorates': [],
      }}), 200, headers: {'content-type': 'application/json'});
    });
    final api = ApiClient(client: client, store: MemoryTokenStore());
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: InterestsSheet(api: api, companyId: 42, canEdit: true))));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.widgetWithText(TextField, 'Minimum quantity'), 180, scrollable: find.byType(Scrollable).first);
    await tester.enterText(find.widgetWithText(TextField, 'Minimum quantity'), '3');
    await tester.scrollUntilVisible(find.text('Save'), 180, scrollable: find.byType(Scrollable).first);
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(writes, 1);
    await tester.scrollUntilVisible(find.widgetWithText(TextField, 'Minimum quantity'), -180, scrollable: find.byType(Scrollable).first);
    expect(tester.widget<TextField>(find.widgetWithText(TextField, 'Minimum quantity')).controller!.text, '3');
    await tester.scrollUntilVisible(find.text('Save'), 180, scrollable: find.byType(Scrollable).first);
    expect(tester.widget<ElevatedButton>(find.widgetWithText(ElevatedButton, 'Save')).onPressed, isNull);
    await tester.scrollUntilVisible(find.text('Reload and discard local changes'), -180, scrollable: find.byType(Scrollable).first);
    await tester.tap(find.text('Reload and discard local changes'));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(find.widgetWithText(TextField, 'Minimum quantity'), 180, scrollable: find.byType(Scrollable).first);
    expect(tester.widget<TextField>(find.widgetWithText(TextField, 'Minimum quantity')).controller!.text, '2');
  });

}

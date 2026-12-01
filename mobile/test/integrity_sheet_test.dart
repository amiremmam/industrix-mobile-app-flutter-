import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:industrix/core/api/api_client.dart';
import 'package:industrix/core/storage/token_store.dart';
import 'package:industrix/features/moderation/integrity_sheet.dart';

void main() {
  testWidgets('integrity observations are advisory and null means no data', (tester) async {
    final calls = <String>[];
    final client = MockClient((req) async {
      calls.add(req.url.path);
      return http.Response(jsonEncode({'data': {
        'account': {'name_ar': 'شركة', 'age_days': 0, 'completed_orders': 0, 'members': 1,
          'verified_members': 0, 'documents_on_file': 0, 'paperwork_complete': false,
          'disputes_opened': 0, 'flags': ['no_verified_member']},
        'ratings': {'ratings_total': 0, 'ratings_hidden': 0, 'distinct_authors': 0,
          'authors_with_multiple_ratings': 0, 'mutual_pairs': 0, 'one_star_share': null, 'flags': []},
      }}), 200, headers: {'content-type': 'application/json'});
    });
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: IntegritySheet(
      api: ApiClient(client: client, store: MemoryTokenStore()),
    ))));
    await tester.enterText(find.byType(TextField), '42');
    await tester.testTextInput.hide();
    await tester.tap(find.text('Show signals'));
    await tester.pumpAndSettle();
    final error = tester.takeException();
    if (error != null) throw StateError('Integrity lookup failed: $error');
    expect(calls, ['/api/v1/admin/integrity/companies/42']);
    expect(find.textContaining('not proof of fraud'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('One-star share: No data'), 160, scrollable: find.byType(Scrollable).first);
    expect(find.text('One-star share: No data'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('• No email-verified member'), 160, scrollable: find.byType(Scrollable).first);
    expect(find.text('• No email-verified member'), findsOneWidget);
  });
}

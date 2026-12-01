import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:industrix/core/api/api_client.dart';
import 'package:industrix/core/storage/token_store.dart';
import 'package:industrix/features/disputes/disputes_sheet.dart';
import 'package:industrix/features/disputes/pending_evidence.dart';

http.Response reply(Object data, [int status = 200]) => http.Response(jsonEncode(data), status,
    headers: {'content-type': 'application/json'});

void main() {
  testWidgets('pending attachment survives closing the detail and retries without reupload', (tester) async {
    var attempts = 0;
    var userId = 1;
    final client = MockClient((req) async {
      if (req.url.path.endsWith('/me')) return reply({'data': {'id': userId}});
      if (req.url.path.endsWith('/orders/12/disputes')) return reply({'data': [{'id': 7, 'reason': 'Late', 'status': 'open'}]});
      if (req.url.path.endsWith('/disputes/7') && req.method == 'GET') return reply({'data': {'reason': 'Late', 'status': 'open', 'evidence': []}});
      if (req.url.path.endsWith('/disputes/7/evidence') && req.method == 'POST') {
        attempts++;
        expect(jsonDecode(req.body), {'kind': 'file', 'file_id': 42});
        return attempts == 1 ? reply({'error': {'message': 'temporary'}}, 503) : reply({'data': {'id': 4}}, 201);
      }
      fail('unexpected upload or request: ${req.url.path}');
    });
    final api = ApiClient(client: client, store: MemoryTokenStore());
    final pending = PendingEvidenceStore(api);
    final key = await pending.keyFor(7);
    await pending.save(key, 42, 'invoice.pdf');
    userId = 2;
    expect(await pending.load(await pending.keyFor(7)), isNull, reason: 'another account cannot inherit the pending ID');
    userId = 1;
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: DisputesSheet(api: api, orderId: 12))));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Late').first);
    await tester.pumpAndSettle();
    expect(find.text('invoice.pdf'), findsOneWidget);
    await tester.ensureVisible(find.text('Retry attaching uploaded file'));
    await tester.tap(find.text('Retry attaching uploaded file'));
    await tester.pumpAndSettle();
    expect(await pending.load(key), isNotNull);
    Navigator.of(tester.element(find.text('invoice.pdf'))).pop();
    await tester.pumpAndSettle();
    await tester.tap(find.text('Late').first);
    await tester.pumpAndSettle();
    expect(find.text('invoice.pdf'), findsOneWidget);
    await tester.ensureVisible(find.text('Retry attaching uploaded file'));
    await tester.tap(find.text('Retry attaching uploaded file'));
    await tester.pumpAndSettle();
    expect(attempts, 2);
    expect(await pending.load(key), isNull);
    expect(find.text('invoice.pdf'), findsNothing);
  });
}

import 'dart:async';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:industrix/core/api/api_client.dart';
import 'package:industrix/core/storage/token_store.dart';
import 'package:industrix/features/moderation/moderation_queue_sheet.dart';
import 'package:industrix/features/moderation/report_dialog.dart';

const base = String.fromEnvironment('LIVE_API_BASE');

Future<void> waitUntil(WidgetTester tester, bool Function() condition, String stage) async {
  for (var i = 0; i < 100; i++) {
    await tester.pump(const Duration(milliseconds: 50));
    if (condition()) return;
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 100)));
  }
  fail('Timed out waiting for live UI state: $stage');
}

void main() {
  testWidgets('real server: user reports product and admin archives it through Flutter', (tester) async {
    expect(base, isNotEmpty, reason: 'This test needs a disposable backend');
    HttpOverrides.global = null; // flutter_test normally blocks external HTTP.
    final userStore = MemoryTokenStore({ApiClient.baseUrlKey: base});
    final adminStore = MemoryTokenStore({ApiClient.baseUrlKey: base});
    final userHttp = http.Client();
    final adminHttp = http.Client();
    addTearDown(() { userHttp.close(); adminHttp.close(); });
    final user = ApiClient(client: userHttp, store: userStore);
    final admin = ApiClient(client: adminHttp, store: adminStore);
    late int productId;
    await tester.runAsync(() async {
      final loginUser = await user.post('/auth/login', {'identifier': 'factory@demo.local', 'password': 'Factory123!'}) as Map<String, dynamic>;
      await userStore.write(ApiClient.tokenKey, loginUser['accessToken'] as String);
      final loginAdmin = await admin.post('/auth/login', {'identifier': 'admin@industrix.local', 'password': 'Admin123!'}) as Map<String, dynamic>;
      await adminStore.write(ApiClient.tokenKey, loginAdmin['accessToken'] as String);
      await admin.patch('/admin/feature-flags/moderation.enabled', {'enabled': true});
      final products = await user.getEnvelope('/products?q=CI-MODERATION-LIVE');
      productId = ((products['data'] as List).single['id'] as num).toInt();
      try {
        await user.get('/admin/reports');
        fail('non-moderator should be denied');
      } on ApiException catch (e) { expect(e.statusCode, 403); }
    });

    await tester.pumpWidget(MaterialApp(home: Scaffold(body: Builder(builder: (context) => TextButton(
      onPressed: () => showDialog<void>(context: context, builder: (_) => ReportDialog(
        api: user, targetKind: 'product', targetId: productId)), child: const Text('Open report'))))));
    await tester.tap(find.text('Open report'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'Misleading live listing');
    await tester.tap(find.widgetWithText(ElevatedButton, 'Report product'));
    await waitUntil(tester, () => find.byType(AlertDialog).evaluate().isEmpty, 'submit report');

    late int reportId;
    await tester.runAsync(() async {
      final queue = await admin.getEnvelope('/admin/reports?status=open');
      final report = (queue['data'] as List).singleWhere((item) => item['reason'] == 'Misleading live listing');
      reportId = (report['id'] as num).toInt();
    });
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: ModerationQueueSheet(api: admin, canReviewProducts: true))));
    await waitUntil(tester, () => find.byKey(ValueKey('report-$reportId')).evaluate().isNotEmpty, 'queue');
    await tester.tap(find.byKey(ValueKey('report-$reportId')));
    await waitUntil(tester, () => find.text('Live test product').evaluate().isNotEmpty, 'report detail');
    await tester.scrollUntilVisible(find.text('Archive product and resolve report'), 160, scrollable: find.byType(Scrollable).last);
    await tester.tap(find.text('Archive product and resolve report'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).last, 'Listing verified misleading');
    await tester.tap(find.text('Confirm decision'));
    await waitUntil(tester, () => find.text('Report status: Resolved').evaluate().isNotEmpty, 'archive');
    await tester.runAsync(() async {
      final detail = await admin.get('/reports/$reportId') as Map<String, dynamic>;
      expect((detail['report'] as Map)['status'], 'resolved');
      expect((detail['target'] as Map)['status'], 'inactive');
      try {
        await user.get('/products/$productId');
        fail('archived product must not be public');
      } on ApiException catch (e) { expect(e.statusCode, 404); }
    });
    userHttp.close();
    adminHttp.close();
    await tester.pump();
  });
}

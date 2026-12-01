import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:industrix/core/api/api_client.dart';
import 'package:industrix/core/storage/token_store.dart';
import 'package:industrix/features/moderation/moderation_queue_sheet.dart';
import 'package:industrix/features/moderation/report_dialog.dart';
import 'package:industrix/features/ratings/company_ratings_sheet.dart';
import 'package:industrix/features/disputes/disputes_sheet.dart';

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
  testWidgets('real server: rating report, hide, restore, and dispute evidence', (tester) async {
    HttpOverrides.global = null;
    final fixture = jsonDecode(File(const String.fromEnvironment('LIVE_FIXTURE_FILE')).readAsStringSync()) as Map<String, dynamic>;
    final userStore = MemoryTokenStore({ApiClient.baseUrlKey: base});
    final adminStore = MemoryTokenStore({ApiClient.baseUrlKey: base});
    final supplierStore = MemoryTokenStore({ApiClient.baseUrlKey: base});
    final userHttp = http.Client(), adminHttp = http.Client(), supplierHttp = http.Client();
    addTearDown(() { userHttp.close(); adminHttp.close(); supplierHttp.close(); });
    final user = ApiClient(client: userHttp, store: userStore);
    final admin = ApiClient(client: adminHttp, store: adminStore);
    final supplier = ApiClient(client: supplierHttp, store: supplierStore);
    final supplierId = (fixture['supplierId'] as num).toInt();
    final completedOrder = (fixture['completedOrder'] as num).toInt();
    final disputeOrder = (fixture['disputeOrder'] as num).toInt();
    late int ratingId;
    await tester.runAsync(() async {
      for (final entry in [
        (user, userStore, 'factory@demo.local', 'Factory123!'),
        (admin, adminStore, 'admin@industrix.local', 'Admin123!'),
        (supplier, supplierStore, 'supplier@demo.local', 'Supplier123!'),
      ]) {
        final login = await entry.$1.post('/auth/login', {'identifier': entry.$3, 'password': entry.$4}) as Map<String, dynamic>;
        await entry.$2.write(ApiClient.tokenKey, login['accessToken'] as String);
      }
      await admin.patch('/admin/feature-flags/moderation.enabled', {'enabled': true});
      final rating = await user.post('/orders/$completedOrder/rating', {'rating': 2, 'comment': 'Live review content'}) as Map<String, dynamic>;
      ratingId = (rating['id'] as num).toInt();
    });
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: CompanyRatingsSheet(api: user, companyId: supplierId))));
    await waitUntil(tester, () => find.text('Live review content').evaluate().isNotEmpty, 'rating listing');
    await tester.tap(find.byTooltip('Report rating'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'Live review report');
    await tester.tap(find.widgetWithText(ElevatedButton, 'Report rating'));
    await waitUntil(tester, () => find.byType(AlertDialog).evaluate().isEmpty, 'rating report');
    late int reportId;
    await tester.runAsync(() async {
      final queue = await admin.getEnvelope('/admin/reports?status=open');
      final report = (queue['data'] as List).singleWhere((item) => item['reason'] == 'Live review report');
      reportId = (report['id'] as num).toInt();
    });
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: ModerationQueueSheet(api: admin, canReviewProducts: true))));
    await waitUntil(tester, () => find.byKey(ValueKey('report-$reportId')).evaluate().isNotEmpty, 'rating queue');
    await tester.tap(find.byKey(ValueKey('report-$reportId')));
    await waitUntil(tester, () => find.text('Rating visible').evaluate().isNotEmpty, 'rating report detail');
    await tester.scrollUntilVisible(find.text('Hide rating'), 150, scrollable: find.byType(Scrollable).last);
    await tester.tap(find.text('Hide rating'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).last, 'Moderation reason');
    await tester.tap(find.text('Confirm decision'));
    await waitUntil(tester, () => find.text('Rating hidden').evaluate().isNotEmpty, 'hidden rating');
    await tester.runAsync(() async {
      final ratings = await user.get('/companies/$supplierId/ratings') as Map<String, dynamic>;
      expect((ratings['ratings'] as List).any((r) => r['id'] == ratingId), isFalse);
      final report = await admin.get('/reports/$reportId') as Map<String, dynamic>;
      expect((report['target'] as Map)['id'], ratingId, reason: 'hidden rating remains in the database');
    });
    await tester.scrollUntilVisible(find.widgetWithText(OutlinedButton, 'Restore rating'), 150, scrollable: find.byType(Scrollable).last);
    await tester.tap(find.widgetWithText(OutlinedButton, 'Restore rating'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).last, 'Reviewed and restored');
    await tester.tap(find.text('Confirm decision'));
    await waitUntil(tester, () => find.text('Rating visible').evaluate().isNotEmpty, 'restored rating');
    await tester.runAsync(() async {
      final ratings = await user.get('/companies/$supplierId/ratings') as Map<String, dynamic>;
      expect((ratings['ratings'] as List).any((r) => r['id'] == ratingId), isTrue);
    });

    // Close the nested moderator sheet before replacing the app under test.
    Navigator.of(tester.element(find.text('Rating visible'))).pop();
    await tester.pumpAndSettle();
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: DisputesSheet(api: user, orderId: disputeOrder))));
    await waitUntil(tester, () => find.text('Open dispute').evaluate().isNotEmpty, 'disputes');
    await tester.enterText(find.widgetWithText(TextField, 'Dispute reason'), 'Live delivery issue');
    await tester.ensureVisible(find.text('Open dispute'));
    await tester.tap(find.text('Open dispute'));
    await waitUntil(tester, () => find.text('Live delivery issue').evaluate().isNotEmpty, 'opened dispute');
    final tiles = find.widgetWithText(ListTile, 'Live delivery issue');
    await waitUntil(tester, () => tiles.evaluate().isNotEmpty, 'dispute list');
    await tester.tap(tiles);
    await waitUntil(tester, () => find.text('Add evidence').evaluate().isNotEmpty, 'dispute detail');
    await tester.ensureVisible(find.widgetWithText(TextField, 'Evidence note'));
    await tester.enterText(find.widgetWithText(TextField, 'Evidence note'), 'Delivery arrived damaged');
    await tester.ensureVisible(find.text('Add evidence'));
    await tester.tap(find.text('Add evidence'));
    await waitUntil(tester, () => find.widgetWithText(ListTile, 'Delivery arrived damaged').evaluate().isNotEmpty, 'dispute evidence');
    await tester.runAsync(() async {
      final disputes = await user.get('/orders/$disputeOrder/disputes') as List;
      final disputeId = (disputes.single['id'] as num).toInt();
      final dispute = await user.get('/disputes/$disputeId') as Map<String, dynamic>;
      expect((dispute['evidence'] as List).single['note'], 'Delivery arrived damaged');
      try { await supplier.get('/disputes/$disputeId'); fail('counterparty must not view dispute detail'); }
      on ApiException catch (e) { expect(e.statusCode, 404); }
      await admin.patch('/disputes/$disputeId/status', {'status': 'resolved', 'resolution': 'Reviewed by administrator'});
      final resolved = await user.get('/disputes/$disputeId') as Map<String, dynamic>;
      expect(resolved['status'], 'resolved');
    });
    userHttp.close(); adminHttp.close(); supplierHttp.close();
    await tester.pump();
  });

}

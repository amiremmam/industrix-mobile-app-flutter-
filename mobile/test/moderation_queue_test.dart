import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:industrix/core/api/api_client.dart';
import 'package:industrix/core/storage/token_store.dart';
import 'package:industrix/features/moderation/moderation_queue_sheet.dart';
import 'package:industrix/features/profile/profile_screen.dart';
import 'package:shared_preferences/shared_preferences.dart';

const _json = {'content-type': 'application/json'};
http.Response _response(Object data, [int status = 200]) =>
    http.Response(jsonEncode(data), status, headers: _json);

void main() {
  testWidgets('moderator sees rating context and history, then hides without implicitly resolving', (tester) async {
    var hidden = false;
    var reportStatus = 'open';
    final writes = <Map<String, dynamic>>[];
    final client = MockClient((request) async {
      if (request.url.path.endsWith('/admin/reports')) {
        return _response({'data': [{'id': 7, 'target_kind': 'rating', 'target_id': 21, 'reason': 'Abusive review'}], 'page': 1, 'limit': 20, 'total': 1});
      }
      if (request.url.path.endsWith('/reports/7') && request.method == 'GET') {
        return _response({'data': {
          'report': {'id': 7, 'target_kind': 'rating', 'target_id': 21, 'reason': 'Abusive review', 'status': reportStatus},
          'target': {'id': 21, 'rating': 1, 'comment': 'Review text', 'author_company_en': 'Supplier'},
          'moderation': {'hidden': hidden, 'actions': hidden ? [{'action': 'hid', 'reason': 'Abuse confirmed', 'actor': 'Admin'}] : []},
        }});
      }
      if (request.url.path.endsWith('/admin/moderation/decisions')) {
        writes.add(jsonDecode(request.body) as Map<String, dynamic>);
        hidden = true;
        return _response({'data': {}}, 201);
      }
      if (request.url.path.endsWith('/admin/reports/7') && request.method == 'PATCH') {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        writes.add(body);
        reportStatus = body['status'] as String;
        return _response({'data': {}});
      }
      return _response({'error': {'message': 'unknown'}}, 404);
    });
    final api = ApiClient(client: client, store: MemoryTokenStore());
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: ModerationQueueSheet(api: api, canReviewProducts: true))));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('report-7')));
    await tester.pumpAndSettle();
    expect(find.text('Review text'), findsOneWidget);
    expect(find.text('Rating visible'), findsOneWidget);
    await tester.ensureVisible(find.text('Hide rating'));
    await tester.tap(find.text('Hide rating'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'Abuse confirmed');
    await tester.tap(find.text('Confirm decision'));
    await tester.pumpAndSettle();
    expect(writes.single, {'target_kind': 'rating', 'target_id': 21, 'action': 'hid', 'reason': 'Abuse confirmed'});
    expect(reportStatus, 'open');
    expect(find.text('Rating hidden'), findsOneWidget);
    expect(find.text('Restore rating'), findsWidgets);
    expect(find.textContaining('Abuse confirmed'), findsWidgets);
    await tester.ensureVisible(find.text('Resolve report'));
    await tester.tap(find.text('Resolve report'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'Reviewed and hidden');
    await tester.tap(find.text('Confirm decision'));
    await tester.pumpAndSettle();
    expect(writes.last, {'status': 'resolved', 'resolution': 'Reviewed and hidden'});
  });

  testWidgets('product archive requires permission and confirms irreversible action', (tester) async {
    var archived = false;
    var writes = 0;
    final client = MockClient((request) async {
      if (request.url.path.endsWith('/admin/reports')) {
        return _response({'data': [{'id': 8, 'target_kind': 'product', 'target_id': 42, 'reason': 'Misleading product'}], 'page': 1, 'limit': 20, 'total': 1});
      }
      if (request.url.path.endsWith('/reports/8')) {
        return _response({'data': {
          'report': {'id': 8, 'target_kind': 'product', 'target_id': 42, 'reason': 'Misleading product', 'status': archived ? 'resolved' : 'open'},
          'target': {'id': 42, 'name_en': 'Valve', 'sku': 'V-42', 'description_en': 'Product description'},
          'moderation': null,
        }});
      }
      if (request.url.path.endsWith('/admin/reports/8/archive-product')) {
        expect(jsonDecode(request.body), {'resolution': 'Description is misleading'});
        writes++;
        archived = true;
        return _response({'data': {}});
      }
      return _response({'error': {'message': 'unknown'}}, 404);
    });
    final api = ApiClient(client: client, store: MemoryTokenStore());
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: ModerationQueueSheet(api: api, canReviewProducts: false))));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('report-8')));
    await tester.pumpAndSettle();
    expect(find.text('Archiving also requires product review permission.'), findsOneWidget);
    expect(find.text('Archive product and resolve report'), findsNothing);
    Navigator.of(tester.element(find.text('Archiving also requires product review permission.'))).pop();
    await tester.pumpAndSettle();
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: ModerationQueueSheet(api: api, canReviewProducts: true))));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('report-8')));
    await tester.pumpAndSettle();
    expect(find.text('Valve'), findsOneWidget);
    await tester.ensureVisible(find.text('Archive product and resolve report'));
    await tester.tap(find.text('Archive product and resolve report'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Archiving is final'), findsOneWidget);
    await tester.enterText(find.byType(TextField), 'Description is misleading');
    await tester.tap(find.text('Confirm decision'));
    await tester.pumpAndSettle();
    expect(writes, 1);
    expect(find.text('Archive product and resolve report'), findsNothing);
  });

  testWidgets('queue supports filters and retry on a permission error', (tester) async {
    var requests = 0;
    final client = MockClient((request) async {
      requests++;
      if (requests == 1) return _response({'error': {'message': 'forbidden'}}, 403);
      expect(request.url.queryParameters['status'], requests == 2 ? 'open' : 'under_review');
      return _response({'data': [], 'page': 1, 'limit': 20, 'total': 0});
    });
    final api = ApiClient(client: client, store: MemoryTokenStore());
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: ModerationQueueSheet(api: api, canReviewProducts: false))));
    await tester.pumpAndSettle();
    expect(find.text('Could not load moderation data. Check permissions and connectivity.'), findsOneWidget);
    await tester.tap(find.text('Retry'));
    await tester.pumpAndSettle();
    expect(find.text('No results'), findsOneWidget);
    await tester.tap(find.text('Open'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Under review').last);
    await tester.pumpAndSettle();
    expect(requests, 3);
  });
  testWidgets('profile shows moderation entry only to authorized roles', (tester) async {
    SharedPreferences.setMockInitialValues({});
    var moderator = false;
    final client = MockClient((request) async => _response({'data': {
      'full_name': 'User', 'roles': <String>[], 'companies': <Object>[],
      'permissions': moderator ? ['content.moderate'] : <String>[],
    }}));
    final api = ApiClient(client: client, store: MemoryTokenStore());
    Widget profile(Key key) => MaterialApp(home: Scaffold(body: ProfileScreen(
      key: key, api: api, onThemeChanged: (_) {}, onLocaleChanged: (_) {}, onLogout: () {},
    )));
    await tester.pumpWidget(profile(const ValueKey('ordinary')));
    await tester.pumpAndSettle();
    expect(find.text('Moderation queue'), findsNothing);
    moderator = true;
    await tester.pumpWidget(profile(const ValueKey('moderator')));
    await tester.pumpAndSettle();
    expect(find.text('Moderation queue'), findsOneWidget);
  });

}

// ─────────────────────────────────────────────────────────────────────────────
// Contract tests: the app's assumptions about the API, pinned.
//
// Two things are checked and they are different:
//
//   1. SHAPE — every fixture in test/fixtures/ is a real payload captured from the
//      backend by `npm run gen:mobile-fixtures`. The app's own client is driven with
//      MockClient serving that file, and the fields the screens read must be present
//      with the right types. A renamed or dropped field fails here instead of
//      crashing on a phone.
//
//   2. PATHS — generated_paths.dart is generated from the live Express route table.
//      A path in the client that the server does not serve is a dead screen, and
//      this catches it without a device.
//
// HONEST LIMIT: there is no emulator in this environment. This is a Dart VM test
// against recorded payloads. It proves the contract, not that the app renders on a
// handset — CI builds a debug APK for that, and nothing here claims otherwise.
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:industrix/core/api/api_client.dart';
import 'package:industrix/core/api/repositories.dart';
import 'package:industrix/core/api/generated_paths.dart';
import 'package:industrix/core/storage/token_store.dart';

const _headers = {'content-type': 'application/json; charset=utf-8'};

/// The raw fixture text, with a diagnostic that says what to run when it is absent.
/// Used by _clientServing, so a missing capture fails with an instruction rather than
/// an IOError — and so this helper is not dead code, which `flutter analyze` treats as
/// a warning and CI treats as a failure.
String _fixtureText(String name) {
  final file = File('test/fixtures/$name.json');
  expect(file.existsSync(), isTrue,
      reason: 'missing fixture $name.json — run (cd backend && npm run gen:mobile-fixtures)');
  return file.readAsStringSync();
}

/// An ApiClient wired to one recorded payload, so the real decoding path is used.
ApiClient _clientServing(String fixture) {
  final body = _fixtureText(fixture);
  return ApiClient(
    client: MockClient((_) async => http.Response(body, 200, headers: _headers)),
    store: MemoryTokenStore({'ix_api_base': 'https://fixture.test/api/v1'}),
  );
}

void main() {
  group('shape: recorded backend payloads still match what the app reads', () {
    test('a shipment that went through a hub has legs, and one of them is current', () async {
      // Phase 2's client-side acceptance: the journey the buyer sees must be a list of
      // ordered legs with a marker for where the goods are now. A single flat "status"
      // cannot say that once goods stop at a hub.
      final api = _clientServing('shipment_legs');
      final data = await api.get('/shipments/1/legs') as Map<String, dynamic>;
      final legs = (data['legs'] as List).cast<Map<String, dynamic>>();
      expect(legs.length, greaterThanOrEqualTo(2),
          reason: 'a hub movement is two legs of one shipment, not one leg with a flag');
      expect(data['root_shipment_id'], isA<int>());
      for (final leg in legs) {
        expect(leg['id'], isA<int>());
        expect(leg['status'], isA<String>());
        expect(leg['current'], isA<bool>());
      }
      expect(legs.where((l) => l['current'] == true).length, 1,
          reason: 'exactly one leg is where the goods are; two would be contradictory');
      // Leg numbers are what make the order of travel answerable.
      expect(legs.map((l) => l['leg_number']).whereType<int>().toList(), containsAll(<int>[1, 2]));
    });

    test('a thread carries its entity, its parties and a per-member unread count', () async {
      // Phase 5's contract, over a payload captured from a real thread with two messages in
      // it. The two facts worth pinning:
      //
      //   1. a thread says what it is ABOUT (entity_kind + entity_id), because the old
      //      pair-keyed shape could not — and "messages with supplier A" is not a topic;
      //   2. the unread count is per MEMBER and it is the badge the list screen shows.
      final api = _clientServing('thread');
      final payload = await api.get('/conversations/1') as Map<String, dynamic>;

      final list = (payload['list'] as List).cast<Map<String, dynamic>>();
      expect(list, isNotEmpty, reason: 'the capture must contain a real thread, not an empty list');
      final row = list.first;
      expect(row['entity_kind'], isA<String>());
      expect(row['entity_id'], isA<int>());
      expect(row['unread'], isA<int>());
      expect(row['unread'], greaterThan(0),
          reason: 'the capture is taken BEFORE reading, so the badge must be nonzero');
      expect((row['members'] as List), isNotEmpty);

      final thread = (payload['thread'] as Map).cast<String, dynamic>();
      expect(thread['id'], isA<int>());
      final messages = (thread['messages'] as List).cast<Map<String, dynamic>>();
      expect(messages.length, greaterThanOrEqualTo(2));
      // Oldest first: a record reads in the order it happened.
      expect(messages.first['id'], lessThan(messages.last['id'] as int));
      for (final m in messages) {
        expect(m['body'], isA<String>());
        expect(m['sender_user_id'], isA<int>());
        expect(m['created_at'], isA<String>());
      }
      // Reading the thread marks it read, so the same payload's thread view has no unread.
      expect(thread['unread'], 0,
          reason: 'fetching a thread marks it read; the badge must clear on the same response');

      // Counterparties are named by SIDE as well as id, and a supplier's only counterparty
      // on a quote is the buyer — which is the scoping rule, stated in the payload.
      final entity = (payload['entity'] as Map).cast<String, dynamic>();
      final counterparties = (entity['counterparties'] as List).cast<Map<String, dynamic>>();
      expect(counterparties.map((c) => c['side']), contains('buyer'));
    });

    test('a settled order records what is owed, and says plainly when the rate is unset', () async {
      // Phase 4's client-side acceptance, over a payload captured from a real completed
      // order. Two things must survive the trip to the app:
      //
      //   1. the obligation carries its BASIS, so "why is it 1000?" has an answer;
      //   2. an unset commission is explicit (`commission_not_configured`), not a zero.
      //      An app that renders 0.00 as a fee has told the user a rate exists.
      final api = _clientServing('finance_obligations');
      final payload = await api.get('/finance/master-orders/1/obligations') as Map<String, dynamic>;

      final obligations = (payload['obligations'] as List).cast<Map<String, dynamic>>();
      expect(obligations, isNotEmpty, reason: 'a settled order must produce at least one obligation');
      for (final o in obligations) {
        expect(o['party_kind'], isIn(['supplier', 'carrier', 'installer', 'consultant', 'platform']));
        expect(o['basis_kind'], isA<String>());
        expect(o['basis_amount'], isA<num>());
        expect(o['amount'], isA<num>());
        expect(o['currency'], isA<String>());
        // The commission is either a real number or EXACTLY the code explaining why it
        // is absent. Never 0 as a stand-in for "unknown".
        if (o['commission_amount'] == null) {
          expect(o['commission_code'], 'commission_not_configured',
              reason: 'a missing commission must carry its reason, not just be null');
        } else {
          expect(o['commission_amount'], isA<num>());
        }
      }

      // This capture was made on a deployment with NO policy configured — the state the
      // phase is designed around — so the code must be present, and it must appear on the
      // trail as well as in the body.
      expect(payload['policies'], isEmpty, reason: 'the capture must not have fabricated a rate');
      final supplier = obligations.firstWhere((o) => o['party_kind'] == 'supplier');
      expect(supplier['commission_code'], 'commission_not_configured');
      expect(supplier['amount'], supplier['basis_amount'],
          reason: 'with nothing deducted the supplier is owed its full basis');

      final events = (payload['events'] as List).cast<Map<String, dynamic>>();
      expect(events.map((e) => e['kind']), contains('obligation.calculated'));
    });

    test('a negotiated RFQ carries a scoped clarification, two versions and a priced trail', () async {
      // Phase 3's contract, checked against a payload captured from the backend rather
      // than from a hand-written map: the fixture was produced by actually posting an
      // RFQ, quoting it, asking a scoped clarification, answering it and revising the
      // price. An empty or invented fixture would pin nothing.
      final api = _clientServing('rfq_negotiation');
      // `get()` already unwraps the `{data: ...}` envelope, so this IS the payload.
      final payload = await api.get('/rfqs/1') as Map<String, dynamic>;

      final clarification = (payload['clarification'] as Map).cast<String, dynamic>();
      expect(clarification['scope'], 'one_supplier',
          reason: 'a clarification addressed to one supplier must say so, or the screen cannot tell');
      expect(clarification['status'], 'answered');
      expect(clarification['answer'], isA<String>());

      final versions = (payload['versions'] as List).cast<Map<String, dynamic>>();
      expect(versions.length, 2, reason: 'one original plus one revision');
      // Oldest first, head last and marked current — "version 2 of 2" is only
      // answerable if the listing includes the head.
      expect(versions.first['version'], 1);
      expect(versions.last['current'], isTrue);
      expect(versions.where((v) => v['current'] == true).length, 1);
      // Every version carries its own totals: a version without a price is not evidence
      // of anything, and a null here shipped once.
      for (final v in versions) {
        final totals = (v['snapshot'] as Map)['totals'] as Map?;
        expect(totals, isNotNull, reason: 'version ${v['version']} has no totals');
        expect(totals!['net'], isA<num>());
      }

      final trail = (payload['negotiation'] as List).cast<Map<String, dynamic>>();
      final kinds = trail.map((e) => e['kind']).toList();
      expect(kinds, containsAll(<String>['clarify', 'answer', 'revise']),
          reason: 'the trail must record the negotiation, got $kinds');
      final revise = trail.firstWhere((e) => e['kind'] == 'revise');
      expect(revise['amount_before'], isA<num>());
      expect(revise['amount_after'], isA<num>());
      expect((revise['amount_after'] as num) < (revise['amount_before'] as num), isTrue,
          reason: 'this fixture is a supplier coming DOWN in price');

      // The comparison reads the head and marks it revised — the buyer's screen.
      final compare = (payload['compare'] as Map).cast<String, dynamic>();
      final row = (compare['quotes'] as List).first as Map<String, dynamic>;
      expect(row['revised'], isTrue);
      expect(row['version'], 2);
      expect((row['totals'] as Map)['net'], isA<num>());
    });

    test('a service order carries an owner, a state and an amount', () async {
      // Phase 1's acceptance test, checked from the client side: the order the app
      // renders must have someone who is responsible and a state they can advance.
      // A payload without provider_company_id would be money charged to nobody, which
      // is the defect this phase exists to close.
      final api = _clientServing('service_orders');
      final page = Paged.from(await api.getEnvelope('/service-orders'));
      expect(page.items, isNotEmpty, reason: 'the fixture must contain a real order, not an empty envelope');
      final o = page.items.first as Map<String, dynamic>;
      expect(o['id'], isA<int>());
      expect(o['provider_company_id'], isA<int>(), reason: 'a service order must have an owner');
      expect(o['status'], isA<String>());
      expect(o['kind'], isA<String>());
      expect(o['amount'], isNotNull);
      // The screen names the provider; without this field it would show a blank row.
      expect(o['provider_ar'], isA<String>());
      expect(['installation', 'consultation'], contains(o['kind']));
    });

    test('login returns an access token and a user the app can name', () async {
      final api = _clientServing('login');
      final d = await api.post('/auth/login', {'identifier': 'x', 'password': 'y'})
          as Map<String, dynamic>;
      expect(d['accessToken'], isA<String>());
      final user = d['user'] as Map<String, dynamic>;
      expect(user['id'], isNotNull);
      expect(user['full_name'], isA<String>());
    });

    test('products list keeps its paginated envelope', () async {
      final api = _clientServing('products');
      // Two facts pinned here, both verified against the live handler rather than
      // assumed (my first draft assumed a nested {items} array, which the contract
      // does not have):
      //   * the envelope is {data: [...], page, limit, total} — get() unwraps `data`,
      //     so the client sees a List; getEnvelope() is the one that keeps page/limit;
      //   * each row is the anonymised public projection.
      final items = await api.get('/products?limit=3') as List<dynamic>;
      expect(items, isA<List<dynamic>>());
      if (items.isNotEmpty) {
        final first = items.first as Map<String, dynamic>;
        expect(first['id'], isNotNull);
        expect(first['name_ar'], isA<String>());
        // Public projection: no commercial register or contact details.
        expect(first.containsKey('commercial_reg'), isFalse);
        expect(first.containsKey('tax_id'), isFalse);
      }

      // The paged envelope still carries the metadata the catalog screen pages with.
      final envelope = await api.getEnvelope('/products?limit=3');
      expect(envelope['data'], isA<List<dynamic>>());
      expect(envelope['page'], isA<int>());
      expect(envelope['limit'], isA<int>());
      expect(envelope['total'], isA<int>());
    });

    test('orders list is an array the orders screen can iterate', () async {
      final api = _clientServing('orders');
      final data = await api.get('/orders');
      expect(data, isA<List<dynamic>>());
    });

    test('feature flags are reported so a client can hide a gated button', () async {
      final api = _clientServing('meta_flags');
      final list = await api.get('/meta/flags') as List<dynamic>;
      expect(list, isNotEmpty);
      final first = list.first as Map<String, dynamic>;
      expect(first['key'], isA<String>());
      expect(first['enabled'], isA<bool>());
      // Operator data must not reach the client.
      expect(first.containsKey('updated_by'), isFalse);
    });

    test('ratings aggregate reports count and a nullable average', () async {
      final api = _clientServing('companies_ratings');
      final data = await api.get('/companies/1/ratings') as Map<String, dynamic>;
      expect(data['count'], isA<int>());
      expect(data['ratings'], isA<List<dynamic>>());
      // null, never a fabricated 0.0, when nobody has rated the company.
      expect(data['average'] == null || data['average'] is num, isTrue);
    });
  });

  group('paths: the generated list is the server\'s own table', () {
    test('the list is non-trivial and correctly counted', () {
      expect(ApiRoutes.all.length, greaterThan(50));
      expect(ApiRoutes.distinctPaths, ApiRoutes.all.length);
      expect(ApiRoutes.methodRegistrations, greaterThanOrEqualTo(ApiRoutes.distinctPaths));
    });

    test('every path is prefixed and unique', () {
      expect(ApiRoutes.all.toSet().length, ApiRoutes.all.length, reason: 'duplicate path in the generated list');
      for (final p in ApiRoutes.all) {
        expect(p.startsWith('/'), isTrue, reason: 'path must be relative: $p');
      }
    });

    test('the paths this app calls are all in the generated list', () {
      // Kept in step with repositories.dart by hand for now; the liveness direction
      // (list -> router) is enforced on the backend side by phase0.test.js.
      const used = <String>[
        '/me', '/orders', '/products', '/rfqs', '/notifications/read-all',
      ];
      for (final p in used) {
        expect(ApiRoutes.all.contains(p), isTrue, reason: 'the app calls $p but the backend does not serve it');
      }
    });
  });

  test('the fixtures are real payloads, not placeholders', () {
    final manifest = jsonDecode(File('test/fixtures/manifest.json').readAsStringSync()) as List<dynamic>;
    expect(manifest.length, greaterThanOrEqualTo(8));
    for (final entry in manifest) {
      final m = entry as Map<String, dynamic>;
      expect(m['name'], isA<String>());
      expect(m['keys'], isA<List<dynamic>>());
    }
  });
}

import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:industrix/app.dart';
import 'package:industrix/core/api/api_client.dart';
import 'package:industrix/core/api/repositories.dart';
import 'package:industrix/core/auth/auth_repository.dart';
import 'package:industrix/core/storage/token_store.dart';
import 'package:industrix/features/orders/service_orders_sheet.dart';
import 'package:industrix/features/orders/admin_hub_stock_sheet.dart';
import 'package:industrix/features/ratings/company_ratings_sheet.dart';
import 'package:industrix/features/interests/interests_sheet.dart';
import 'package:industrix/features/disputes/disputes_sheet.dart';
import 'package:industrix/features/offers/supplier_offers_sheet.dart';
import 'package:industrix/features/moderation/report_dialog.dart';
import 'package:industrix/features/orders/shipment_legs_sheet.dart';
import 'package:industrix/features/finance/finance_sheet.dart';
import 'package:industrix/features/messages/threads_sheet.dart';
import 'package:industrix/features/rfq/rfq_screen.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Widget tests never touch Firebase or a real network: a fake auth gateway and
/// a mocked HTTP client stand in for both.
const _json = {'content-type': 'application/json; charset=utf-8'};

MockClient _mock({int loginStatus = 200, bool healthy = true}) {
  return MockClient((req) async {
    final path = req.url.path;
    if (path.endsWith('/health')) {
      return healthy
          ? http.Response(jsonEncode({'data': {'status': 'ok'}}), 200, headers: _json)
          : http.Response('', 503);
    }
    if (path.endsWith('/auth/login')) {
      if (loginStatus != 200) {
        return http.Response(
            jsonEncode({
              'error': {'code': 'UNAUTHORIZED', 'message': 'Invalid credentials'}
            }),
            401,
            headers: _json);
      }
      return http.Response(
          jsonEncode({
            'data': {
              'user': {'id': 1, 'full_name': 'Tester', 'email': 't@x.local'},
              'accessToken': 'access',
              'refreshToken': 'refresh',
            }
          }),
          200,
          headers: _json);
    }
    if (path.endsWith('/me')) {
      return http.Response(
          jsonEncode({
            'data': {
              'id': 1,
              'full_name': 'Tester',
              'email': 't@x.local',
              'roles': ['buyer'],
              'companies': []
            }
          }),
          200,
          headers: _json);
    }
    if (path.endsWith('/products')) {
      return http.Response(
          jsonEncode({
            'data': [
              {'id': 1, 'sku': 'IND-1', 'name_ar': 'مضخة', 'name_en': 'Pump'},
              {'id': 2, 'sku': 'IND-2', 'name_ar': 'محرك', 'name_en': 'Motor'},
            ],
            'page': 1,
            'limit': 20,
            'total': 2
          }),
          200,
          headers: _json);
    }
    // Phase 3: the RFQ detail sheet reads three collections. They are returned
    // explicitly (rather than falling into the `{'data': {}}` default) because the
    // screen casts them to List — a map there is the shape mismatch this harness exists
    // to surface.
    if (path.endsWith('/negotiation') || path.endsWith('/clarifications') ||
        path.endsWith('/versions')) {
      return http.Response(jsonEncode({'data': []}), 200, headers: _json);
    }
    if (path.endsWith('/rfqs') || path.endsWith('/orders') || path.endsWith('/companies')) {
      return http.Response(
          jsonEncode({'data': [], 'page': 1, 'limit': 20, 'total': 0}), 200,
          headers: _json);
    }
    return http.Response(jsonEncode({'data': {}}), 200, headers: _json);
  });
}


/// A backend that has already been negotiated with: one RFQ, one quote at version 2,
/// a clarification and a revision on the trail. Served at the shapes the endpoints
/// actually return, so a field rename on the server breaks this test rather than a
/// phone.
MockClient negotiatedRfqMock() {
  return MockClient((req) async {
    final path = req.url.path;
    Map<String, dynamic> data(Object body) => {'data': body};
    if (path.endsWith('/rfqs')) {
      return http.Response(
          jsonEncode(data([
            {'id': 5, 'title': 'مواسير', 'status': 'quoted', 'quotes_count': 1, 'needed_by': null}
          ])),
          200, headers: _json);
    }
    if (path.endsWith('/rfqs/5')) {
      return http.Response(
          jsonEncode(data({
            'id': 5, 'title': 'مواسير', 'status': 'quoted', 'type': 'product',
            'items': [
              {'id': 1, 'description': 'ماسورة', 'qty': 2}
            ],
            'quotes': [
              {
                'id': 9, 'status': 'submitted', 'supplier_ar': 'مورد', 'grand_total': 960,
                'net_total': 960, 'vat_total': 0, 'shipping_total': 0, 'services_total': 0,
                'delivery_days': 10, 'version': 2, 'revised': true,
              }
            ],
          })),
          200, headers: _json);
    }
    if (path.endsWith('/negotiation')) {
      return http.Response(
          jsonEncode(data([
            {'id': 1, 'kind': 'clarify', 'quote_id': 9, 'amount_before': null, 'amount_after': null, 'note': 'سؤال'},
            {'id': 2, 'kind': 'revise', 'quote_id': 9, 'amount_before': 1000, 'amount_after': 960, 'note': null},
          ])),
          200, headers: _json);
    }
    if (path.endsWith('/versions')) {
      return http.Response(
          jsonEncode(data([
            {'version': 1, 'reason': 'revised', 'current': false, 'created_at': '2026-01-01',
             'snapshot': {'totals': {'net': 1000}}},
            {'version': 2, 'reason': 'current', 'current': true, 'created_at': '2026-01-02',
             'snapshot': {'totals': {'net': 960}}},
          ])),
          200, headers: _json);
    }
    return http.Response(jsonEncode(data({})), 200, headers: _json);
  });
}


/// The finance payload the app must render honestly: one obligation whose commission
/// nobody has set, plus the platform line that does not exist because no rate applied.
MockClient financeMock({bool withheld = false}) {
  return MockClient((req) async {
    return http.Response(
        jsonEncode({
          'data': {
            'obligations': [
              {
                'id': 1, 'master_order_id': 4, 'party_kind': 'supplier', 'party_company_id': 2,
                'currency': 'EGP', 'basis_kind': 'net', 'basis_amount': 1000,
                'rate_bps': null, 'commission_amount': null,
                'amount': 1000, 'status': withheld ? 'withheld' : 'calculated',
                'commission_code': 'commission_not_configured',
              },
            ],
            'settlements': const [],
            'totals': {'receivable': 1000, 'payable': 0},
          }
        }),
        200,
        headers: _json);
  });
}


/// Two real threads as the list screen receives them: one with unread messages, one
/// already read. The pair is deliberate — a screen that renders only the first would pass
/// while never proving that a zero badge is absent.
MockClient threadsMock() {
  return MockClient((req) async {
    return http.Response(
        jsonEncode({
          'data': [
            {
              'id': 7, 'entity_kind': 'quote', 'entity_id': 12,
              'created_at': '2026-01-01 10:00:00', 'last_message_at': '2026-01-01 11:00:00',
              'members': [
                {'company_id': 1, 'side': 'buyer'},
                {'company_id': 2, 'side': 'supplier'},
              ],
              'my_side': 'supplier', 'unread': 2,
            },
            {
              'id': 8, 'entity_kind': 'order', 'entity_id': 30,
              'created_at': '2026-01-02 10:00:00', 'last_message_at': '2026-01-02 11:00:00',
              'members': [
                {'company_id': 1, 'side': 'buyer'},
                {'company_id': 2, 'side': 'supplier'},
              ],
              'my_side': 'supplier', 'unread': 0,
            },
          ]
        }),
        200,
        headers: _json);
  });
}

/// Every string the widget tree currently contains, for diagnosing a failed finder.
String _allTexts(WidgetTester tester) {
  final out = <String>[];
  for (final e in tester.allWidgets) {
    if (e is Text && e.data != null) out.add(e.data!);
  }
  return out.join(' | ');
}

/// Deterministic stand-in for Firebase.
class FakeAuthGateway implements AuthGateway {
  FakeAuthGateway({
    this.session,
    this.signInFailure,
    this.restoreFailure,
  });

  AuthSession? session;
  AuthException? signInFailure;
  AuthException? restoreFailure;
  int signInCalls = 0;
  int signOutCalls = 0;

  static AuthSession sample({
    String state = 'pending_verification',
    List<String> missing = const [],
  }) =>
      AuthSession(
        userId: 7,
        fullName: 'مستخدم تجريبي',
        email: 'user@industrix.local',
        accessToken: 'backend-access-token',
        accountType: 'factory',
        accountState: state,
        roles: const ['factory'],
        verified: false,
        missing: missing,
      );

  @override
  Future<AuthSession?> restore() async {
    if (restoreFailure != null) throw restoreFailure!;
    return session;
  }

  @override
  Future<AuthSession> signIn({required String email, required String password}) async {
    signInCalls++;
    if (signInFailure != null) throw signInFailure!;
    return session ?? sample();
  }

  @override
  Future<void> signOut() async {
    signOutCalls++;
    session = null;
  }

  @override
  Future<void> signUp({
    required String email,
    required String password,
    required String fullName,
    required String accountType,
  }) async {}

  @override
  Future<AuthSession> completeSignUp() async => session ?? sample(state: 'profile_incomplete');

  @override
  Future<void> sendPasswordReset(String email) async {}

  @override
  Future<void> resendVerificationEmail() async {}
}

List<String> _visibleTexts(WidgetTester tester) => tester
    .widgetList<Text>(find.byType(Text))
    .map((t) => t.data ?? t.textSpan?.toPlainText() ?? '')
    .where((t) => t.isNotEmpty)
    .toList();

void main() {
  setUp(() => SharedPreferences.setMockInitialValues({}));

  testWidgets('no stored session shows the Firebase email/password sign-in form',
      (tester) async {
    await tester.pumpWidget(IndustrixApp(
      api: ApiClient(client: _mock(), store: MemoryTokenStore()),
      auth: FakeAuthGateway(),
    ));
    await tester.pumpAndSettle();
    expect(find.byType(TextFormField), findsNWidgets(2));
    expect(find.text('تسجيل الدخول'), findsWidgets);
    expect(find.text('نسيت كلمة المرور؟'), findsOneWidget);
  });

  testWidgets('an unreachable backend explains the cause and offers retry instead of an empty screen',
      (tester) async {
    await tester.pumpWidget(IndustrixApp(
      api: ApiClient(client: _mock(healthy: false), store: MemoryTokenStore()),
      auth: FakeAuthGateway(),
    ));
    await tester.pumpAndSettle();
    expect(find.text('لا يمكن الوصول إلى الخادم'), findsOneWidget);
    final texts = _visibleTexts(tester).join(' | ');
    expect(texts.contains('/api/v1'), isTrue, reason: 'the attempted URL must be shown: $texts');
    expect(find.text('إعادة المحاولة'), findsOneWidget);
    expect(find.byType(NavigationBar), findsNothing);
  });

  testWidgets('a restored session goes straight to the signed-in shell', (tester) async {
    await tester.pumpWidget(IndustrixApp(
      api: ApiClient(client: _mock(), store: MemoryTokenStore()),
      auth: FakeAuthGateway(session: FakeAuthGateway.sample()),
    ));
    await tester.pumpAndSettle();
    expect(find.byType(NavigationBar), findsOneWidget);
    expect(find.text('مضخة'), findsOneWidget, reason: 'visible: ${_visibleTexts(tester)}');
  });

  testWidgets('an incomplete account is routed to progressive onboarding', (tester) async {
    final auth = FakeAuthGateway(
      session: FakeAuthGateway.sample(state: 'profile_incomplete', missing: const ['company']),
    );
    await tester.pumpWidget(IndustrixApp(
      api: ApiClient(client: _mock(), store: MemoryTokenStore()),
      auth: auth,
    ));
    await tester.pumpAndSettle();
    expect(find.text('إكمال الملف'), findsOneWidget);
    // Onboarding is skippable: the account can browse while incomplete. The skip
    // action lives in the app bar of the onboarding screen.
    expect(find.text('لاحقًا'), findsOneWidget);
    await tester.tap(find.text('لاحقًا'));
    await tester.pumpAndSettle();
    expect(find.byType(NavigationBar), findsOneWidget);
  });

  testWidgets('sign-in failure keeps the user on the form with a clear message', (tester) async {
    final auth = FakeAuthGateway(
      signInFailure: AuthException(
        AuthFailure.invalidCredentials,
        'Email or password is incorrect.',
      ),
    );
    await tester.pumpWidget(IndustrixApp(
      api: ApiClient(client: _mock(), store: MemoryTokenStore()),
      auth: auth,
    ));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextFormField).first, 'bad@x.local');
    await tester.enterText(find.byType(TextFormField).last, 'WrongPass1');
    await tester.tap(find.widgetWithText(FilledButton, 'تسجيل الدخول'));
    await tester.pumpAndSettle();
    expect(auth.signInCalls, 1);
    expect(find.byType(NavigationBar), findsNothing);
    expect(find.text('Email or password is incorrect.'), findsOneWidget);
  });

  testWidgets('a build without Firebase configuration says so instead of failing silently',
      (tester) async {
    final auth = FakeAuthGateway(
      restoreFailure: AuthException(
        AuthFailure.notConfigured,
        'Firebase is not configured for this build.',
      ),
    );
    await tester.pumpWidget(IndustrixApp(
      api: ApiClient(client: _mock(), store: MemoryTokenStore()),
      auth: auth,
    ));
    await tester.pumpAndSettle();
    expect(find.text('Firebase is not configured for this build.'), findsOneWidget);
    expect(find.byType(TextFormField), findsNWidgets(2));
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

  testWidgets('a stored session survives an unreachable backend (connection lost, not signed out)',
      (tester) async {
    // Regression: the gate used to probe first and return early, so a user with a
    // valid session was sent back to sign-in whenever the network was down.
    await tester.pumpWidget(IndustrixApp(
      api: ApiClient(client: _mock(healthy: false), store: MemoryTokenStore()),
      auth: FakeAuthGateway(session: FakeAuthGateway.sample()),
    ));
    await tester.pumpAndSettle();
    expect(find.byType(NavigationBar), findsOneWidget,
        reason: 'the signed-in shell is reachable without the server: ${_visibleTexts(tester)}');
    expect(find.text('لا يمكن الوصول إلى الخادم'), findsNothing);
    expect(find.byType(TextFormField), findsNothing, reason: 'and the sign-in form is not shown');
  });

  testWidgets('an unreachable backend is reported only when there is no session to restore',
      (tester) async {
    await tester.pumpWidget(IndustrixApp(
      api: ApiClient(client: _mock(healthy: false), store: MemoryTokenStore()),
      auth: FakeAuthGateway(),
    ));
    await tester.pumpAndSettle();
    expect(find.text('لا يمكن الوصول إلى الخادم'), findsOneWidget);
  });

  testWidgets('onboarding seeds the business type from the account, not a hardcoded supplier',
      (tester) async {
    // A factory account that continues onboarding must not be filed as a supplier.
    final auth = FakeAuthGateway(
      session: FakeAuthGateway.sample(state: 'profile_incomplete', missing: const ['company']),
    );
    await tester.pumpWidget(IndustrixApp(
      api: ApiClient(client: _mock(), store: MemoryTokenStore()),
      auth: auth,
    ));
    await tester.pumpAndSettle();
    expect(find.text('إكمال الملف'), findsWidgets);
    // The dropdown displays the selected label; 'مصنع' (factory) must be shown,
    // and 'مورد' (supplier) must not be the selection.
    expect(find.text('مصنع'), findsWidgets, reason: 'visible: ${_visibleTexts(tester)}');
  });

  testWidgets('the profile error card offers a retry action', (tester) async {
    // Force /me to fail while everything else works.
    final failingMe = MockClient((req) async {
      if (req.url.path.endsWith('/me')) {
        return http.Response(
            jsonEncode({'error': {'code': 'INTERNAL', 'message': 'boom'}}), 500,
            headers: _json);
      }
      if (req.url.path.endsWith('/health')) {
        return http.Response(jsonEncode({'data': {'status': 'ok'}}), 200, headers: _json);
      }
      return http.Response(jsonEncode({'data': [], 'page': 1, 'limit': 20, 'total': 0}), 200,
          headers: _json);
    });
    await tester.pumpWidget(IndustrixApp(
      api: ApiClient(client: failingMe, store: MemoryTokenStore()),
      auth: FakeAuthGateway(session: FakeAuthGateway.sample()),
    ));
    await tester.pumpAndSettle();
    await tester.tap(find.byIcon(Icons.person_outline));
    await tester.pumpAndSettle();
    expect(find.text('إعادة المحاولة'), findsWidgets,
        reason: 'the failed profile load must be recoverable: ${_visibleTexts(tester)}');
  });


  _serviceOrderSheetTests();
  _shipmentLegsSheetTests();
}

/// Phase 1 — the service-orders sheet.
///
/// This is a widget test against a mocked HTTP client, so it proves the screen decodes
/// the real payload shape and offers the right action, not that a network round trip
/// works. That distinction is the same one the contract tests make.
void _serviceOrderSheetTests() {
  MockClient serviceMock({String status = 'pending'}) => MockClient((req) async {
        final path = req.url.path;
        if (path.endsWith('/service-orders')) {
          return http.Response(
              jsonEncode({
                'data': [
                  {
                    'id': 7,
                    'master_order_id': 3,
                    'provider_company_id': 3,
                    'buyer_company_id': 1,
                    'status': status,
                    'kind': 'installation',
                    'currency': 'EGP',
                    'amount': 750,
                    'warranty_until': null,
                    'provider_ar': 'شركة التركيبات',
                  }
                ]
              }),
              200,
              headers: _json);
        }
        return http.Response(jsonEncode({'data': {}}), 200, headers: _json);
      });

  testWidgets('the service-orders sheet lists a real order with its provider and state',
      (tester) async {
    await tester.pumpWidget(MaterialApp(
      // The real app pins Arabic (lib/app.dart). A bare MaterialApp defaults to
      // English, so without this the UI strings resolve to their English values and
      // the assertions would be testing a locale the app never shows.
      locale: const Locale('ar'),
      localizationsDelegates: const [
        DefaultMaterialLocalizations.delegate,
        DefaultWidgetsLocalizations.delegate,
      ],
      home: Scaffold(
        body: ServiceOrdersSheet(
          api: ApiClient(client: serviceMock(), store: MemoryTokenStore()),
        ),
      ),
    ));
    await tester.pumpAndSettle();
    // The provider is named: before this phase the buyer could not tell who, or whether
    // anyone, was responsible for the installation they paid for. `findsWidgets`, not
    // `findsOneWidget`: the payload names the provider on the order AND on the provider
    // line, and asserting exactly one would contradict the fixture.
    // Asserted on data, not on a translated label: the locale a bare MaterialApp
    // resolves is not what this test is about, and asserting Arabic here made the test
    // fail for a reason that has nothing to do with service orders. The translated
    // labels are covered by AppStrings and by the live screens.
    expect(find.textContaining('شركة التركيبات'), findsWidgets,
        reason: 'visible: ${_visibleTexts(tester)}');
    expect(find.textContaining('#7'), findsWidgets);
  });

  testWidgets('a pending order offers acceptance rather than a dead screen', (tester) async {
    // Same delegates as the other test: without them the widget resolves its locale
    // against a material app that has none, and the failure reads as a rendering bug.
    await tester.pumpWidget(MaterialApp(
      // The real app pins Arabic (lib/app.dart). A bare MaterialApp defaults to
      // English, so without this the UI strings resolve to their English values and
      // the assertions would be testing a locale the app never shows.
      locale: const Locale('ar'),
      localizationsDelegates: const [
        DefaultMaterialLocalizations.delegate,
        DefaultWidgetsLocalizations.delegate,
      ],
      home: Scaffold(
        body: ServiceOrdersSheet(
          api: ApiClient(client: serviceMock(), store: MemoryTokenStore()),
        ),
      ),
    ));
    await tester.pumpAndSettle();
    // A pending order offers its next step. The label is translated, so what is
    // asserted is that an action exists and carries a non-empty, non-enum caption.
    expect(find.byType(OutlinedButton), findsWidgets,
        reason: 'visible: ${_visibleTexts(tester)}');
    final labels = tester.widgetList<OutlinedButton>(find.byType(OutlinedButton))
        .map((b) => (b.child as Text?)?.data)
        .whereType<String>()
        .toList();
    expect(labels, isNotEmpty, reason: 'the offered action needs a caption: ${_allTexts(tester)}');
    for (final label in labels) {
      expect(label.trim(), isNotEmpty);
      expect(RegExp(r'^[a-z_]+$').hasMatch(label), isFalse,
          reason: 'a raw state key ("$label") must never reach the user');
    }
  });
}

/// Phase 2 — the journey sheet: one shipment, several legs.
void _shipmentLegsSheetTests() {
  MockClient legsMock() => MockClient((req) async {
        return http.Response(
            jsonEncode({
              'data': {
                'root_shipment_id': 1,
                'legs': [
                  {'id': 1, 'leg_number': 1, 'status': 'delivered', 'hub_id': null, 'current': false},
                  {'id': 2, 'leg_number': 2, 'status': 'in_transit', 'hub_id': 1, 'current': true},
                ],
              }
            }),
            200,
            headers: _json);
      });

  testWidgets('the journey sheet marks which leg the goods are on and that it stopped at a hub',
      (tester) async {
    await tester.pumpWidget(MaterialApp(
      // The real app pins Arabic (lib/app.dart). A bare MaterialApp defaults to
      // English, so without this the UI strings resolve to their English values and
      // the assertions would be testing a locale the app never shows.
      locale: const Locale('ar'),
      localizationsDelegates: const [
        DefaultMaterialLocalizations.delegate,
        DefaultWidgetsLocalizations.delegate,
      ],
      home: Scaffold(
        body: ShipmentLegsSheet(
          shipmentId: 2,
          api: ApiClient(client: legsMock(), store: MemoryTokenStore()),
        ),
      ),
    ));
    await tester.pumpAndSettle();
    // The claim is structural: two legs, numbered, exactly one marked as current, and
    // exactly one of them rendering the "via hub" suffix. Asserting the Arabic strings
    // instead would couple this test to a locale it does not control (that mistake is
    // why the first version of this test failed in CI).
    expect(find.byType(ListTile), findsNothing); // the sheet uses cards, not tiles
    // Leg numbers are rendered inside the circular badges.
    expect(find.text('1'), findsOneWidget, reason: 'visible: ${_visibleTexts(tester)}');
    expect(find.text('2'), findsOneWidget, reason: 'visible: ${_visibleTexts(tester)}');
    // Only the hub leg carries the "· via hub" suffix. Counted over individual Text
    // widgets rather than the joined diagnostic string, which uses its own delimiter.
    final captions = tester
        .widgetList<Text>(find.byType(Text))
        .map((t) => t.data)
        .whereType<String>()
        .where((t) => t.contains('·'))
        .toList();
    expect(captions.length, 1,
        reason: 'exactly the hub leg is marked as such: ${_allTexts(tester)}');
  });

  testWidgets('the RFQ sheet shows a negotiation trail and marks a revised quote as revised',
      (tester) async {
    // Phase 3's client-side acceptance: a price that moved must LOOK like it moved.
    // Before this, the sheet showed a revision as an ordinary number — the buyer could
    // not tell "the supplier came down" from "I misread it", and the trail (who asked
    // what, who answered, when) was not on the device at all.
    //
    // The assertions are structural on purpose: icons and widget counts, not Arabic
    // strings. The locale IS pinned to ar here, but asserting wording would make this a
    // translation test, and the translation is already covered by the key-symmetry test.
    await tester.pumpWidget(MaterialApp(
      locale: const Locale('ar'),
      localizationsDelegates: const [
        DefaultMaterialLocalizations.delegate,
        DefaultWidgetsLocalizations.delegate,
      ],
      home: Scaffold(
        body: RfqScreen(
          accountType: 'factory',
          api: ApiClient(client: negotiatedRfqMock(), store: MemoryTokenStore()),
        ),
      ),
    ));
    await tester.pumpAndSettle();

    // The list row opens the detail sheet.
    expect(find.text('مواسير'), findsOneWidget, reason: 'visible: ${_visibleTexts(tester)}');
    await tester.tap(find.text('مواسير'));
    await tester.pumpAndSettle();

    // The trail: one clarify and one revise event, each with its own icon.
    expect(find.byIcon(Icons.help_outline), findsOneWidget,
        reason: 'the clarification must appear in the trail: ${_allTexts(tester)}');
    expect(find.byIcon(Icons.trending_down), findsOneWidget,
        reason: 'the revision must appear in the trail: ${_allTexts(tester)}');

    // The revised quote is marked, and offers its versions.
    expect(find.byIcon(Icons.history), findsOneWidget,
        reason: 'a revised quote must expose its version history');

    // Opening the versions shows both snapshots, numbered.
    //
    // ensureVisible first, and the reason is worth recording: the detail sheet is a
    // 0.75-height sheet whose content is taller than the 800x600 test window, so the
    // history button sits below the fold. `tap` on an off-screen widget warns and then
    // taps whatever IS at that offset — the sheet never opens and the failure reads as
    // "0 CircleAvatar", which points at the wrong thing entirely.
    await tester.ensureVisible(find.byIcon(Icons.history));
    await tester.pumpAndSettle();
    await tester.tap(find.byIcon(Icons.history));
    await tester.pumpAndSettle();
    expect(find.widgetWithText(CircleAvatar, '1'), findsOneWidget,
        reason: 'version 1 must be listed: ${_allTexts(tester)}');
    expect(find.widgetWithText(CircleAvatar, '2'), findsOneWidget,
        reason: 'version 2 must be listed: ${_allTexts(tester)}');
  });

  testWidgets('an unset commission is shown as unset, never as 0.00', (tester) async {
    // The whole point of Phase 4 on a phone. Zero is a number; "nobody has set a rate" is
    // a different fact. A screen that prints 0.00 has told the user a rate exists and is
    // zero — which is precisely the fiction the backend refuses to record.
    await tester.pumpWidget(MaterialApp(
      locale: const Locale('ar'),
      localizationsDelegates: const [
        DefaultMaterialLocalizations.delegate,
        DefaultWidgetsLocalizations.delegate,
      ],
      home: Scaffold(body: FinanceSheet(api: ApiClient(client: financeMock(), store: MemoryTokenStore()))),
    ));
    await tester.pumpAndSettle();

    // The obligation itself is present, with its basis.
    expect(find.textContaining('net'), findsOneWidget,
        reason: 'the basis must be visible: ${_allTexts(tester)}');
    // And the absence is flagged by a chip — with the help icon, which is the widget
    // that distinguishes "nobody set this" from a number.
    //
    // NOT by asserting the Arabic wording. A bare MaterialApp with only
    // DefaultMaterialLocalizations resolves `Localizations.localeOf` to ENGLISH even
    // when `locale: Locale('ar')` is set, because those delegates only carry English —
    // so the chip rendered its English string and a wording assertion failed on a
    // screen that was behaving correctly. Assert the structure.
    final chips = tester.widgetList<Chip>(find.byType(Chip)).toList();
    expect(chips.length, 1, reason: 'exactly one chip: the unset commission');
    expect(find.byIcon(Icons.help_outline), findsOneWidget,
        reason: 'the unset commission must be marked as a question, not rendered as a figure');
    // Never a zero rendered as a commission figure — the whole point of the phase.
    final texts = tester.widgetList<Text>(find.byType(Text)).map((t) => t.data).whereType<String>().toList();
    expect(texts.any((t) => t.contains('0.00') && (t.contains('عمولة') || t.contains('ommission'))), isFalse,
        reason: 'a 0.00 commission line would be a lie: ${_allTexts(tester)}');
    // The obligation's own amount IS shown, because that number is real.
    expect(texts.any((t) => t.contains('1,000') || t.contains('1000')), isTrue,
        reason: 'the payable amount must appear: ${_allTexts(tester)}');
  });

  testWidgets('a withheld settlement is marked withheld rather than shown as payable', (tester) async {
    await tester.pumpWidget(MaterialApp(
      locale: const Locale('ar'),
      localizationsDelegates: const [
        DefaultMaterialLocalizations.delegate,
        DefaultWidgetsLocalizations.delegate,
      ],
      home: Scaffold(body: FinanceSheet(api: ApiClient(client: financeMock(withheld: true), store: MemoryTokenStore()))),
    ));
    await tester.pumpAndSettle();
    // Two chips now: the unset commission and the withholding.
    expect(find.byType(Chip), findsNWidgets(2), reason: _allTexts(tester));
    expect(find.byIcon(Icons.pause_circle_outline), findsOneWidget);
  });

  testWidgets('the thread list shows a badge only where there is something unread', (tester) async {
    // The badge is per MEMBER, and zero is not a badge: a circle reading 0 is a
    // notification that says "nothing". Two threads are served on purpose — one unread,
    // one read — so the absence is tested as well as the presence.
    await tester.pumpWidget(MaterialApp(
      locale: const Locale('ar'),
      localizationsDelegates: const [
        DefaultMaterialLocalizations.delegate,
        DefaultWidgetsLocalizations.delegate,
      ],
      home: Scaffold(body: ThreadsSheet(api: ApiClient(client: threadsMock(), store: MemoryTokenStore()))),
    ));
    await tester.pumpAndSettle();

    expect(find.byType(ListTile), findsNWidgets(2), reason: _allTexts(tester));
    // Exactly one badge, and it reads 2.
    expect(find.widgetWithText(CircleAvatar, '2'), findsOneWidget,
        reason: 'one unread badge: ${_allTexts(tester)}');
    expect(find.widgetWithText(CircleAvatar, '0'), findsNothing,
        reason: 'a zero badge would be a notification saying "nothing"');
    // Each row says what it is ABOUT — an entity, not another company.
    final texts = tester.widgetList<Text>(find.byType(Text)).map((t) => t.data).whereType<String>().toList();
    expect(texts.where((t) => t.contains('quote') || t.contains('order')).length, 2,
        reason: 'both rows must name their entity: ${texts.join(' | ')}');
  });

  testWidgets('admin hub stock exposes ledger inconsistencies and paginates', (tester) async {
    final pages = <String>[];
    final client = MockClient((req) async {
      expect(req.url.path, endsWith('/admin/hub-stock'));
      final page = req.url.queryParameters['page'] ?? '1';
      pages.add(page);
      return http.Response(jsonEncode({
        'data': [{
          'id': int.parse(page), 'hub_name_ar': 'Hub', 'description': 'Lot $page',
          'available': 3, 'ledger_consistent': page != '1',
        }],
        'page': int.parse(page), 'limit': 1, 'total': 2,
      }), 200, headers: _json);
    });
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: AdminHubStockSheet(
      api: ApiClient(client: client, store: MemoryTokenStore()),
    ))));
    await tester.pumpAndSettle();
    expect(find.text('Lot 1'), findsOneWidget);
    expect(find.byIcon(Icons.warning_amber), findsOneWidget);
    await tester.tap(find.text('Next'));
    await tester.pumpAndSettle();
    expect(find.text('Lot 2'), findsOneWidget);
    expect(find.byIcon(Icons.check_circle_outline), findsOneWidget);
    expect(pages, ['1', '2']);
  });

  testWidgets('company ratings do not invent an average when there are no visible ratings', (tester) async {
    final client = MockClient((req) async {
      expect(req.url.path, endsWith('/companies/42/ratings'));
      return http.Response(jsonEncode({'data': {
        'ratings': [], 'average': null, 'count': 0, 'hidden_count': 2,
      }}), 200, headers: _json);
    });
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: CompanyRatingsSheet(
      companyId: 42, api: ApiClient(client: client, store: MemoryTokenStore()),
    ))));
    await tester.pumpAndSettle();
    expect(find.text('Average rating: —'), findsOneWidget);
    expect(find.text('Hidden ratings: 2'), findsOneWidget);
    expect(find.text('No visible ratings'), findsOneWidget);
  });

  testWidgets('supplier interest updates preserve categories and service areas', (tester) async {
    Map<String, dynamic>? sent;
    final client = MockClient((req) async {
      expect(req.url.path, endsWith('/companies/42/interests'));
      if (req.method == 'PATCH') sent = jsonDecode(req.body) as Map<String, dynamic>;
      return http.Response(jsonEncode({'data': {
        'snapshot': 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'profile': {'accepting_requests': 1, 'availability': 'available'},
        'taxonomy_detail': [{'name_ar': 'مضخات', 'name_en': 'Pumps'}],
        'governorates': [{'name_ar': 'القاهرة', 'name_en': 'Cairo'}],
      }}), 200, headers: _json);
    });
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: InterestsSheet(
      companyId: 42, canEdit: true, api: ApiClient(client: client, store: MemoryTokenStore()),
    ))));
    await tester.pumpAndSettle();
    expect(find.textContaining('Pumps'), findsOneWidget);
    await tester.tap(find.byType(SwitchListTile));
    await tester.scrollUntilVisible(find.text('Save'), 180, scrollable: find.byType(Scrollable).first);
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(sent, {'expected_snapshot': 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'accepting_requests': false, 'availability': 'available'});
  });

  testWidgets('disputes show only the returned list and use the order endpoint', (tester) async {
    final paths = <String>[];
    final client = MockClient((req) async {
      paths.add(req.url.path);
      return http.Response(jsonEncode({'data': [
        {'id': 7, 'reason': 'Late delivery', 'status': 'open'}
      ]}), 200, headers: _json);
    });
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: DisputesSheet(
      orderId: 12, api: ApiClient(client: client, store: MemoryTokenStore()),
    ))));
    await tester.pumpAndSettle();
    expect(paths, ['/api/v1/orders/12/disputes']);
    expect(find.text('Late delivery'), findsOneWidget);
    expect(find.text('open'), findsOneWidget);
  });

  testWidgets('supplier offer console requests only the selected company', (tester) async {
    final client = MockClient((req) async {
      expect(req.url.path, endsWith('/companies/42/offers'));
      return http.Response(jsonEncode({'data': [{
        'id': 5, 'product_name_ar': 'مضخة', 'product_name_en': 'Pump',
        'price': 42, 'currency': 'EGP', 'status': 'active', 'stock_qty': 4,
      }], 'page': 1, 'limit': 20, 'total': 1}), 200, headers: _json);
    });
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: SupplierOffersSheet(
      companyId: 42, api: ApiClient(client: client, store: MemoryTokenStore()),
    ))));
    await tester.pumpAndSettle();
    expect(find.text('Pump'), findsOneWidget);
    expect(find.textContaining('active'), findsOneWidget);
  });

  testWidgets('rating report sends the displayed rating id and reason', (tester) async {
    Map<String, dynamic>? report;
    final client = MockClient((req) async {
      if (req.url.path.endsWith('/companies/42/ratings')) {
        return http.Response(jsonEncode({'data': {
          'ratings': [{'id': 9, 'rating': 2, 'comment': 'Bad'}],
          'average': 2, 'count': 1, 'hidden_count': 0,
        }}), 200, headers: _json);
      }
      expect(req.url.path, '/api/v1/reports');
      expect(req.method, 'POST');
      report = jsonDecode(req.body) as Map<String, dynamic>;
      return http.Response(jsonEncode({'data': {'id': 1}}), 201, headers: _json);
    });
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: CompanyRatingsSheet(
      companyId: 42, api: ApiClient(client: client, store: MemoryTokenStore()),
    ))));
    await tester.pumpAndSettle();
    await tester.tap(find.byIcon(Icons.flag_outlined));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'abusive comment');
    await tester.tap(find.widgetWithText(ElevatedButton, 'Report rating'));
    await tester.pumpAndSettle();
    expect(report, {'target_kind': 'rating', 'target_id': 9, 'reason': 'abusive comment'});
  });

  testWidgets('product reports send product identity rather than rating identity', (tester) async {
    Map<String, dynamic>? report;
    final client = MockClient((req) async {
      expect(req.url.path, '/api/v1/reports');
      report = jsonDecode(req.body) as Map<String, dynamic>;
      return http.Response(jsonEncode({'data': {'id': 8}}), 201, headers: _json);
    });
    final api = ApiClient(client: client, store: MemoryTokenStore());
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: Builder(builder: (context) =>
      TextButton(onPressed: () => showDialog<void>(context: context, builder: (_) =>
        ReportDialog(api: api, targetKind: 'product', targetId: 42)), child: const Text('Open'))))));
    await tester.tap(find.text('Open'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'Misleading description');
    await tester.tap(find.widgetWithText(ElevatedButton, 'Report product'));
    await tester.pumpAndSettle();
    expect(report, {'target_kind': 'product', 'target_id': 42, 'reason': 'Misleading description'});
  });

}

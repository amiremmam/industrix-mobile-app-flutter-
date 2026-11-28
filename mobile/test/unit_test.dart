import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:industrix/core/api/api_client.dart';
import 'package:industrix/core/auth/auth_repository.dart';
import 'package:industrix/core/l10n/app_strings.dart';
import 'package:industrix/core/storage/token_store.dart';
import 'package:industrix/features/orders/shipment_sheets.dart';
import 'package:industrix/core/util/formatting.dart';

void main() {
  group('money()', () {
    test('formats with grouping and ISO currency', () {
      expect(money(17118.5, 'EGP'), '17,118.50 EGP');
      expect(money(0, 'EGP'), '0.00 EGP');
      expect(money('999', 'USD'), '999.00 USD');
      expect(money(1234567.891, 'EGP'), '1,234,567.89 EGP');
    });
    test('returns dash for invalid input', () {
      expect(money(null, 'EGP'), '—');
      expect(money('abc', 'EGP'), '—');
    });
  });

  group('qty()', () {
    test('drops trailing zeros for whole numbers', () {
      expect(qty(5.0), '5');
      expect(qty(2.5), '2.5');
      expect(qty(null), '—');
    });
  });

  group('AppStrings', () {
    test('every Arabic key has an English translation', () {
      const keys = [
        'appName','tagline','home','catalog','services','rfqs','orders','profile','searchHint','login','logout',
        'email','password','retry','offline','noResults','loading','loginHint','invalidLogin','createRfq','title',
        'description','qty','items','addItem','create','created','required','buyerCompany','needCompany','noRfqs',
        'noQuotes','quotesCount','productsCount','offersTitle','noOffers','stock','compare','net','vat','shipping',
        'servicesC','grand','delivery','days','orderDetail','shipment','otp','verify','noOrders','notifications',
        'noNotifications','markAllRead','theme','themeLight','themeDark','themeSystem','language','myCompanies',
        'roles','version','signedInAs','serverSettings','serverHint','serverUrl','testConnection',
        'serverOk','serverFail','save','placeholdersWarning',
      ];
      // 'days' is legitimately spelled the same in English, so compare coverage
      // instead of assuming a translation always differs from its key.
      for (final k in keys) {
        expect(AppStrings.get(k, const Locale('ar')).isNotEmpty, isTrue, reason: 'missing AR for $k');
        expect(AppStrings.get(k, const Locale('en')).isNotEmpty, isTrue, reason: 'missing EN for $k');
      }
      const sharedSpelling = {'days', 'INDUSTRIX'};
      for (final k in keys.where((k) => !sharedSpelling.contains(k))) {
        expect(AppStrings.get(k, const Locale('en')), isNot(k), reason: 'missing EN for $k');
        expect(AppStrings.get(k, const Locale('ar')), isNot(k), reason: 'missing AR for $k');
      }
    });
    test('unknown key falls back to the key itself (no crash)', () {
      expect(AppStrings.get('__nope__', const Locale('en')), '__nope__');
    });
  });

  group('statusColor()', () {
    test('light and dark variants differ and stay non-transparent', () {
      for (final s in ['active', 'delivered', 'cancelled', 'pending', 'unknown']) {
        final l = statusColor(s, Brightness.light);
        final d = statusColor(s, Brightness.dark);
        expect(l.a, 1.0);
        expect(d.a, 1.0);
        expect(l, isNot(d));
      }
    });
  });

  group('AuthSession.fromJson', () {
    Map<String, dynamic> payload({String? refresh}) => {
          'user': {
            'id': 7,
            'full_name': 'Tester',
            'email': 't@x.local',
            'account_type': 'supplier',
            'account_state': 'active',
            'roles': ['supplier'],
          },
          'accessToken': 'access-token',
          if (refresh != null) 'refreshToken': refresh,
        };

    test('captures the rotating refresh token', () {
      // Without this the client stored only the access token and every session
      // died at the 15-minute expiry: the refresh call had nothing to send.
      final s = AuthSession.fromJson(payload(refresh: 'refresh-token'));
      expect(s.refreshToken, 'refresh-token');
      expect(s.accessToken, 'access-token');
      expect(s.roles, ['supplier']);
    });

    test('tolerates a response without a refresh token', () {
      final s = AuthSession.fromJson(payload());
      expect(s.refreshToken, isNull);
    });
  });

  group('token store', () {
    test('a rotated refresh token replaces the old one', () async {
      final store = MemoryTokenStore();
      await store.write(ApiClient.refreshKey, 'first');
      await store.write(ApiClient.refreshKey, 'second');
      expect(await store.read(ApiClient.refreshKey), 'second');
      await store.delete(ApiClient.refreshKey);
      expect(await store.read(ApiClient.refreshKey), isNull);
    });
  });

  group('ShipmentActionsSheet.nextStatus', () {
    // Mirrors the server's transition graph. The UI must offer only steps the
    // server accepts, and must never offer `delivered` — that needs the OTP.
    test('follows the legal graph', () {
      expect(ShipmentActionsSheet.nextStatus('booked'), 'picked_up');
      expect(ShipmentActionsSheet.nextStatus('picked_up'), 'in_transit');
      expect(ShipmentActionsSheet.nextStatus('in_transit'), 'out_for_delivery');
    });
    test('offers nothing for terminal or unconfirmed states', () {
      expect(ShipmentActionsSheet.nextStatus('out_for_delivery'), isNull);
      expect(ShipmentActionsSheet.nextStatus('delivered'), isNull);
      expect(ShipmentActionsSheet.nextStatus('cancelled'), isNull);
      expect(ShipmentActionsSheet.nextStatus(''), isNull);
    });
    test('never returns the OTP-gated state', () {
      for (final s in ['booked', 'picked_up', 'in_transit', 'out_for_delivery', 'delivered']) {
        expect(ShipmentActionsSheet.nextStatus(s), isNot('delivered'));
      }
    });
  });
}

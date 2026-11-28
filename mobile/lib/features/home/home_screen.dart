import 'package:flutter/material.dart';
import '../../core/api/api_client.dart';
import '../../core/storage/token_store.dart';
import '../../core/l10n/app_strings.dart';
import '../catalog/catalog_screen.dart';
import '../orders/orders_screen.dart';
import '../profile/profile_screen.dart';
import '../rfq/rfq_screen.dart';

/// The signed-in shell. Authentication itself is owned by [StartupGate] in
/// app.dart, so this widget never renders a login form: it only decides which
/// tab is visible and how to sign out.
class HomeScreen extends StatefulWidget {
  const HomeScreen({
    super.key,
    required this.onThemeChanged,
    required this.onLocaleChanged,
    this.api,
    this.onSignOut,
    this.accountType,
  });
  final ValueChanged<ThemeMode> onThemeChanged;
  final ValueChanged<String> onLocaleChanged;
  final ApiClient? api;
  final Future<void> Function()? onSignOut;

  /// Passed down from [StartupGate] so a screen can avoid offering actions that
  /// belong to a different kind of account.
  final String? accountType;
  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  late final ApiClient _api = widget.api ?? ApiClient();
  TokenStore get _store => _api.store;
  int _index = 0;

  @override
  void initState() {
    super.initState();
    _migrateLegacySecrets();
  }

  /// One-time move of plaintext tokens into the keystore. Best-effort: a failure
  /// must not block the app.
  Future<void> _migrateLegacySecrets() async {
    final store = _store;
    if (store is SecureTokenStore) {
      try {
        await store.migrateLegacy();
      } catch (_) {
        // Ignored on purpose.
      }
    }
  }

  Future<void> _logout() async {
    final signOut = widget.onSignOut;
    if (signOut != null) {
      await signOut();
      return;
    }
    // Fallback for callers that construct HomeScreen directly (tests).
    await _store.delete(ApiClient.tokenKey);
    await _store.delete(ApiClient.refreshKey);
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return Scaffold(
      appBar: AppBar(
        title: Row(children: [
          Image.asset('assets/brand/logo_512.png', height: 28, errorBuilder: (_, __, ___) => const Icon(Icons.factory, color: Colors.white)),
          const SizedBox(width: 8),
          Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
            Text(AppStrings.get('appName', locale),
                style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 16, letterSpacing: 0.5)),
            Text(AppStrings.get('tagline', locale),
                style: const TextStyle(fontSize: 10, color: Color(0xFFBFD4EE), fontWeight: FontWeight.w500)),
          ]),
        ]),
        actions: [
          IconButton(
            tooltip: AppStrings.get('theme', locale),
            icon: const Icon(Icons.brightness_6),
            onPressed: () {
              final dark = Theme.of(context).brightness == Brightness.dark;
              widget.onThemeChanged(dark ? ThemeMode.light : ThemeMode.dark);
            },
          ),
        ],
      ),
      body: IndexedStack(
        index: _index,
        children: [
          CatalogScreen(api: _api),
          RfqScreen(api: _api, accountType: widget.accountType),
          OrdersScreen(api: _api),
          ProfileScreen(
            api: _api,
            onThemeChanged: widget.onThemeChanged,
            onLocaleChanged: widget.onLocaleChanged,
            onLogout: _logout,
          ),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (i) => setState(() => _index = i),
        destinations: [
          NavigationDestination(icon: const Icon(Icons.storefront_outlined), selectedIcon: const Icon(Icons.storefront), label: AppStrings.get('catalog', locale)),
          NavigationDestination(icon: const Icon(Icons.request_quote_outlined), selectedIcon: const Icon(Icons.request_quote), label: AppStrings.get('rfqs', locale)),
          NavigationDestination(icon: const Icon(Icons.receipt_long_outlined), selectedIcon: const Icon(Icons.receipt_long), label: AppStrings.get('orders', locale)),
          NavigationDestination(icon: const Icon(Icons.person_outline), selectedIcon: const Icon(Icons.person), label: AppStrings.get('profile', locale)),
        ],
      ),
    );
  }
}

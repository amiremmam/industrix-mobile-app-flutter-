import 'package:flutter/material.dart';
import '../../core/api/api_client.dart';
import '../../core/storage/token_store.dart';
import '../../core/l10n/app_strings.dart';
import '../auth/login_screen.dart';
import '../catalog/catalog_screen.dart';
import '../orders/orders_screen.dart';
import '../profile/profile_screen.dart';
import '../rfq/rfq_screen.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({
    super.key,
    required this.onThemeChanged,
    required this.onLocaleChanged,
    this.api,
  });
  final ValueChanged<ThemeMode> onThemeChanged;
  final ValueChanged<String> onLocaleChanged;
  final ApiClient? api;
  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  late final ApiClient _api = widget.api ?? ApiClient();
  TokenStore get _store => _api.store;
  int _index = 0;
  bool? _loggedIn;

  @override
  void initState() {
    super.initState();
    _checkAuth();
  }

  Future<void> _checkAuth() async {
    final store = _store;
    if (store is SecureTokenStore) {
      try {
        await store.migrateLegacy();
      } catch (_) {
        // Migration is best-effort; a failure must not block sign-in.
      }
    }
    final token = await _store.read(ApiClient.tokenKey);
    if (mounted) setState(() => _loggedIn = (token ?? '').isNotEmpty);
  }

  Future<void> _logout() async {
    await _store.delete(ApiClient.tokenKey);
    await _store.delete(ApiClient.refreshKey);
    if (mounted) setState(() => _loggedIn = false);
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    if (_loggedIn == null) {
      return Scaffold(body: Center(child: Text(AppStrings.get('loading', locale))));
    }
    if (_loggedIn == false) {
      return LoginScreen(api: _api, onLoggedIn: () => setState(() => _loggedIn = true));
    }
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
          RfqScreen(api: _api),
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

import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../core/l10n/app_strings.dart';
import '../auth/login_screen.dart';
import '../catalog/catalog_screen.dart';
import '../orders/orders_screen.dart';
import '../profile/profile_screen.dart';
import '../rfq/rfq_screen.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.onToggleTheme, required this.onToggleLang});
  final VoidCallback onToggleTheme;
  final VoidCallback onToggleLang;
  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  int _index = 0;
  bool? _loggedIn;

  @override
  void initState() {
    super.initState();
    _checkAuth();
  }

  Future<void> _checkAuth() async {
    final prefs = await SharedPreferences.getInstance();
    if (mounted) setState(() => _loggedIn = prefs.getString('ix_token') != null);
  }

  Future<void> _logout() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('ix_token');
    await prefs.remove('ix_refresh');
    if (mounted) setState(() => _loggedIn = false);
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    if (_loggedIn == null) {
      return Scaffold(body: Center(child: Text(AppStrings.get('loading', locale))));
    }
    if (_loggedIn == false) {
      return LoginScreen(
        onLoggedIn: () => setState(() => _loggedIn = true),
      );
    }
    final pages = [
      CatalogScreen(),
      const RfqScreen(),
      const OrdersScreen(),
      ProfileScreen(onToggleTheme: widget.onToggleTheme, onToggleLang: widget.onToggleLang, onLogout: _logout),
    ];
    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(AppStrings.get('appName', locale), style: const TextStyle(fontWeight: FontWeight.w900)),
            Text(AppStrings.get('tagline', locale), style: const TextStyle(fontSize: 11, color: Color(0xFF9DB8D9))),
          ],
        ),
        actions: [
          IconButton(icon: const Icon(Icons.brightness_6), onPressed: widget.onToggleTheme),
          IconButton(icon: const Icon(Icons.language), onPressed: widget.onToggleLang),
        ],
      ),
      body: IndexedStack(index: _index, children: pages),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (i) => setState(() => _index = i),
        destinations: [
          NavigationDestination(icon: const Icon(Icons.home), label: AppStrings.get('home', locale)),
          NavigationDestination(icon: const Icon(Icons.request_quote), label: AppStrings.get('rfqs', locale)),
          NavigationDestination(icon: const Icon(Icons.receipt_long), label: AppStrings.get('orders', locale)),
          NavigationDestination(icon: const Icon(Icons.person), label: AppStrings.get('profile', locale)),
        ],
      ),
    );
  }
}

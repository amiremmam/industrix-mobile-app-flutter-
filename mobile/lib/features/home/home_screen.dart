import 'package:flutter/material.dart';
import '../../app.dart';
import '../../core/api/api_client.dart';
import '../../core/api/repositories.dart';
import '../../core/l10n/app_strings.dart';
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

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    final pages = [
      CatalogScreen(),
      const RfqScreen(),
      const OrdersScreen(),
      ProfileScreen(onToggleTheme: widget.onToggleTheme, onToggleLang: widget.onToggleLang),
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

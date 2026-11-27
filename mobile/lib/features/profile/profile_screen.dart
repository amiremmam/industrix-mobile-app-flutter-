import 'package:flutter/material.dart';
import '../../core/l10n/app_strings.dart';

class ProfileScreen extends StatelessWidget {
  const ProfileScreen({super.key, required this.onToggleTheme, required this.onToggleLang, required this.onLogout});
  final VoidCallback onToggleTheme;
  final VoidCallback onToggleLang;
  final VoidCallback onLogout;

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        ListTile(leading: const Icon(Icons.brightness_6), title: Text(AppStrings.get('profile', locale)), onTap: onToggleTheme),
        ListTile(leading: const Icon(Icons.language), title: Text(AppStrings.get('tagline', locale)), onTap: onToggleLang),
        ListTile(leading: const Icon(Icons.logout), title: Text(AppStrings.get('logout', locale)), onTap: onLogout),
      ],
    );
  }
}

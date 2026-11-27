import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../core/api/api_client.dart';
import '../../core/l10n/app_strings.dart';

/// Login screen — stores JWT + refresh token securely via SharedPreferences
/// (migrate to flutter_secure_storage for production).
class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});
  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _email = TextEditingController();
  final _password = TextEditingController();
  bool _busy = false;

  Future<void> _login() async {
    setState(() => _busy = true);
    try {
      final data = await ApiClient().post('/auth/login', {'identifier': _email.text.trim(), 'password': _password.text}) as Map<String, dynamic>;
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('ix_token', data['accessToken'] as String);
      await prefs.setString('ix_refresh', data['refreshToken'] as String);
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final locale = Localizations.localeOf(context);
    return Scaffold(
      appBar: AppBar(title: Text(AppStrings.get('login', locale))),
      body: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(children: [
          TextField(controller: _email, decoration: InputDecoration(labelText: AppStrings.get('email', locale))),
          const SizedBox(height: 12),
          TextField(controller: _password, obscureText: true, decoration: InputDecoration(labelText: AppStrings.get('password', locale))),
          const SizedBox(height: 20),
          SizedBox(width: double.infinity, child: ElevatedButton(onPressed: _busy ? null : _login, child: Text(AppStrings.get('login', locale)))),
        ]),
      ),
    );
  }
}

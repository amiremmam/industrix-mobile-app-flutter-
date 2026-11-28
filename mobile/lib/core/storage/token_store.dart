import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Secure persistence for credentials and runtime configuration.
///
/// Only secrets (the backend access token and the rotating refresh token) are
/// written here; both live in the platform keystore. Non-secret preferences
/// (theme, language) stay in SharedPreferences and are read through a separate
/// path, so a keystore failure never traps the UI in a loading state.
///
/// Tokens live in the platform keystore (Android Keystore / iOS Keychain) via
/// `flutter_secure_storage` — never in plain SharedPreferences. A one-time
/// migration moves any legacy plaintext values and deletes them.
abstract class TokenStore {
  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> delete(String key);
}

class SecureTokenStore implements TokenStore {
  SecureTokenStore({FlutterSecureStorage? storage})
      : _storage = storage ??
            const FlutterSecureStorage(
              aOptions: AndroidOptions(encryptedSharedPreferences: true),
              iOptions: IOSOptions(accessibility: KeychainAccessibility.first_unlock),
            );

  final FlutterSecureStorage _storage;

  /// Keys that used to be stored unencrypted in SharedPreferences.
  static const legacyKeys = ['ix_token', 'ix_refresh'];

  /// Moves legacy plaintext tokens into the keystore and deletes the originals.
  Future<void> migrateLegacy() async {
    final prefs = await SharedPreferences.getInstance();
    for (final key in legacyKeys) {
      final legacy = prefs.getString(key);
      if (legacy == null) continue;
      if (await _storage.read(key: key) == null) {
        await _storage.write(key: key, value: legacy);
      }
      await prefs.remove(key);
    }
  }

  @override
  Future<String?> read(String key) => _storage.read(key: key);

  @override
  Future<void> write(String key, String value) => _storage.write(key: key, value: value);

  @override
  Future<void> delete(String key) => _storage.delete(key: key);
}

/// In-memory store for tests (never used in production flows).
class MemoryTokenStore implements TokenStore {
  MemoryTokenStore([Map<String, String>? seed]) : _values = {...?seed};
  final Map<String, String> _values;
  @override
  Future<String?> read(String key) async => _values[key];
  @override
  Future<void> write(String key, String value) async => _values[key] = value;
  @override
  Future<void> delete(String key) async => _values.remove(key);
}

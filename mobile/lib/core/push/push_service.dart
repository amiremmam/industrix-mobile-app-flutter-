import 'dart:async';

import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';

import '../api/api_client.dart';

/// Foreground message handler. Must be a top-level function so the plugin can
/// call it from its own isolate entry point.
@pragma('vm:entry-point')
Future<void> firebaseMessagingBackgroundHandler(RemoteMessage message) async {
  // Deliberately empty: background notifications are rendered by the OS. Doing
  // work here would need Firebase.initializeApp in this isolate, which we avoid
  // unless a feature actually needs it.
  debugPrint('background notification: ${message.messageId}');
}

/// Firebase Cloud Messaging wiring.
///
///  * registers the device token with the backend (`POST /devices`),
///  * refreshes it when Firebase rotates it,
///  * turns a notification tap into an in-app route.
///
/// Nothing here is allowed to break the app: a denied permission or a missing
/// Firebase project is reported and ignored.
class PushService {
  PushService({required ApiClient api, required this.onOpen}) : _api = api;

  final ApiClient _api;
  final void Function(String route) onOpen;
  StreamSubscription<String>? _tokenRefresh;
  StreamSubscription<RemoteMessage>? _onMessageOpened;
  bool _started = false;

  static const _channel = 'industrix_default';

  Future<void> register() async {
    if (_started) return;
    _started = true;
    try {
      final messaging = FirebaseMessaging.instance;

      final settings = await messaging.requestPermission(
        alert: true,
        badge: true,
        sound: true,
      );
      if (settings.authorizationStatus == AuthorizationStatus.denied) {
        debugPrint('Push notifications denied by the user');
        return;
      }

      // Android 8+ requires an explicit high-importance channel for delivery.
      if (defaultTargetPlatform == TargetPlatform.android) {
        await messaging.setForegroundNotificationPresentationOptions(
          alert: true,
          badge: true,
          sound: true,
        );
      }

      final token = await messaging.getToken();
      if (token != null && token.isNotEmpty) {
        await _sendToken(token);
      }

      _tokenRefresh = messaging.onTokenRefresh.listen((fresh) {
        // Fire-and-forget: a failed refresh is retried on the next launch.
        _sendToken(fresh).catchError((_) {});
      });

      _onMessageOpened =
          FirebaseMessaging.onMessageOpenedApp.listen((message) => _open(message));

      // A notification tapped while the app was terminated.
      final initial = await messaging.getInitialMessage();
      if (initial != null) _open(initial);

      debugPrint('Push registered on channel $_channel');
    } catch (e) {
      // No Firebase config, no Play Services, or a plugin error: continue.
      debugPrint('Push registration skipped: $e');
    }
  }

  Future<void> _sendToken(String token) async {
    try {
      await _api.post('/devices', {
        'push_token': token,
        'platform': defaultTargetPlatform.name,
      });
    } catch (e) {
      debugPrint('Device token registration failed: $e');
    }
  }

  void _open(RemoteMessage message) {
    // The backend puts the destination in `data.route` so the same payload works
    // for notification and data messages.
    final route = message.data['route']?.toString();
    if (route != null && route.isNotEmpty) onOpen(route);
  }

  Future<void> unregister() async {
    await _tokenRefresh?.cancel();
    await _onMessageOpened?.cancel();
    _tokenRefresh = null;
    _onMessageOpened = null;
    _started = false;
    try {
      await FirebaseMessaging.instance.deleteToken();
    } catch (_) {
      // Nothing to clean up when Firebase is unavailable.
    }
  }
}

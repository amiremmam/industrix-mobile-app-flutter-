import 'package:flutter/material.dart';

import 'app.dart';
import 'core/firebase/firebase_bootstrap.dart';

/// Entry point.
///
/// WidgetsFlutterBinding comes first so Crashlytics can attach to the very first
/// frame. Firebase initialisation failures are recorded, not fatal: the app opens
/// and explains the problem on the sign-in screen.
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final firebase = await FirebaseBootstrap.ensureInitialised();
  runApp(IndustrixApp(firebaseReady: firebase.available, firebaseIssue: firebase.reason));
}

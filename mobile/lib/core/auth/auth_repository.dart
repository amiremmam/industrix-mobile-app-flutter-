import 'package:firebase_auth/firebase_auth.dart';

import '../api/api_client.dart';

/// Everything that can happen during sign-in, expressed as data so the UI can
/// show a specific message and a specific next action.
enum AuthFailure {
  notConfigured,
  invalidCredentials,
  emailNotVerified,
  accountSuspended,
  noAccount,
  weakPassword,
  emailAlreadyInUse,
  network,
  tooManyRequests,
  unknown,
}

class AuthException implements Exception {
  AuthException(this.failure, this.message, {this.retryable = false});

  final AuthFailure failure;
  final String message;
  final bool retryable;

  @override
  String toString() => 'AuthException($failure): $message';
}

/// The signed-in identity as the backend sees it.
class AuthSession {
  const AuthSession({
    required this.userId,
    required this.fullName,
    required this.email,
    required this.accessToken,
    this.refreshToken,
    required this.accountType,
    required this.accountState,
    required this.roles,
    required this.verified,
    required this.missing,
  });

  final int userId;
  final String fullName;
  final String? email;
  final String accessToken;

  /// The rotating session token. It is never displayed and never leaves the
  /// keystore via the UI; without it the client cannot renew an expired access
  /// token, which is why it is persisted alongside it.
  final String? refreshToken;
  final String accountType;
  final String accountState;
  final List<String> roles;
  final bool verified;
  final List<String> missing;

  bool get profileIncomplete =>
      accountState == 'profile_incomplete' || accountState == 'new';

  factory AuthSession.fromJson(Map<String, dynamic> json) {
    final user = (json['user'] as Map?)?.cast<String, dynamic>() ?? const {};
    final onboarding =
        (json['onboarding'] as Map?)?.cast<String, dynamic>() ?? const {};
    final company = (onboarding['company'] as Map?)?.cast<String, dynamic>();
    return AuthSession(
      userId: (user['id'] as num?)?.toInt() ?? 0,
      fullName: (user['full_name'] as String?) ?? '',
      email: user['email'] as String?,
      accessToken: (json['accessToken'] as String?) ?? '',
      refreshToken: json['refreshToken'] as String?,
      accountType: (user['account_type'] as String?) ?? 'buyer',
      accountState: (user['account_state'] as String?) ?? 'profile_incomplete',
      roles: ((user['roles'] as List?) ?? const []).cast<String>(),
      verified: (company?['verification_status'] as String?) == 'verified',
      missing: ((onboarding['missing'] as List?) ?? const []).cast<String>(),
    );
  }
}

/// The authentication contract the UI depends on. `AuthRepository` is the real
/// implementation; tests supply a fake so widget tests never need Firebase.
abstract class AuthGateway {
  Future<void> signUp({
    required String email,
    required String password,
    required String fullName,
    required String accountType,
  });
  Future<AuthSession> completeSignUp();
  Future<AuthSession> signIn({required String email, required String password});
  Future<void> sendPasswordReset(String email);
  Future<void> resendVerificationEmail();
  Future<AuthSession?> restore();
  Future<void> signOut();
}

/// Account creation, sign-in, verification and password reset.
///
/// Firebase owns the credential. The backend owns the account: after every
/// Firebase call we exchange the ID token for a backend session, so roles and
/// permissions always come from PostgreSQL and never from the client.
class AuthRepository implements AuthGateway {
  AuthRepository({required ApiClient api, FirebaseAuth? auth})
      // ignore: prefer_initializers_generic_type_arguments
      : _api = api,
        _auth = auth ?? FirebaseAuth.instance;

  final ApiClient _api;
  final FirebaseAuth _auth;

  bool get firebaseAvailable {
    try {
      _auth.currentUser;
      return true;
    } on FirebaseException {
      return false;
    } catch (_) {
      return false;
    }
  }

  /// Step 1 of signup: create the Firebase account, then send the verification
  /// email. The backend account is created only after the email is verified.
  Future<void> signUp({
    required String email,
    required String password,
    required String fullName,
    required String accountType,
  }) async {
    try {
      final cred = await _auth.createUserWithEmailAndPassword(
        email: email,
        password: password,
      );
      await cred.user?.updateDisplayName(fullName);
      await cred.user?.sendEmailVerification();
      // Remembered so the app can complete the account after verification
      // without asking the user to re-type anything.
      await _api.store.write(_pendingTypeKey, accountType);
    } on FirebaseAuthException catch (e) {
      throw _mapFirebase(e);
    }
  }

  /// Step 2 of signup: called after the user taps "I verified my email".
  /// Creates the PostgreSQL account, which starts as `profile_incomplete`.
  Future<AuthSession> completeSignUp() async {
    final user = _auth.currentUser;
    if (user == null) {
      throw AuthException(AuthFailure.noAccount, 'No pending Firebase session.');
    }
    await user.reload();
    final refreshed = _auth.currentUser;
    if (refreshed == null || !refreshed.emailVerified) {
      throw AuthException(
        AuthFailure.emailNotVerified,
        'Your email is not verified yet.',
      );
    }
    final idToken = await refreshed.getIdToken(true);
    if (idToken == null) {
      throw AuthException(AuthFailure.unknown, 'Could not get a Firebase token.');
    }
    final accountType = await _api.store.read(_pendingTypeKey) ?? 'buyer';
    final data = await _postAuth('/auth/firebase', {
      'idToken': idToken,
      'create': true,
      'account_type': accountType,
    });
    await _api.store.delete(_pendingTypeKey);
    await _persist(data);
    return data;
  }

  /// Sign in with an existing account.
  Future<AuthSession> signIn({required String email, required String password}) async {
    try {
      final cred = await _auth.signInWithEmailAndPassword(
        email: email,
        password: password,
      );
      final user = cred.user!;
      await user.reload();
      if (!(_auth.currentUser?.emailVerified ?? false)) {
        // Keep the Firebase session so the user can resend the verification
        // email, but do not create or enter an account.
        throw AuthException(
          AuthFailure.emailNotVerified,
          'Verify your email address, then sign in again.',
        );
      }
      final idToken = await _auth.currentUser!.getIdToken(true);
      final data = await _postAuth('/auth/firebase', {
        'idToken': idToken,
        'create': false,
      });
      await _persist(data);
      return data;
    } on FirebaseAuthException catch (e) {
      throw _mapFirebase(e);
    }
  }

  Future<void> sendPasswordReset(String email) async {
    try {
      await _auth.sendPasswordResetEmail(email: email);
    } on FirebaseAuthException catch (e) {
      throw _mapFirebase(e);
    }
  }

  Future<void> resendVerificationEmail() async {
    final user = _auth.currentUser;
    if (user == null) {
      throw AuthException(AuthFailure.noAccount, 'Sign in again first.');
    }
    await user.sendEmailVerification();
  }

  /// Restores a session on app start. Returns null when there is nothing to
  /// restore (no Firebase user or no backend token), never throws for "empty".
  Future<AuthSession?> restore() async {
    try {
      final user = _auth.currentUser;
      if (user == null) return null;
      if (!user.emailVerified) {
        throw AuthException(
          AuthFailure.emailNotVerified,
          'Verify your email address to continue.',
        );
      }
      final idToken = await user.getIdToken();
      if (idToken == null) return null;
      // One call: the backend verifies the Firebase token, guarantees the
      // PostgreSQL account exists and mints its own short-lived access token.
      final session = await _postAuth('/auth/firebase', {
        'idToken': idToken,
        'create': false,
      });
      await _persist(session);
      return session;
    } on AuthException {
      rethrow;
    } catch (_) {
      return null;
    }
  }

  Future<void> signOut() async {
    try {
      await _auth.signOut();
    } catch (_) {
      // Offline sign-out must still clear local credentials.
    }
    await _api.store.delete(ApiClient.tokenKey);
    await _api.store.delete(ApiClient.refreshKey);
  }

  static const _pendingTypeKey = 'ix_pending_account_type';

  Future<void> _persist(AuthSession session) async {
    await _api.store.write(ApiClient.tokenKey, session.accessToken);
    // Previously only the access token was stored, so `ApiClient._refresh()`
    // always found an empty refresh token, returned false, and every session died
    // at the 15-minute access-token expiry. A rotated token replaces the old one;
    // if the server did not return one, delete rather than keep a stale value.
    final refresh = session.refreshToken;
    if (refresh != null && refresh.isNotEmpty) {
      await _api.store.write(ApiClient.refreshKey, refresh);
    } else {
      await _api.store.delete(ApiClient.refreshKey);
    }
  }

  Future<AuthSession> _postAuth(String path, Map<String, dynamic> body) async {
    try {
      final data = await _api.post(path, body) as Map<String, dynamic>;
      return AuthSession.fromJson(data);
    } on ApiException catch (e) {
      throw _mapApi(e);
    } catch (e) {
      throw AuthException(
        AuthFailure.network,
        'Could not reach INDUSTRIX. Check your connection and retry.',
        retryable: true,
      );
    }
  }

  AuthException _mapApi(ApiException e) {
    final code = e.code ?? '';
    switch (code) {
      case 'EMAIL_NOT_VERIFIED':
        return AuthException(
          AuthFailure.emailNotVerified,
          'Verify your email address, then try again.',
        );
      case 'FORBIDDEN':
        return AuthException(
          AuthFailure.accountSuspended,
          e.message.isNotEmpty ? e.message : 'This account cannot sign in.',
        );
      case 'UNAUTHORIZED':
        return AuthException(
          AuthFailure.noAccount,
          'No INDUSTRIX account uses this email yet.',
        );
      case 'CONFLICT':
        return AuthException(AuthFailure.emailAlreadyInUse, e.message);
      case 'AUTH_NOT_CONFIGURED':
        return AuthException(
          AuthFailure.notConfigured,
          'This build cannot sign in: the server has no Firebase project configured.',
        );
      case 'RATE_LIMITED':
        return AuthException(
          AuthFailure.tooManyRequests,
          'Too many attempts. Wait a minute and retry.',
          retryable: true,
        );
      default:
        if (e.statusCode >= 500) {
          return AuthException(
            AuthFailure.network,
            'The server is unavailable right now. Retry shortly.',
            retryable: true,
          );
        }
        return AuthException(AuthFailure.unknown, e.message);
    }
  }

  AuthException _mapFirebase(FirebaseAuthException e) {
    switch (e.code) {
      case 'invalid-credential':
      case 'wrong-password':
      case 'user-not-found':
      case 'invalid-email':
        return AuthException(
          AuthFailure.invalidCredentials,
          'Email or password is incorrect.',
        );
      case 'user-disabled':
        return AuthException(
          AuthFailure.accountSuspended,
          'This account has been disabled.',
        );
      case 'email-already-in-use':
        return AuthException(
          AuthFailure.emailAlreadyInUse,
          'This email already has an account. Sign in instead.',
        );
      case 'weak-password':
        return AuthException(
          AuthFailure.weakPassword,
          'Choose a stronger password (at least 8 characters).',
        );
      case 'too-many-requests':
        return AuthException(
          AuthFailure.tooManyRequests,
          'Too many attempts. Wait a few minutes.',
          retryable: true,
        );
      case 'network-request-failed':
        return AuthException(
          AuthFailure.network,
          'No connection. Check your network and retry.',
          retryable: true,
        );
      default:
        return AuthException(AuthFailure.unknown, e.message ?? e.code);
    }
  }
}

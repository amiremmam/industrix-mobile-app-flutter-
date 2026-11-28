# Flutter engine + plugins
-keep class io.flutter.** { *; }
-dontwarn io.flutter.embedding.**
# shared_preferences uses no reflection-heavy APIs; default rules suffice.

# flutter_secure_storage — keep the plugin + crypto classes (reflection/R8).
-keep class com.it_nomads.fluttersecurestorage.** { *; }
-keep class androidx.security.crypto.** { *; }

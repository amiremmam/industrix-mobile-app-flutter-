import 'package:flutter/material.dart';

/// Centralized localization. Add keys here — never hardcode UI strings.
abstract class AppStrings {
  static const _ar = {
    'appName': 'INDUSTRIX',
    'tagline': 'السوق الصناعي المتكامل',
    'home': 'الرئيسية',
    'catalog': 'المنتجات',
    'services': 'الخدمات',
    'rfqs': 'طلبات الأسعار',
    'orders': 'الطلبات',
    'profile': 'الحساب',
    'searchHint': 'ابحث عن منتج أو خدمة أو شركة…',
    'login': 'دخول',
    'logout': 'خروج',
    'email': 'البريد الإلكتروني',
    'password': 'كلمة المرور',
    'retry': 'إعادة المحاولة',
    'offline': 'تعذر الاتصال بالخادم. تحقق من الإنترنت وحاول مجدداً.',
    'noResults': 'لا توجد نتائج',
    'loading': 'جارٍ التحميل…',
    'createRfq': 'طلب عرض سعر جديد',
    'title': 'العنوان',
    'companyId': 'معرف الشركة',
    'itemsHint': 'صنف;كمية في كل سطر',
    'create': 'إنشاء',
    'saved': 'تم الحفظ',
  };
  static const _en = {
    'appName': 'INDUSTRIX',
    'tagline': 'The Integrated Industrial Market',
    'home': 'Home',
    'catalog': 'Products',
    'services': 'Services',
    'rfqs': 'RFQs',
    'orders': 'Orders',
    'profile': 'Account',
    'searchHint': 'Search products, services, companies…',
    'login': 'Login',
    'logout': 'Logout',
    'email': 'Email',
    'password': 'Password',
    'retry': 'Retry',
    'offline': 'Cannot reach the server. Check your connection and retry.',
    'noResults': 'No results',
    'loading': 'Loading…',
    'createRfq': 'New RFQ',
    'title': 'Title',
    'companyId': 'Company ID',
    'itemsHint': 'description;qty per line',
    'create': 'Create',
    'saved': 'Saved',
  };
  static String get(String key, Locale locale) {
    final map = locale.languageCode == 'en' ? _en : _ar;
    return map[key] ?? _ar[key] ?? key;
  }
}

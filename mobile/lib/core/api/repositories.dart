import 'api_client.dart';

/// Paged envelope returned by every list endpoint: {data, page, limit, total}.
class Paged {
  Paged({required this.items, required this.page, required this.limit, required this.total});
  final List<dynamic> items;
  final int page;
  final int limit;
  final int total;

  factory Paged.from(dynamic envelope) {
    final map = envelope is Map<String, dynamic> ? envelope : <String, dynamic>{};
    return Paged(
      items: (map['data'] as List?) ?? const [],
      page: (map['page'] as num?)?.toInt() ?? 1,
      limit: (map['limit'] as num?)?.toInt() ?? 20,
      total: (map['total'] as num?)?.toInt() ?? 0,
    );
  }
}

class CatalogRepository {
  CatalogRepository(this._api);
  final ApiClient _api;

  Future<Paged> products({String? q, int page = 1, int? taxonomyNodeId}) async {
    final qs = Uri(queryParameters: {
      'page': '$page',
      'limit': '20',
      if (q != null && q.trim().isNotEmpty) 'q': q.trim(),
      if (taxonomyNodeId != null) 'taxonomy_node_id': '$taxonomyNodeId',
    }).query;
    return Paged.from(await _api.get('/products?$qs'));
  }

  Future<Map<String, dynamic>> product(int id) async =>
      (await _api.get('/products/$id')) as Map<String, dynamic>;

  Future<Paged> services({int page = 1}) async => Paged.from(await _api.get('/services?page=$page&limit=20'));

  Future<Paged> companies({int page = 1}) async => Paged.from(await _api.get('/companies?page=$page&limit=20'));

  Future<Paged> taxonomyRoots() async => Paged.from(await _api.get('/taxonomy?scheme=product&level=1'));
}

class TradingRepository {
  TradingRepository(this._api);
  final ApiClient _api;

  Future<Paged> rfqs({int page = 1}) async => Paged.from(await _api.get('/rfqs?page=$page&limit=20'));

  Future<Map<String, dynamic>> rfq(int id) async => (await _api.get('/rfqs/$id')) as Map<String, dynamic>;

  Future<Paged> orders({int page = 1}) async => Paged.from(await _api.get('/orders?page=$page&limit=20'));

  Future<Map<String, dynamic>> createRfq(Map<String, dynamic> body) async =>
      (await _api.post('/rfqs', body)) as Map<String, dynamic>;

  Future<Paged> notifications() async => Paged.from(await _api.get('/notifications?limit=50'));

  Future<void> markNotificationsRead() async => _api.patch('/notifications/read', {});
}

class AuthRepository {
  AuthRepository(this._api);
  final ApiClient _api;

  /// Calls /me — returns the profile + companies for the current token.
  Future<Map<String, dynamic>> me() async => (await _api.get('/me')) as Map<String, dynamic>;
}

import 'api_client.dart';

class CatalogRepository {
  CatalogRepository(this._api);
  final ApiClient _api;

  Future<List<dynamic>> products({String? q, int page = 1}) async {
    final qs = Uri(queryParameters: {'page': '$page', 'limit': '20', if (q != null && q.isNotEmpty) 'q': q}).query;
    final data = await _api.get('/products?$qs') as Map<String, dynamic>;
    return (data['data'] as List).cast<dynamic>();
  }

  Future<dynamic> product(int id) => _api.get('/products/$id');
  Future<List<dynamic>> services() async {
    final data = await _api.get('/services?limit=20') as Map<String, dynamic>;
    return (data['data'] as List).cast<dynamic>();
  }
}

class TradingRepository {
  TradingRepository(this._api);
  final ApiClient _api;

  Future<List<dynamic>> rfqs() async {
    final data = await _api.get('/rfqs?limit=20') as Map<String, dynamic>;
    return (data['data'] as List).cast<dynamic>();
  }

  Future<List<dynamic>> orders() async {
    final data = await _api.get('/orders?limit=20') as Map<String, dynamic>;
    return (data['data'] as List).cast<dynamic>();
  }

  Future<dynamic> createRfq(Map<String, dynamic> body) => _api.post('/rfqs', body);
}

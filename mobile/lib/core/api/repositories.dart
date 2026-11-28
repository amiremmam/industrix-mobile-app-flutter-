import 'api_client.dart';

/// Paged envelope returned by every list endpoint: {data, page, limit, total}.
class Paged {
  Paged({required this.items, required this.page, required this.limit, required this.total});
  final List<dynamic> items;
  final int page;
  final int limit;
  final int total;

  /// Accepts a full envelope `{data, page, limit, total}` or a bare list.
  factory Paged.from(dynamic envelope) {
    if (envelope is List) {
      return Paged(items: envelope, page: 1, limit: envelope.length, total: envelope.length);
    }
    final map = envelope is Map<String, dynamic> ? envelope : <String, dynamic>{};
    final items = (map['data'] as List?) ?? const [];
    return Paged(
      items: items,
      page: (map['page'] as num?)?.toInt() ?? 1,
      limit: (map['limit'] as num?)?.toInt() ?? 20,
      total: (map['total'] as num?)?.toInt() ?? items.length,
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
    return Paged.from(await _api.getEnvelope('/products?$qs'));
  }

  Future<Map<String, dynamic>> product(int id) async =>
      (await _api.get('/products/$id')) as Map<String, dynamic>;

  Future<Paged> services({int page = 1}) async => Paged.from(await _api.getEnvelope('/services?page=$page&limit=20'));

  Future<Paged> companies({int page = 1}) async => Paged.from(await _api.getEnvelope('/companies?page=$page&limit=20'));

  Future<Paged> taxonomyRoots() async => Paged.from(await _api.getEnvelope('/taxonomy?scheme=product&level=1'));
}

class TradingRepository {
  TradingRepository(this._api);
  final ApiClient _api;

  Future<Paged> rfqs({int page = 1}) async => Paged.from(await _api.getEnvelope('/rfqs?page=$page&limit=20'));

  Future<Map<String, dynamic>> rfq(int id) async => (await _api.get('/rfqs/$id')) as Map<String, dynamic>;

  Future<Paged> orders({int page = 1}) async => Paged.from(await _api.getEnvelope('/orders?page=$page&limit=20'));

  /// One order with its items, status history and shipments.
  Future<Map<String, dynamic>> order(int id) async => (await _api.get('/orders/$id')) as Map<String, dynamic>;

  /// Shipments visible to the caller (scoped server-side by company).
  Future<Paged> shipments({int page = 1}) async => Paged.from(await _api.getEnvelope('/shipments?page=$page&limit=20'));

  /// Book a carrier for an order. Only an officer of a trading party may do this.
  Future<Map<String, dynamic>> bookShipment(int orderId, Map<String, dynamic> body) async =>
      (await _api.post('/orders/$orderId/shipments', body)) as Map<String, dynamic>;

  /// Progress a shipment. `delivered` is intentionally absent: it is reached only
  /// through [confirmDelivery], which needs the recipient's OTP.
  Future<Map<String, dynamic>> shipmentEvent(int shipmentId, String status, {String? note}) async =>
      (await _api.post('/shipments/$shipmentId/events', {'status': status, if (note != null) 'note': note}))
          as Map<String, dynamic>;

  /// Confirm receipt with the delivery code. The server refuses this for anyone
  /// who is not the receiving company.
  Future<Map<String, dynamic>> confirmDelivery(int shipmentId, String otp) async =>
      (await _api.post('/shipments/$shipmentId/proof', {'otp': otp})) as Map<String, dynamic>;

  Future<Map<String, dynamic>> createRfq(Map<String, dynamic> body) async =>
      (await _api.post('/rfqs', body)) as Map<String, dynamic>;

  /// The buyer's comparison view for an RFQ (parties only, server-enforced).
  Future<Map<String, dynamic>> compare(int rfqId) async =>
      (await _api.get('/rfqs/$rfqId/compare')) as Map<String, dynamic>;

  /// Award an RFQ by accepting one quote. The server creates the order and
  /// refuses a second award; the client cannot bypass that.
  Future<Map<String, dynamic>> acceptQuote(int quoteId) async =>
      (await _api.post('/quotes/$quoteId/accept', {})) as Map<String, dynamic>;

  Future<Paged> notifications() async => Paged.from(await _api.getEnvelope('/notifications?limit=50'));

  Future<void> markNotificationsRead() async => _api.patch('/notifications/read-all', {});
}

class AuthRepository {
  AuthRepository(this._api);
  final ApiClient _api;

  /// Calls /me — returns the profile + companies for the current token.
  Future<Map<String, dynamic>> me() async => (await _api.get('/me')) as Map<String, dynamic>;
}

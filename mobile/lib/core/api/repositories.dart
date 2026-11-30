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

/// Phase 1 — installation and consultation work.
///
/// Nothing here decides who may act: the server refuses a buyer performing a
/// provider-only step, a foreign company reading someone else's order, and the
/// `tech_receipt -> warranty` move while no warranty period is configured. The
/// client's job is to offer only what the caller could plausibly do, not to enforce.
class ServicesRepository {
  ServicesRepository(this._api);
  final ApiClient _api;

  /// Orders the caller's companies are a party to (as buyer or as provider).
  Future<Paged> orders({String? kind}) async => Paged.from(
      await _api.getEnvelope('/service-orders?limit=200${kind == null ? '' : '&kind=$kind'}'));

  /// One order with its status trail.
  Future<Map<String, dynamic>> order(int id, {String kind = 'installation'}) async =>
      (await _api.get('/service-orders/$id?kind=$kind')) as Map<String, dynamic>;

  /// Advance an order. The server's transition table decides whether this is legal.
  Future<Map<String, dynamic>> setStatus(int id, String status,
          {String kind = 'installation', String? note, String? scheduledFor}) async =>
      (await _api.patch('/service-orders/$id/status?kind=$kind', {
        'status': status,
        if (note != null) 'note': note,
        if (scheduledFor != null) 'scheduled_for': scheduledFor,
      })) as Map<String, dynamic>;

  /// The caller's own capability, or null when it has declared none.
  Future<Map<String, dynamic>?> myCapability({int? companyId}) async {
    final data = await _api.get('/providers/me${companyId == null ? '' : '?company_id=$companyId'}');
    return data == null ? null : data as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> declareCapability(Map<String, dynamic> body) async =>
      (await _api.post('/providers/me', body)) as Map<String, dynamic>;

  /// Open requests this provider is eligible for. 403 without `services.provide`.
  Future<Paged> openRequests({String? capability}) async => Paged.from(await _api
      .getEnvelope('/service-requests${capability == null ? '' : '?capability=$capability'}'));

  Future<Map<String, dynamic>> makeOffer(int requestId, Map<String, dynamic> body) async =>
      (await _api.post('/service-requests/$requestId/offers', body)) as Map<String, dynamic>;

  /// Award a request. `offer_id` makes the server record the source as
  /// `marketplace_offer`, which is why the client does not send `source` itself.
  Future<Map<String, dynamic>> award(int requestId,
          {required int providerCompanyId, int? offerId, num? amount}) async =>
      (await _api.post('/service-requests/$requestId/assign', {
        'provider_company_id': providerCompanyId,
        if (offerId != null) 'offer_id': offerId,
        if (amount != null) 'amount': amount,
      })) as Map<String, dynamic>;
}

/// Phase 2 — hub consolidation, from the outside.
///
/// A buyer never operates a hub: it needs to know *where its goods are*, which is the
/// legs of one journey. The hub operator's own surface (receiving, inspection,
/// consolidation) is deliberately not modelled here yet — a screen that no demo
/// account can actually use would be a screen claiming a capability that is not wired.
class HubsRepository {
  HubsRepository(this._api);
  final ApiClient _api;

  /// Public hub directory: a hub's existence is not a secret.
  Future<Paged> locations({int? governorateId}) async => Paged.from(await _api
      .getEnvelope('/hub-locations${governorateId == null ? '' : '?governorate_id=$governorateId'}'));

  /// One journey, however many stops. Each leg carries `leg_number` and `current`.
  Future<Map<String, dynamic>> legs(int shipmentId) async =>
      (await _api.get('/shipments/$shipmentId/legs')) as Map<String, dynamic>;

  /// The hub receipt for a shipment, as the buyer sees it: state and counts, not the
  /// hub's internal notes or evidence.
  Future<Map<String, dynamic>> receipt(int receiptId) async =>
      (await _api.get('/hub-receipts/$receiptId')) as Map<String, dynamic>;

  /// Operator-side stock list. 403 without `hub.operate`.
  Future<Paged> stock() async => Paged.from(await _api.getEnvelope('/hub-stock'));
}

class AuthRepository {
  AuthRepository(this._api);
  final ApiClient _api;

  /// Calls /me — returns the profile + companies for the current token.
  Future<Map<String, dynamic>> me() async => (await _api.get('/me')) as Map<String, dynamic>;
}

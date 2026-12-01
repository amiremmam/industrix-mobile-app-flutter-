import 'dart:typed_data';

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

  Future<Map<String, dynamic>> companyRatings(int id) async =>
      (await _api.get('/companies/$id/ratings')) as Map<String, dynamic>;

  Future<Paged> taxonomyRoots() async => Paged.from(await _api.getEnvelope('/taxonomy/nodes?scheme=product&parent_id=null'));
}

class ModerationRepository {
  ModerationRepository(this._api);
  final ApiClient _api;

  Future<Map<String, dynamic>> reportContent(String kind, int id, String reason) async =>
      (await _api.post('/reports', {'target_kind': kind, 'target_id': id, 'reason': reason})) as Map<String, dynamic>;

  Future<Paged> reports(String status, {int page = 1}) async =>
      Paged.from(await _api.getEnvelope('/admin/reports?status=$status&page=$page&limit=20'));

  Future<Map<String, dynamic>> report(int id) async =>
      (await _api.get('/reports/$id')) as Map<String, dynamic>;

  Future<Map<String, dynamic>> companyIntegrity(int companyId) async =>
      (await _api.get('/admin/integrity/companies/$companyId')) as Map<String, dynamic>;

  Future<void> setReportStatus(int id, String status, String resolution) async {
    await _api.patch('/admin/reports/$id', {'status': status, 'resolution': resolution});
  }

  Future<void> decideRating(int id, String action, String reason) async {
    await _api.post('/admin/moderation/decisions', {
      'target_kind': 'rating', 'target_id': id, 'action': action, 'reason': reason,
    });
  }

  Future<void> archiveReportedProduct(int reportId, String resolution) async {
    await _api.post('/admin/reports/$reportId/archive-product', {'resolution': resolution});
  }
}

class SupplierOffersRepository {
  SupplierOffersRepository(this._api);
  final ApiClient _api;

  Future<Paged> offers(int companyId, {int page = 1}) async =>
      Paged.from(await _api.getEnvelope('/companies/$companyId/offers?page=$page&limit=20'));

  Future<Map<String, dynamic>> createOffer(Map<String, dynamic> body) async =>
      (await _api.post('/offers', body)) as Map<String, dynamic>;
}

class InterestsRepository {
  InterestsRepository(this._api);
  final ApiClient _api;

  Future<Map<String, dynamic>> profile(int companyId) async =>
      (await _api.get('/companies/$companyId/interests')) as Map<String, dynamic>;

  Future<Map<String, dynamic>> update(int companyId, Map<String, dynamic> changes) async =>
      (await _api.patch('/companies/$companyId/interests', changes)) as Map<String, dynamic>;

  Future<List<dynamic>> categories(String query) async =>
      (await _api.get('/taxonomy/nodes?scheme=product&q=${Uri.encodeQueryComponent(query)}')) as List<dynamic>;

  Future<List<dynamic>> governorates() async =>
      (await _api.get('/geo/governorates')) as List<dynamic>;
}

class TradingRepository {
  TradingRepository(this._api);
  final ApiClient _api;

  Future<Paged> rfqs({int page = 1}) async => Paged.from(await _api.getEnvelope('/rfqs?page=$page&limit=20'));

  Future<Map<String, dynamic>> rfq(int id) async => (await _api.get('/rfqs/$id')) as Map<String, dynamic>;

  Future<Paged> orders({int page = 1}) async => Paged.from(await _api.getEnvelope('/orders?page=$page&limit=20'));

  /// One order with its items, status history and shipments.
  Future<Map<String, dynamic>> order(int id) async => (await _api.get('/orders/$id')) as Map<String, dynamic>;

  Future<List<Map<String, dynamic>>> disputes(int orderId) async {
    final data = await _api.get('/orders/$orderId/disputes') as List;
    return data.cast<Map<String, dynamic>>();
  }

  Future<Map<String, dynamic>> dispute(int id) async =>
      (await _api.get('/disputes/$id')) as Map<String, dynamic>;

  Future<Map<String, dynamic>> addDisputeNote(int id, String note) async =>
      (await _api.post('/disputes/$id/evidence', {'kind': 'note', 'note': note})) as Map<String, dynamic>;

  Future<Map<String, dynamic>> uploadEvidenceFile(Uint8List bytes, String filename, String mimeType) async =>
      (await _api.uploadFile('/files', bytes: bytes, filename: filename, mimeType: mimeType)) as Map<String, dynamic>;

  Future<Map<String, dynamic>> addDisputeFile(int id, int fileId) async =>
      (await _api.post('/disputes/$id/evidence', {'kind': 'file', 'file_id': fileId})) as Map<String, dynamic>;

  Future<Map<String, dynamic>> openDispute(int orderId, String reason, String details) async =>
      (await _api.post('/orders/$orderId/disputes', {'reason': reason, 'details': details})) as Map<String, dynamic>;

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

  // ── Phase 3: negotiation ──────────────────────────────────────────────────
  // These read what the server already records: a thread of questions, an offer's
  // versions, and the events that moved the price. The client never decides what is
  // visible — a competitor's thread comes back as an empty list or a 404, and this
  // layer has no way to ask for it.

  /// Clarifications visible to the caller. A thread addressed to another supplier is
  /// simply absent, so the screen cannot leak it by accident.
  Future<List<Map<String, dynamic>>> clarifications(int rfqId) async {
    final data = await _api.get('/rfqs/$rfqId/clarifications') as List;
    return data.cast<Map<String, dynamic>>();
  }

  Future<Map<String, dynamic>> askClarification(int rfqId, String body, {int? quoteId}) async =>
      (await _api.post('/rfqs/$rfqId/clarifications',
          {'body': body, if (quoteId != null) 'quote_id': quoteId})) as Map<String, dynamic>;

  Future<Map<String, dynamic>> answerClarification(int clarificationId, String answer) async =>
      (await _api.post('/clarifications/$clarificationId/answer', {'answer': answer}))
          as Map<String, dynamic>;

  /// Every version of a quote, oldest first, with the current head last.
  Future<List<Map<String, dynamic>>> quoteVersions(int quoteId) async {
    final data = await _api.get('/quotes/$quoteId/versions') as List;
    return data.cast<Map<String, dynamic>>();
  }

  /// The negotiation trail for an RFQ, scoped server-side to what the caller may see.
  Future<List<Map<String, dynamic>>> negotiation(int rfqId) async {
    final data = await _api.get('/rfqs/$rfqId/negotiation') as List;
    return data.cast<Map<String, dynamic>>();
  }

  /// Revise an offer. `expectedVersion` is sent so the server can refuse a stale
  /// write instead of silently overwriting someone else's revision.
  Future<Map<String, dynamic>> reviseQuote(int quoteId, Map<String, dynamic> body, {int? expectedVersion}) async =>
      (await _api.post('/quotes/$quoteId/revise',
          {...body, if (expectedVersion != null) 'expected_version': expectedVersion}))
          as Map<String, dynamic>;

  Future<Map<String, dynamic>> withdrawQuote(int quoteId, {String? note}) async =>
      (await _api.post('/quotes/$quoteId/withdraw', {if (note != null) 'note': note}))
          as Map<String, dynamic>;

  Future<Map<String, dynamic>> rejectQuote(int quoteId, String reason) async =>
      (await _api.post('/quotes/$quoteId/reject', {'reason': reason})) as Map<String, dynamic>;

  /// Close an RFQ without awarding it. The server rejects every live quote, so nothing
  /// is left dangling in `submitted`.
  Future<Map<String, dynamic>> closeRfq(int rfqId, {String? reason}) async =>
      (await _api.post('/rfqs/$rfqId/close', {if (reason != null) 'reason': reason}))
          as Map<String, dynamic>;

  Future<Paged> notifications() async => Paged.from(await _api.getEnvelope('/notifications?limit=50'));

  Future<void> markNotificationsRead() async => _api.patch('/notifications/read-all', {});

  // ── Phase 4: obligations and settlements ──────────────────────────────────
  // Read-only by design. Setting a commission rate or releasing a settlement is an
  // operator action (`finance.manage`), and it does not belong on a phone used by a
  // supplier or a buyer: a rate decided by accident on a handset is a rate that settles
  // wrong. The screens here only ever show what the server recorded.

  /// What is owed on one master order, with each obligation's basis.
  Future<Map<String, dynamic>> obligations(int masterOrderId) async =>
      (await _api.get('/finance/master-orders/$masterOrderId/obligations')) as Map<String, dynamic>;

  /// The append-only money trail for one master order.
  Future<List<Map<String, dynamic>>> financeEvents(int masterOrderId) async {
    final data = await _api.get('/finance/master-orders/$masterOrderId/events') as List;
    return data.cast<Map<String, dynamic>>();
  }

  /// The caller's own position: what they are owed and what they owe the platform.
  /// Two numbers, never one net figure — a single "balance" hides which side it is on.
  Future<Map<String, dynamic>> myFinance() async =>
      (await _api.get('/finance/me')) as Map<String, dynamic>;

  // ── Phase 5: conversations about an entity ────────────────────────────────
  // A thread is about a THING, not a pair of companies, so every call names the entity.
  // The client never sends a participant: membership is decided by the server from the
  // entity's own parties, and a `company_id` in a body would be ignored rather than
  // obeyed. That is why there is no `members` parameter here.

  /// Threads the caller is a member of, newest activity first, each with its unread count.
  Future<List<Map<String, dynamic>>> threads() async {
    final data = await _api.get('/conversations') as List;
    return data.cast<Map<String, dynamic>>();
  }

  /// Who can be talked to about an entity, and the threads the caller already has on it.
  Future<Map<String, dynamic>> entityThreads(String kind, int entityId) async =>
      (await _api.get('/entities/$kind/$entityId/conversations')) as Map<String, dynamic>;

  /// Open (or find) the thread about an entity. `counterpartyCompanyId` selects among the
  /// entity's parties; it cannot add one.
  Future<Map<String, dynamic>> openThread(String kind, int entityId, {int? counterpartyCompanyId}) async =>
      (await _api.post('/conversations', {
        'entity_kind': kind,
        'entity_id': entityId,
        if (counterpartyCompanyId != null) 'counterparty_company_id': counterpartyCompanyId,
      })) as Map<String, dynamic>;

  /// One thread with its messages. Fetching marks it read server-side, which is what the
  /// screen wants: the badge clears because the messages were actually shown.
  Future<Map<String, dynamic>> thread(int threadId) async =>
      (await _api.get('/conversations/$threadId')) as Map<String, dynamic>;

  Future<Map<String, dynamic>> sendMessage(int threadId, String body) async =>
      (await _api.post('/conversations/$threadId/messages', {'body': body})) as Map<String, dynamic>;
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

  /// Cross-company view, restricted to platform report operators by the server.
  Future<Paged> adminStock({int page = 1}) async =>
      Paged.from(await _api.getEnvelope('/admin/hub-stock?page=$page&limit=20'));
}

class AuthRepository {
  AuthRepository(this._api);
  final ApiClient _api;

  /// Calls /me — returns the profile + companies for the current token.
  Future<Map<String, dynamic>> me() async => (await _api.get('/me')) as Map<String, dynamic>;
}

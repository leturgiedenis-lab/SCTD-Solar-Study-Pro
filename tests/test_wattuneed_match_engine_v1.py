from backend.integrations.wattuneed.match_engine_v1 import MatchEngine


def _order_payload() -> dict:
    return {
        "fullName": "Alice Martin",
        "firstName": "Alice",
        "lastName": "Martin",
        "phone": "+33612345678",
        "email": "alice@example.com",
        "address": "12 rue de la Paix",
        "postalCode": "44000",
        "city": "Nantes",
        "quoteReference": "DV-2026-1001",
        "amount": 12345.0,
        "date": "2026-07-20T10:00:00+00:00",
        "powerKwc": 6.8,
        "batteryLabel": "Batterie 10 kWh",
        "productsSummary": "12x panneau 500W | 1x onduleur",
    }


def _client_payload() -> dict:
    return {
        "fullName": "Alice Martin",
        "firstName": "Alice",
        "lastName": "Martin",
        "phone": "+33612345678",
        "email": "alice@example.com",
        "address": "12 rue de la Paix",
        "postalCode": "44000",
        "city": "Nantes",
        "quoteReference": "DV-2026-1001",
        "amount": 12345.0,
        "date": "2026-07-21T10:00:00+00:00",
        "powerKwc": 6.9,
        "batteryLabel": "Batterie 10 kWh",
        "productsSummary": "12x panneau 500W | 1x onduleur",
    }


def test_match_engine_perfect_candidate_reaches_matched() -> None:
    result = MatchEngine.score_candidate(_order_payload(), _client_payload())

    assert result["score"] >= 95
    assert result["matchState"] == "MATCHED"
    assert result["recommendation"] == "match-existing"


def test_match_engine_low_similarity_is_unmatched() -> None:
    order = _order_payload()
    client = _client_payload()
    client.update(
        {
            "fullName": "Bob Dupont",
            "firstName": "Bob",
            "lastName": "Dupont",
            "phone": "+33600000000",
            "email": "bob@example.com",
            "address": "99 avenue des Champs",
            "postalCode": "75008",
            "city": "Paris",
            "quoteReference": "DV-2020-0001",
            "amount": 5000.0,
            "date": "2025-01-01T10:00:00+00:00",
            "powerKwc": 3.0,
            "batteryLabel": "Sans batterie",
            "productsSummary": "4x micro-onduleur",
        }
    )

    result = MatchEngine.score_candidate(order, client)

    assert result["score"] < 80
    assert result["matchState"] == "UNMATCHED"
    assert result["recommendation"] == "create"


def test_decision_policy_never_auto_attach_below_95() -> None:
    decision_94 = MatchEngine.decision_from_score(94)
    decision_80 = MatchEngine.decision_from_score(80)
    decision_79 = MatchEngine.decision_from_score(79)

    assert decision_94["allowAutoAttach"] is False
    assert decision_94["requiresProposal"] is True

    assert decision_80["allowAutoAttach"] is False
    assert decision_80["requiresProposal"] is True

    assert decision_79["allowAutoAttach"] is False
    assert decision_79["suggestCreateClient"] is True

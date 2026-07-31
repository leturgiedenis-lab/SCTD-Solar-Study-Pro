from __future__ import annotations

import re
from datetime import datetime
from typing import Any


def _normalize_text(value: str | None) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip().lower()


def _normalize_phone(value: str | None) -> str:
    return re.sub(r"[^0-9+]", "", str(value or ""))


def _normalize_address(value: str | None) -> str:
    text = _normalize_text(value)
    text = (
        text.replace("é", "e")
        .replace("è", "e")
        .replace("ê", "e")
        .replace("à", "a")
        .replace("ç", "c")
    )
    return re.sub(r"[^a-z0-9 ]", "", text)


def _score_band(score: int) -> str:
    if score >= 100:
        return "100%"
    if score >= 95:
        return "95%"
    if score >= 90:
        return "90%"
    if score >= 80:
        return "80%"
    if score >= 70:
        return "70%"
    return "<70%"


def _state_from_score(score: int) -> str:
    if score >= 95:
        return "MATCHED"
    if score >= 90:
        return "PROBABLE"
    if score >= 80:
        return "A_VERIFIER"
    return "UNMATCHED"


def _recommendation_from_score(score: int) -> str:
    if score >= 95:
        return "match-existing"
    if score >= 80:
        return "propose-existing"
    return "create"


def _parse_iso_date(value: str | None) -> datetime | None:
    if not value:
        return None
    probe = str(value).strip().replace("Z", "+00:00")
    try:
        return datetime.fromisoformat(probe)
    except ValueError:
        return None


def _date_gap_days(left: str | None, right: str | None) -> int | None:
    left_dt = _parse_iso_date(left)
    right_dt = _parse_iso_date(right)
    if left_dt is None or right_dt is None:
        return None
    return abs((left_dt.date() - right_dt.date()).days)


class MatchEngine:
    # Weighted to 100 points total.
    WEIGHTS = {
        "full_name": 15,
        "first_name": 10,
        "last_name": 10,
        "phone": 16,
        "email": 16,
        "address": 12,
        "postal_code": 8,
        "city": 6,
        "quote_reference": 5,
        "amount": 5,
        "date": 4,
        "power": 2,
        "battery": 1,
    }

    @staticmethod
    def score_candidate(
        order_payload: dict[str, Any],
        client_payload: dict[str, Any],
        learning_bonus: dict[tuple[str, str, str], int] | None = None,
    ) -> dict[str, Any]:
        bonus = learning_bonus or {}
        differences: list[dict[str, Any]] = []
        reasons: list[str] = []
        score = 0

        def apply_exact(field: str, order_value: str | None, client_value: str | None, normalize) -> None:
            nonlocal score
            ov = normalize(order_value)
            cv = normalize(client_value)
            if ov and cv and ov == cv:
                score += MatchEngine.WEIGHTS[field]
                score += min(5, int(bonus.get((field, ov, cv), 0)))
            else:
                differences.append(
                    {
                        "field": field,
                        "orderValue": order_value or "",
                        "clientValue": client_value or "",
                        "match": False,
                    }
                )
                reasons.append(f"Diff {field}: '{order_value or '-'}' vs '{client_value or '-'}'")

        apply_exact("full_name", order_payload.get("fullName"), client_payload.get("fullName"), _normalize_text)
        apply_exact("first_name", order_payload.get("firstName"), client_payload.get("firstName"), _normalize_text)
        apply_exact("last_name", order_payload.get("lastName"), client_payload.get("lastName"), _normalize_text)
        apply_exact("phone", order_payload.get("phone"), client_payload.get("phone"), _normalize_phone)
        apply_exact("email", order_payload.get("email"), client_payload.get("email"), _normalize_text)
        apply_exact("address", order_payload.get("address"), client_payload.get("address"), _normalize_address)
        apply_exact("postal_code", order_payload.get("postalCode"), client_payload.get("postalCode"), _normalize_text)
        apply_exact("city", order_payload.get("city"), client_payload.get("city"), _normalize_text)

        apply_exact(
            "quote_reference",
            order_payload.get("quoteReference"),
            client_payload.get("quoteReference"),
            _normalize_text,
        )

        order_amount = float(order_payload.get("amount") or 0)
        client_amount = float(client_payload.get("amount") or 0)
        if order_amount > 0 and client_amount > 0:
            gap = abs(order_amount - client_amount)
            if gap <= max(5.0, order_amount * 0.01):
                score += MatchEngine.WEIGHTS["amount"]
            else:
                differences.append(
                    {
                        "field": "amount",
                        "orderValue": order_amount,
                        "clientValue": client_amount,
                        "match": False,
                    }
                )
                reasons.append(f"Diff amount: {order_amount} vs {client_amount}")

        date_gap = _date_gap_days(order_payload.get("date"), client_payload.get("date"))
        if date_gap is not None:
            if date_gap <= 7:
                score += MatchEngine.WEIGHTS["date"]
            else:
                differences.append(
                    {
                        "field": "date",
                        "orderValue": order_payload.get("date") or "",
                        "clientValue": client_payload.get("date") or "",
                        "match": False,
                    }
                )
                reasons.append(f"Diff date: gap {date_gap} jours")

        order_power = float(order_payload.get("powerKwc") or 0)
        client_power = float(client_payload.get("powerKwc") or 0)
        if order_power > 0 and client_power > 0:
            if abs(order_power - client_power) <= 0.8:
                score += MatchEngine.WEIGHTS["power"]
            else:
                differences.append(
                    {
                        "field": "power",
                        "orderValue": order_power,
                        "clientValue": client_power,
                        "match": False,
                    }
                )
                reasons.append(f"Diff power: {order_power} vs {client_power}")

        order_battery = _normalize_text(order_payload.get("batteryLabel"))
        client_battery = _normalize_text(client_payload.get("batteryLabel"))
        if order_battery and client_battery:
            if order_battery == client_battery:
                score += MatchEngine.WEIGHTS["battery"]
            else:
                differences.append(
                    {
                        "field": "battery",
                        "orderValue": order_payload.get("batteryLabel") or "",
                        "clientValue": client_payload.get("batteryLabel") or "",
                        "match": False,
                    }
                )
                reasons.append("Diff battery")

        order_products = _normalize_text(order_payload.get("productsSummary"))
        client_products = _normalize_text(client_payload.get("productsSummary"))
        product_match = bool(order_products and client_products and (order_products == client_products or order_products in client_products or client_products in order_products))
        if not product_match:
            differences.append(
                {
                    "field": "products",
                    "orderValue": order_payload.get("productsSummary") or "",
                    "clientValue": client_payload.get("productsSummary") or "",
                    "match": False,
                }
            )
            reasons.append("Diff products")

        if score > 100:
            score = 100
        if score < 0:
            score = 0

        state = _state_from_score(score)
        return {
            "score": int(score),
            "scoreBand": _score_band(int(score)),
            "matchState": state,
            "recommendation": _recommendation_from_score(int(score)),
            "reasons": reasons,
            "differences": differences,
        }

    @staticmethod
    def decision_from_score(score: int) -> dict[str, Any]:
        numeric = int(max(0, min(100, score)))
        state = _state_from_score(numeric)
        return {
            "score": numeric,
            "scoreBand": _score_band(numeric),
            "matchState": state,
            "allowAutoAttach": numeric >= 95,
            "requiresProposal": 80 <= numeric < 95,
            "suggestCreateClient": numeric < 80,
        }

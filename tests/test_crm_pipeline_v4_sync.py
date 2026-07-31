from backend.crm.clients_service_v1 import _pipeline_stage_v4


def _resolve_stage(**kwargs) -> tuple[str, str, str]:
    return _pipeline_stage_v4(
        workflow_status=str(kwargs.get("workflow_status") or "Prospect"),
        has_study=bool(kwargs.get("has_study")),
        has_quote=bool(kwargs.get("has_quote")),
        has_signed_quote=bool(kwargs.get("has_signed_quote")),
        has_order=bool(kwargs.get("has_order")),
        has_delivery=bool(kwargs.get("has_delivery")),
        has_installation=bool(kwargs.get("has_installation")),
        has_invoice=bool(kwargs.get("has_invoice")),
        has_payment=bool(kwargs.get("has_payment")),
        has_sav=bool(kwargs.get("has_sav")),
        is_closed=bool(kwargs.get("is_closed")),
    )


def test_crm_pipeline_v4_stage_rules_cover_all_columns() -> None:
    cases = [
        ("Prospect", dict()),
        ("Étude", dict(has_study=True)),
        ("Devis", dict(has_study=True, has_quote=True)),
        ("Devis signé", dict(has_study=True, has_quote=True, has_signed_quote=True)),
        ("Commande", dict(has_study=True, has_quote=True, has_signed_quote=True, has_order=True)),
        ("Livraison", dict(has_study=True, has_quote=True, has_signed_quote=True, has_order=True, has_delivery=True)),
        ("Pose", dict(has_study=True, has_quote=True, has_signed_quote=True, has_order=True, has_delivery=True, has_installation=True)),
        ("Facturation", dict(has_study=True, has_quote=True, has_signed_quote=True, has_order=True, has_delivery=True, has_installation=True, has_invoice=True)),
        ("Paiement", dict(has_study=True, has_quote=True, has_signed_quote=True, has_order=True, has_delivery=True, has_installation=True, has_invoice=True, has_payment=True)),
        ("SAV", dict(has_study=True, has_sav=True)),
        ("Terminé", dict(is_closed=True)),
    ]

    for expected_column, flags in cases:
        column, reason, next_action = _resolve_stage(**flags)
        assert column == expected_column
        assert isinstance(reason, str) and reason
        assert isinstance(next_action, str) and next_action

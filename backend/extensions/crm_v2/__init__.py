"""CRM V2 extension package."""

from backend.extensions.crm_v2.client_sheet_service_v2 import (
	CLIENT_SHEET_V2_TABS,
	get_client_sheet_v2,
	patch_client_sheet_tab_v2,
)

__all__ = [
	"CLIENT_SHEET_V2_TABS",
	"get_client_sheet_v2",
	"patch_client_sheet_tab_v2",
]

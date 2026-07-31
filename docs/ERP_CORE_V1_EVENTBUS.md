# SCTD ERP V1 - Catalogue EventBus

Généré automatiquement le 2026-07-31T06:09:32.096693+00:00.

## Evénements détectés
- ASSISTANT_SYNCED (`assistant.synced`)
- BILLING_DEPOSIT_PREPARE (`billing.deposit.prepare`)
- BILLING_DEPOSIT_PREPARED (`billing.deposit.prepared`)
- BILLING_INVOICE_CREATED (`billing.invoice.created`)
- CLIENT_UPDATED (`client.updated`)
- CRM_SYNCED (`crm.synced`)
- EXCEL_SYNCED (`excel.synced`)
- INSTALLATION_DONE (`installation.done`)
- INSTALLATION_PLANNED (`installation.planned`)
- INSTALLATION_SCHEDULED (`installation.scheduled`)
- INSTALLER_FOLDER_CREATED (`installer.folder.created`)
- MATERIAL_RECEIVED (`material.received`)
- ORDER_IMPORTED (`order.imported`)
- ORDER_MATCHED (`order.matched`)
- PAYMENT_RECEIVED (`payment.received`)
- PAYMENT_SCHEDULE_CREATED (`payment.schedule.created`)
- PDF_EXPORTED (`pdf.exported`)
- PLANNING_CREATED (`planning.created`)
- PROJECT_ADDRESS_UPDATED (`project.address.updated`)
- PROJECT_CREATED (`project.created`)
- PROJECT_GPS_CORRECTED (`project.gps.corrected`)
- PROJECT_GPS_VALIDATED (`project.gps.validated`)
- PROJECT_STATE_SEEDED (`project.state.seeded`)
- QUOTATION_SENT (`quotation.sent`)
- QUOTATION_SIGNED (`quotation.signed`)
- SAV_CREATED (`sav.created`)
- SAV_TICKET_CREATED (`sav.ticket.created`)
- SUPPLIER_ORDER_REQUESTED (`supplier.order.requested`)
- WATTUNEED_SYNCED (`wattuneed.synced`)

## Alias canoniques ERP
- CLIENT_UPDATED -> client.updated
- QUOTE_SIGNED -> quotation.signed
- ORDER_IMPORTED -> order.imported
- ORDER_MATCHED -> order.matched
- MATERIAL_RECEIVED -> material.received
- INSTALL_PLANNED -> installation.planned
- INSTALL_DONE -> installation.done
- INVOICE_CREATED -> billing.invoice.created
- PAYMENT_RECEIVED -> payment.received
- SAV_CREATED -> sav.created

## Vérification documentation
- Tous les événements listés ci-dessus sont considérés documentés par ce catalogue.
- Les nouveaux événements doivent être ajoutés ici avant mise en production.
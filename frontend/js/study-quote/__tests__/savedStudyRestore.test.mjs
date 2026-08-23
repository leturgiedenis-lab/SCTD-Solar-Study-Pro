import test from 'node:test';
import assert from 'node:assert/strict';

import { mergeHydratedProjectState } from '../savedStudyRestore.mjs';

test('mergeHydratedProjectState preserves the existing saved dossier when backend payload is partial', () => {
  const previous = {
    project: {
      id: 'project-123',
      reference: 'PROJ-0001',
      siteAddress: { street: '12 rue historique', city: 'Lyon', postalCode: '69001', country: 'France' }
    },
    client: {
      firstName: 'Alice',
      lastName: 'Martin',
      annualConsumptionKwh: 5500,
      latitude: 45.75,
      longitude: 4.85
    },
    layoutState: {
      roofs: [{ id: 'roof-a', pointsLatLng: [{ lat: 45.75, lng: 4.85 }, { lat: 45.76, lng: 4.85 }, { lat: 45.76, lng: 4.86 }] }],
      panels: [{ id: 'panel-a', roofId: 'roof-a' }],
      studyImage: 'keep-image'
    },
    quote: {
      reference: 'DEV-001',
      items: [{ designation: 'Ancienne ligne devis' }]
    },
    crmPersistence: {
      projectId: 'project-123',
      clientId: 'client-123',
      quoteId: 'quote-001'
    }
  };

  const backendPayload = {
    projectId: 'project-123',
    state: {
      crm: {
        clientId: 'client-123',
        client: {
          firstName: 'Alice',
          lastName: 'Martin',
          address: '12 rue du nouveau chantier',
          city: 'Villeurbanne'
        }
      },
      layout: {
        address: { line: '', postalCode: '', city: '', country: 'France' }
      },
      quotation: {
        summary: {
          panelCount: 6,
          powerKwc: 3
        }
      }
    }
  };

  const restored = mergeHydratedProjectState(previous, backendPayload, { targetProjectId: 'project-123' });

  assert.equal(restored.project.id, 'project-123');
  assert.equal(restored.project.reference, 'PROJ-0001');
  assert.equal(restored.client.firstName, 'Alice');
  assert.equal(restored.client.lastName, 'Martin');
  assert.equal(restored.layoutState.roofs.length, 1);
  assert.equal(restored.layoutState.roofs[0].id, 'roof-a');
  assert.equal(restored.layoutState.studyImage, 'keep-image');
  assert.equal(restored.quote.reference, 'DEV-001');
  assert.equal(restored.crmPersistence.projectId, 'project-123');
});

# V29 — persistance des panneaux, capture réelle et production synchronisée

- Enregistrement exact de la géométrie déposée au relâchement de la souris.
- Suppression de la reconstruction qui remettait les panneaux à leur position initiale.
- `roof.panels` reste la source canonique ; le stockage persistant ne remplace plus une collection non vide.
- Capture réelle du conteneur Leaflet avec html2canvas, y compris lorsque l'étude est ouverte ; secours schématique conservé si le navigateur bloque la capture des tuiles.
- Pertes système de production fixées à 5 %.
- Une seule synthèse de production (`applicationState.production.totals`) utilisée par la page production, l'étude et les calculs financiers.
- Après recalcul, les pages production, étude, devis et finances sont resynchronisées.

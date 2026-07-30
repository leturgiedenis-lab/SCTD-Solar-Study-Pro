# V27 — panneaux persistants et déplacement robuste

- Les panneaux sont rendus depuis chaque `roof.panels`, pour toutes les toitures.
- Un clic dans une zone vide du calepinage ne déclenche plus l'ancien recalcul.
- Une collection globale vide ne peut plus effacer les panneaux d'une toiture.
- Le bouton « Valider et fixer les panneaux » reste visible et agit sur la toiture active.
- Le déplacement utilise une délégation Pointer Events sur le conteneur de carte.
- Le panneau ou le groupe sélectionné suit la souris en temps réel.
- Les positions sont enregistrées dans la collection de la toiture concernée.

# Correction carte V11

Cette version repart du ZIP stable transmis par l'utilisateur.

Corrections appliquees uniquement sur la carte :

- le fournisseur cartographique reprend les references DOM au moment de l'ouverture de la page ;
- si le conteneur `layout-map-v11` manque temporairement, il est recree dans la coque cartographique ;
- la couche Orthophoto IGN utilise l'URL REST WMTS officielle ;
- le zoom natif maximal est fixe a 19, avec agrandissement Leaflet jusqu'a 22 ;
- une erreur de tuile ne bascule plus automatiquement vers OpenStreetMap ;
- le lanceur Windows utilise `python` lorsque le lanceur `py` est absent.

Validation effectuee :

- syntaxe JavaScript valide avec `node --check` ;
- compilation Python du backend valide ;
- tests de sante du backend valides ;
- certains tests HTML historiques du projet restent en echec, sans rapport avec cette correction ciblée.

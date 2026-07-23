 # Wireframe — Écran Cartographie

**Produit :** SCTD Solar Study Pro V10  
**Écran :** Cartographie du site d'un Projet  
**Statut :** Conception fonctionnelle avant développement  
**Version :** 1.0

## 1. Objectif de l'écran

L'écran Cartographie permet de consulter le site d'un Projet, de contrôler la
position du GPS officiel et de préparer une validation humaine. Il ne réalise
aucun géocodage automatique et ne remplace pas le GPS officiel par une donnée
locale à un module cartographique.

Les fonds cartographiques et les outils affichés dans ce wireframe décrivent
uniquement l'interface attendue. Aucune intégration technique, aucun appel à une
API et aucun traitement de calepinage ou de déclaration préalable ne sont
définis ici.

## 2. Wireframe ASCII complet

```text
+------------------------------------------------------------------------------+
| SCTD SOLAR STUDY PRO                                      [Aide] [Retour]    |
| Cartographie                                                               |
+------------------------------------------------------------------------------+
| PROJET SCTD-2026-00042       CLIENT : Dupont Energie                       |
| Adresse chantier : 12 rue des Tilleuls, 44000 Nantes                       |
| GPS officiel : [ NON RENSEIGNE v ]          [Informations du Projet]       |
+------------------------------------------------------------------------------+
| RECHERCHE DU SITE                                                           |
| [ 12 rue des Tilleuls, 44000 Nantes                         ] [Rechercher] |
|                                                                              |
| [Recentrer sur le GPS officiel]                                              |
+------------------------------------------------------------------------------+
| FONDS CARTOGRAPHIQUES                                                       |
| [Plan IGN] [Orthophoto IGN] [Cadastre] [Google Satellite] [Street View]     |
+------------------------------------------------------------------------------+
| OUTILS                                                                       |
| [Deplacer] [Selectionner] [Mesurer distance] [Mesurer surface]              |
| [Ajouter annotation] [Supprimer] [Reinitialiser la vue]                     |
+------------------------------------------------------------------------------+
|                                                                              |
|                          ZONE CARTE CENTRALE                                 |
|                                                                              |
|                    +----------------------------------+                    |
|                    |                                  |                    |
|                    |              [GPS]               |                    |
|                    |               (x)                |                    |
|                    |                                  |                    |
|                    |                                  |                    |
|                    |                                  |                    |
|                    +----------------------------------+                    |
|                                                                              |
| Echelle : [=====] 100 m       Zoom : [-] 15 [+]       Curseur : --.--, --.-- |
|                                                          [Plein ecran]       |
+------------------------------------------------------+-----------------------+
| PANNEAU GPS                                           | LEGENDE / ETAT       |
| Latitude       [ --.-------- ]                        | [x] GPS officiel     |
| Longitude      [ --.-------- ]                        | [ ] Annotation       |
| Etat           [ NON RENSEIGNE       ]               | Fond : Plan IGN      |
| Date validation [ --/--/---- --:-- ]                  |                       |
|                                                       |                       |
| [Corriger] [Valider le GPS] [Annuler les modifications]                    |
+------------------------------------------------------------------------------+
| Message : Le GPS officiel n'est pas encore valide.                         |
+------------------------------------------------------------------------------+
```

Les libellés du wireframe sont indicatifs. Les contrôles doivent conserver une
taille stable lorsque leur état ou leur libellé change.

## 3. Description des zones

### 3.1 En-tête

L'en-tête rappelle en permanence le contexte du dossier :

- référence lisible du Projet ;
- nom du Client ;
- adresse du chantier ;
- statut du GPS officiel.

Le statut est visible sous forme de libellé et de couleur accompagnée d'un texte
afin de ne pas dépendre de la couleur seule :

- `NON RENSEIGNÉ` : aucun point exploitable n'est renseigné ;
- `NON VALIDÉ` : un point existe, mais il n'a pas encore reçu de validation
	humaine ;
- `VALIDÉ` : le point courant est le GPS officiel confirmé.

La référence du Projet est le lien de contexte utilisé par les modules futurs.
L'adresse affichée est celle du Projet et non une copie issue d'un autre module.

### 3.2 Zone de recherche

La zone de recherche affiche l'adresse chantier officielle du Projet dans un
champ consultable. Elle comprend :

- un champ d'adresse suffisamment large pour rester lisible sur ordinateur ;
- le bouton `Rechercher` ;
- le bouton `Recentrer sur le GPS officiel`.

`Rechercher` prépare une recherche à partir de l'adresse affichée. Le résultat
ne devient pas automatiquement le GPS officiel. `Recentrer sur le GPS officiel`
replace la vue sur le point enregistré par le Projet, sans créer ni modifier un
point.

### 3.3 Barre des fonds cartographiques

Les fonds sont présentés comme un groupe de boutons exclusifs lorsque l'interface
ne permet d'en afficher qu'un à la fois :

- `Plan IGN` : vue de plan générale ;
- `Orthophoto IGN` : vue aérienne ;
- `Cadastre` : consultation des parcelles et références cadastrales ;
- `Google Satellite` : fond satellite complémentaire ;
- `Street View` : consultation de l'environnement visible depuis la voie
	publique.

Le bouton actif est identifiable par son état, son libellé et un indicateur non
uniquement chromatique. Cette barre décrit les fonds attendus, mais ne développe
aucune intégration technique ni aucun droit d'utilisation de source.

### 3.4 Barre d'outils

La barre contient les outils suivants :

- `Déplacement` : déplacer la vue sans modifier le GPS ;
- `Sélection` : sélectionner un marqueur ou une annotation ;
- `Mesure de distance` : tracer une mesure temporaire ;
- `Mesure de surface` : délimiter une surface temporaire ;
- `Ajout d'une annotation` : préparer une annotation liée au Projet ;
- `Suppression d'un élément` : supprimer l'élément explicitement sélectionné,
	après confirmation si l'action est destructive ;
- `Réinitialisation de la vue` : revenir à l'étendue initiale du site.

Les outils de mesure et les annotations ne modifient pas le GPS officiel. Le
calepinage, les pans de toiture et les pièces DP ne sont pas des outils de cet
écran.

### 3.5 Zone principale

La carte occupe la plus grande surface de l'écran. Elle affiche :

- le fond cartographique actif ;
- le marqueur du GPS officiel ;
- l'échelle graphique et sa valeur ;
- le niveau de zoom, avec commandes `-` et `+` ;
- les coordonnées du curseur lorsque la position est disponible ;
- le bouton `Plein écran`.

Le marqueur du GPS officiel est visuellement distinct des annotations et reste
identifiable avec un libellé ou une légende. Un GPS non renseigné affiche un état
vide explicite, sans coordonnées fictives ni marqueur placé par défaut.

### 3.6 Panneau GPS

Le panneau latéral ou inférieur regroupe les données du point courant :

- latitude ;
- longitude ;
- état de validation ;
- date de validation ;
- bouton `Corriger` ;
- bouton `Valider le GPS` ;
- bouton `Annuler les modifications`.

En lecture seule, les coordonnées et la date sont protégées contre une
modification accidentelle. `Corriger` ouvre explicitement un mode de correction.
`Valider le GPS` demande une confirmation claire avant d'enregistrer la
validation. `Annuler les modifications` restaure les valeurs précédemment
enregistrées dans le Projet.

## 4. États de l'écran

### 4.1 Chargement

Les zones de contexte affichent des placeholders stables. Les actions qui
dépendent des données du Projet sont désactivées jusqu'à disponibilité du
contexte.

### 4.2 GPS non renseigné

- statut : `NON RENSEIGNÉ` ;
- latitude et longitude vides ;
- date de validation vide ;
- marqueur GPS absent ou représentation explicitement vide ;
- `Valider le GPS` désactivé tant qu'aucun point n'est positionné ;
- message : `Aucun GPS officiel n'est renseigné pour ce Projet.`

### 4.3 GPS renseigné mais non validé

- statut : `NON VALIDÉ` ;
- coordonnées visibles ;
- marqueur affiché avec un style de réserve ;
- `Corriger` et `Valider le GPS` disponibles ;
- message : `Le point doit être contrôlé puis validé explicitement.`

### 4.4 GPS validé

- statut : `VALIDÉ` ;
- coordonnées et date de validation visibles ;
- marqueur officiel affiché ;
- modification directe interdite ;
- `Corriger` ouvre une modification contrôlée ;
- toute nouvelle position nécessite une confirmation avant remplacement.

### 4.5 Mode correction

Le panneau GPS passe en édition et indique clairement qu'une correction est en
cours. Les anciennes valeurs restent récupérables jusqu'à la confirmation. Le
bouton de validation est remplacé ou complété par un message expliquant que la
correction créera une nouvelle décision sur le GPS officiel.

### 4.6 Erreur de chargement ou de source

La carte peut afficher une zone indisponible tout en conservant les données du
Projet et du GPS déjà connues. L'erreur est présentée dans la zone concernée,
avec une action de nouvelle tentative lorsque celle-ci est pertinente.

## 5. Parcours utilisateur

1. L'utilisateur ouvre un Projet et vérifie la référence, le Client et l'adresse
	 affichés dans l'en-tête.
2. Il consulte le statut du GPS officiel.
3. Il choisit un fond cartographique dans la barre des fonds.
4. Il utilise `Rechercher` pour examiner le secteur correspondant à l'adresse,
	 sans que le résultat ne devienne automatiquement officiel.
5. Il utilise `Recentrer sur le GPS officiel` pour revenir au point enregistré.
6. Il contrôle la position du marqueur, l'échelle et le niveau de zoom.
7. Si nécessaire, il active `Corriger`, déplace ou renseigne explicitement le
	 point, puis vérifie les coordonnées affichées.
8. Il confirme `Valider le GPS` et accepte le message de confirmation.
9. L'écran affiche le statut `VALIDÉ`, la date de validation et le point
	 officiel courant.
10. En cas d'abandon, il choisit `Annuler les modifications` ; les valeurs
		persistées du Projet restent inchangées.

## 6. Messages d'erreur et messages de confirmation

| Situation | Message attendu |
| --- | --- |
| Projet inaccessible | `Impossible de charger ce Projet. Vérifiez votre accès puis réessayez.` |
| Adresse absente | `Aucune adresse chantier n'est renseignée pour ce Projet.` |
| Recherche sans adresse | `Saisissez ou complétez l'adresse chantier avant de rechercher.` |
| Recherche indisponible | `La recherche est momentanément indisponible. Le GPS officiel n'a pas été modifié.` |
| Coordonnée invalide | `La latitude ou la longitude saisie n'est pas valide.` |
| Validation sans point | `Positionnez un point avant de valider le GPS.` |
| GPS validé à modifier | `Ce GPS est validé. Confirmez explicitement la correction pour poursuivre.` |
| Annulation | `Les modifications du GPS ont été annulées.` |
| Validation réussie | `Le GPS officiel du Projet a été validé.` |
| Suppression sans sélection | `Sélectionnez un élément avant de le supprimer.` |
| Fond indisponible | `Ce fond cartographique est momentanément indisponible. Aucun GPS n'a été modifié.` |

Les messages ne doivent pas exposer d'information technique interne, de secret ou
de détail d'appel à un service externe.

## 7. Règles d'interface et d'intégrité

- Un GPS `VALIDÉ` ne peut pas être remplacé silencieusement.
- Toute correction doit être explicitement confirmée.
- Une validation affiche au minimum l'état et la date de validation.
- Les modules futurs utilisent toujours le GPS officiel du Projet.
- L'adresse chantier et le GPS sont consultés depuis le Projet et ne sont pas
	dupliqués dans la cartographie.
- Une recherche ou un changement de fond ne modifie pas les données maîtres.
- Le marqueur GPS officiel est distinct des annotations, mesures et repères.
- Le calepinage et les DP ne sont pas développés dans cet écran.
- Aucun géocodage automatique ne transforme une adresse en GPS officiel.
- Une action destructive ou une modification validée demande une confirmation
	explicite.

## 8. Règles d'accessibilité

- Utiliser une structure de titres et de régions identifiables : en-tête,
	recherche, fonds, outils, carte et panneau GPS.
- Tous les boutons possèdent un libellé textuel accessible ; les icônes seules
	ont un nom accessible et une infobulle.
- L'état actif d'un fond et l'état du GPS sont indiqués par le texte, la forme
	ou l'icône, jamais par la couleur seule.
- Le contraste du texte, des contrôles et du marqueur doit rester lisible sur
	tous les fonds.
- L'ordre de navigation au clavier suit le parcours visuel et permet d'atteindre
	chaque outil, le panneau GPS et le bouton plein écran.
- Le focus clavier est toujours visible.
- Les confirmations et erreurs sont annoncées aux technologies d'assistance sans
	déplacer brutalement le focus.
- Les mesures, coordonnées et statuts sont disponibles en texte et ne reposent
	pas uniquement sur l'inspection visuelle de la carte.
- Les contrôles tactiles disposent d'une zone d'activation suffisamment grande et
	restent séparés pour éviter les activations accidentelles.
- Le plein écran reste utilisable au clavier et conserve une sortie identifiable.

## 9. Critères d'acceptation

### Contexte du Projet

- La référence du Projet, le Client et l'adresse chantier sont visibles dès
	l'ouverture de l'écran.
- Le statut du GPS est affiché parmi `NON RENSEIGNÉ`, `NON VALIDÉ` et `VALIDÉ`.
- L'adresse affichée est celle du Projet.

### Recherche et fonds

- La zone de recherche affiche l'adresse chantier et contient `Rechercher`.
- Le bouton `Recentrer sur le GPS officiel` revient au point du Projet.
- Les cinq fonds demandés sont visibles et différenciables.
- Aucun fond ou recherche ne remplace silencieusement le GPS officiel.

### Outils et carte

- Les sept outils demandés sont disponibles ou représentés avec un état clair.
- La zone principale prévoit marqueur GPS, échelle, zoom, coordonnées du curseur
	et plein écran.
- Le GPS officiel est distingué des annotations et mesures.

### Panneau GPS

- Latitude, longitude, état et date de validation sont affichés.
- `Corriger`, `Valider le GPS` et `Annuler les modifications` sont présents.
- Un GPS validé ne peut être modifié sans mode correction et confirmation.
- L'annulation restaure les valeurs persistées.

### Périmètre

- Aucun appel API, géocodage ou service cartographique n'est spécifié comme
	implémentation dans cet écran.
- Aucun calepinage ni document DP n'est accessible depuis ce wireframe.

## 10. Version ordinateur

Sur ordinateur, l'écran utilise une composition en trois niveaux :

1. en-tête et contexte du Projet sur toute la largeur ;
2. recherche, fonds et outils au-dessus de la carte ;
3. grande carte centrale avec panneau GPS latéral fixe ou repliable.

Le panneau GPS doit rester visible pendant le contrôle du point. La carte occupe
la largeur restante et conserve une hauteur confortable pour la lecture des
fonds. La légende peut être placée dans un coin de la carte, sans masquer le
marqueur officiel.

## 11. Adaptation aux petits écrans

- L'en-tête se réorganise en blocs empilés : référence, Client, adresse puis
	statut GPS.
- La recherche prend toute la largeur ; les boutons passent sous le champ et
	restent facilement activables au toucher.
- Les fonds et outils deviennent des barres défilantes horizontalement ou des
	groupes repliables avec leur état actif toujours visible.
- La carte conserve une hauteur minimale stable et les contrôles essentiels sont
	regroupés dans des zones atteignables avec le pouce.
- Le panneau GPS se place sous la carte ou s'ouvre dans un panneau inférieur ; il
	ne doit pas recouvrir le marqueur sans action explicite.
- Le bouton plein écran reste dans la zone de carte et demeure accessible après
	rotation de l'appareil.
- Les coordonnées et messages longs passent sur plusieurs lignes plutôt que de
	déborder de leur conteneur.
- Les contrôles moins fréquents, comme la légende ou les mesures détaillées,
	peuvent être repliés sans masquer le statut du GPS.
- Le parcours clavier, le focus, les libellés et les confirmations restent
	disponibles sur petit écran comme sur ordinateur.

# Plan de publication documentaire SCTD

## Perimetre
Ce plan couvre uniquement la publication publique des documents clients references par les liens documentaires PDF.

Exclus explicitement:
- devis et contenus metier;
- generation PDF metier;
- calepinage, Roof V41, Panels V41;
- CRM, parser, DP Mairie;
- base de donnees et secrets.

## Entrees de preparation
- Manifeste: `docs-public-manifest.json`
- Generateur de manifeste: `scripts/generate_docs_public_manifest.ps1`
- Verification post-deploiement: `scripts/verify_public_docs_post_deploy.ps1`

## Arborescence publique cible
Structure stable recommandee:
- `/guides/`
- `/notices/`
- `/garanties/`
- `/batteries/`
- `/onduleurs/`
- `/panneaux/`
- `/applications/`
- `/sav/`

Regles de nommage:
- minuscules;
- caracteres `a-z`, `0-9`, `-`;
- extension `.pdf`;
- sans espace ni accent;
- URL stable et independante du poste local.

## Options d'hebergement
### A. Site SCTD existant
Prerequis:
- acces d'administration du site web;
- repertoire statique dedie `docs` ou virtual host dedie.

Securite:
- lecture seule publique sur repertoire documentaire;
- interdiction de listing si non souhaite;
- separation des chemins applicatifs et documentaires.

Cout probable:
- faible a modere (selon hebergeur existant).

Maintenance:
- mise a jour via pipeline web existant ou SFTP restreint;
- purge cache CDN si utilise.

Sauvegarde:
- backup fichier quotidien;
- retention minimum 30 jours.

HTTPS:
- certificat TLS du site principal ou SAN dedie.

DNS:
- CNAME `docs.sctd-industries.fr` vers l'hebergement du site si supporte.

### B. Stockage objet public ou CDN
Prerequis:
- bucket/containaire dedie;
- politique de lecture publique restreinte aux objets documentaires;
- domaine personnalise branche au CDN.

Securite:
- pas d'ecriture publique;
- versioning objet active;
- ACL minimalistes.

Cout probable:
- faible au debut, variable selon trafic et stockage.

Maintenance:
- upload par CI/CD ou script signe;
- invalidation selective du cache.

Sauvegarde:
- replication multi-zone + versioning.

HTTPS:
- TLS gere par CDN/hebergeur avec renouvellement automatique.

DNS:
- CNAME `docs.sctd-industries.fr` vers endpoint CDN.

### C. Serveur web dedie
Prerequis:
- VM/serveur public durci;
- Nginx/Apache configure en statique;
- acces admin securise.

Securite:
- firewall minimal (80/443 uniquement);
- repertoires statiques verrouilles;
- mises a jour OS regulieres.

Cout probable:
- modere a eleve (infra + exploitation).

Maintenance:
- patching systeme;
- supervision uptime/SSL;
- rotation logs.

Sauvegarde:
- snapshots serveur + backup fichier externe.

HTTPS:
- certificat ACME (Let's Encrypt) avec renouvellement automatique.

DNS:
- A/AAAA vers IP publique du serveur.

## DNS a prevoir
Valeur exacte depend de l'hebergeur retenu:
- option CNAME: `docs.sctd-industries.fr` -> cible hebergement/CDN;
- option A/AAAA: `docs.sctd-industries.fr` -> IP(s) serveur public.

Ne pas modifier DNS avant validation de l'option d'hebergement.

## Exigences HTTPS obligatoires
- certificat TLS valide;
- redirection HTTP -> HTTPS;
- renouvellement automatique;
- zero avertissement navigateur.

## Procedure de mise a jour documentaire
1. Mettre a jour les fichiers PDF source valides localement.
2. Regenerer le manifeste:
   - `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/generate_docs_public_manifest.ps1`
3. Publier les PDF selon les `publicPath` du manifeste.
4. Executer la verification post-deploiement:
   - `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/verify_public_docs_post_deploy.ps1`
5. Archiver le rapport `docs-public-verification-report.json`.

## Procedure manuelle pour PDF deja envoyes
1. Identifier les dossiers clients emis avant bascule publique.
2. Regenerer chaque PDF client depuis l'application.
3. Controler les liens documentaires du nouveau PDF.
4. Renvoyer manuellement l'etude corrigee au client.

Contraintes:
- aucun envoi automatique d'email;
- aucune modification automatique des anciens PDF;
- validation humaine obligatoire avant renvoi.

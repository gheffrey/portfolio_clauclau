# Portfolio de Moïse OBIANG

Site portfolio bilingue (français et anglais) : accueil, projets, études de cas, expertises, à propos et contact.

## Structure

- `index.html` : tout le site (contenu, styles et scripts). La navigation se fait par ancres (`#home`, `#work`, `#odon`…).
- `img/` : images des études de cas (`ff/` Foncier futé, `od/` ODON, `fc/` FabChat, `tc/` Téléco'Com) et portrait.
- `vid/` : vidéos de démonstration en lecture automatique, avec leurs images d'attente.
- `m3d/` et `js/od3d.js` : modèles 3D d'ODON et leur visionneuse (three.js chargé depuis jsDelivr).

Les polices viennent de Google Fonts. Le formulaire de contact ouvre la messagerie du visiteur avec le message déjà rempli.
Les illustrations générées par IA portent la mention correspondante sur le site.

## Voir le site en local

```bash
python3 -m http.server 8000
```

Puis ouvrir http://localhost:8000.

## Mise en ligne

Le dépôt est relié à Vercel. Il n'y a pas d'étape de build : Vercel sert les fichiers tels quels.

- Chaque fusion sur `main` met le site en ligne automatiquement.
- Chaque autre branche (ou pull request) reçoit son propre lien d'aperçu, pour valider un changement avant sa mise en ligne.
- Pour revenir en arrière, on annule le commit fautif, ou on remet en production un déploiement précédent depuis Vercel.

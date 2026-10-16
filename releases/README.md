# Notes de version

Un fichier par version publiée : `X.Y.Z.md`. Ces fichiers sont la **source unique** du fichier de mises à jour que les installations
téléchargent : la chaîne de publication (`.github/workflows/release.yml`) le fabrique, le signe et le publie seule.

Créer le brouillon de la prochaine version :

```bash
node tools/release/new-release.mjs 1.1.0
```

Format (tout est facultatif sauf `date` et `summary`) :

```markdown
---
date: 2026-11-02
summary: Nouveau module et améliorations du journal d'audit.
security: false              # true = correctif de sécurité (bandeau rouge, non masquable)
downtime: short              # none | short | long
requires_migration: true     # inutile : détecté automatiquement ; « false » est refusé si des migrations ont été ajoutées
requires_from: 1.0.0         # version minimale pour passer directement à celle-ci
notes_url: https://exemple.fr/notes/1.1.0
withdrawn: false             # true = version retirée, n'est plus annoncée
breaking:                    # changements pouvant affecter l'utilisation
  - Les anciens jetons d'API ne sont plus acceptés.
---
- Journal d'audit : détail avant / après
- Export PDF des baies
```

Écrivez pour des **administrateurs**, pas pour des développeurs. Une version n'est annoncée aux clients qu'une fois son étiquette git
`vX.Y.Z` posée (et les images publiées) : un fichier fusionné mais pas encore publié reste invisible.

# Liquid Glass

[bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass/tree/eb79ea775ff7f099145a2731c4468dc756337fbf/src/components/liquid-glass), révision `eb79ea775ff7f099145a2731c4468dc756337fbf`.
Copyright © 2026 Bilal Abdullah Gürşen. La licence MIT est reproduite dans [LICENSE](./LICENSE).

- `engine.ts` est le moteur WebGL2 original.
- `glass-lens.tsx` adapte la sélection aux liens de navigation du portail.
  Elle conserve le zoom au pincement et les clics modifiés du navigateur.
  Seuls les libellés et les icônes de la barre alimentent la réfraction.
  La capture des reflets du reste du document a été retirée.
- Les styles de la barre et sa sélection statique se trouvent dans
  `src/app/globals.css`. Le portail conserve les liens de Next.js,
  sans ajouter de dépendance à un composant d’onglets.

Lors d’une mise à jour, comparer les deux fichiers avec la révision indiquée,
conserver ces adaptations et contrôler le rendu avec et sans WebGL2.

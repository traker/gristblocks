# GristBlocks

Constructeur visuel d'interfaces métier pour [Grist](https://www.getgrist.com/),
utilisant les composants et le DSL de [Lowcoder](https://github.com/lowcoder-org/lowcoder)
**sans serveur Lowcoder**.

Une seule page statique : le **Studio**. Il s'ouvre depuis Grist (« Ouvrir la
configuration »), lit l'interface du document, l'édite, l'enregistre — et rend les
écritures métier. Aucun backend, aucun service à héberger.

## État : version 0.1

Le code est sur `main` depuis le 15 décembre 2026 (fusion de `feat/fork-client`,
commit `a8768a3`). Le dépôt n'est plus documentaire : il contient le fork du
client et le pont Grist.

Voir **[docs/RELEASE-0.1.md](docs/RELEASE-0.1.md)** pour le périmètre exact, les
mesures et les **limites connues** — à lire avant de s'appuyer dessus.

| | |
|---|---|
| Tests | 1 261 (Studio) + 472 (pont Grist) |
| Bundle du Studio | 11,0 Mo (3,3 Mo gzip) |
| Backend requis | **aucun** — vérifié : 5 requêtes réseau, 0 appel `/api/` |

## Construire et lancer

```bash
cd client
yarn install

# le pont Grist (règles, schéma, persistance) — source de vérité
yarn workspace @gristblocks/grist-bridge test

# le Studio
cd packages/lowcoder
../../node_modules/.bin/vite build --config vite.gristblocks-studio.mts
# → dist-gristblocks-studio/ : à servir statiquement, tel quel
```

Dans Grist : créer un widget « Custom », lui donner l'URL de
`gristblocks-studio.html`, puis « Ouvrir la configuration ».

Banc d'essai local, sans Grist : `gristblocks-studio.html?demo=1`.

## Ce dépôt est un fork

`client/` est une copie du client Lowcoder 3.0.0, avec notre pont Grist en
workspace. **[FORK.md](FORK.md)** documente les écarts assumés avec l'amont, la
procédure de mise à jour et les commandes de vérification.

Licence : **AGPL-3.0** (voir `LICENSE` et `NOTICE`).

## Documentation

- **[RELEASE-0.1.md](docs/RELEASE-0.1.md)** — ce qui fonctionne, ce qui ne fonctionne pas encore.
- **[PRODUCT_VISION.md](docs/PRODUCT_VISION.md)** — objectifs, architecture, exclusions.
- **[DEVELOPMENT_STATUS.md](docs/DEVELOPMENT_STATUS.md)** — état actuel et historique daté.
- **[PLAN.md](docs/PLAN.md)** — prochaines étapes et critères de sortie.
- **[FORK.md](FORK.md)** — provenance du code et écarts avec l'amont.

## Principes

- **Réutiliser** les mécanismes natifs Lowcoder (composants, DSL, dispatch) plutôt
  que réécrire un moteur ou inventer un DSL parallèle.
- **Une seule page** : le Studio. Pas de runtime séparé à maintenir.
- **La garde avant le montage** : un DSL hors politique est refusé avant toute
  instanciation de composant.
- **Une modification → tests → validation → commit.** Pas de push sans accord.

# TamTam-Connect-
Le projet TamTam Connect est le portail officiel de notre wifi zone basé a grand bassam 

## Développement

- `npm install && npm run dev` — portail captif sur http://localhost:3000, administration sur `/admin`.
- `npm test` — tests unitaires du middleware de rôles (`test/auth.test.js`).

## Routeur MikroTik

Les identifiants se saisissent par zone dans l'administration (Zones → Modifier).
Pour tester un routeur réel sans les enregistrer en base, copier `.env.example`
vers `.env` et renseigner `MIKROTIK_HOST`, `MIKROTIK_USER` et `MIKROTIK_PASSWORD` :
ces valeurs servent de configuration par défaut, la zone reste prioritaire.
Le client REST se trouve dans `src/mikrotik.js`, la configuration dans
`src/mikrotik-config.js`.


# TamTam-Connect-
Le projet TamTam Connect est le portail officiel de notre wifi zone basé a grand bassam 

## Développement

- `npm install && npm run dev` — portail captif sur http://localhost:3000, administration sur `/admin`.
- `npm start` — démarrage sans rechargement automatique.
- `npm test` — tests unitaires du middleware de rôles (`test/auth.test.js`).

## Interface du portail (Python)

Le portail captif public est servi par `portal/` : FastAPI + Jinja2 pour le rendu,
CSS et JavaScript pour l'interaction. Cette interface relaie les appels `/api/*`
vers l'API Node, qui reste seule responsable de la logique métier.

- `uvicorn main:app --reload --port 3000` depuis `portal/` (variables : `API_URL`, par défaut `http://api:3000`).
- `portal/templates/index.html` — page du portail, `portal/static/portal.css` et `portal/static/portal.js`.
- La console d'administration (`/admin`) et l'API sont relayées telles quelles.

## Structure

- `index.js` — point d'entrée : charge `.env`, valide la configuration, démarre le serveur et vérifie la connexion au routeur.
- `app.js` — application Express : middlewares (proxy, JSON, session cookie, acteur), routes et gestion des erreurs.
- `src/config.js` — lecture et validation des variables d'environnement.
- `src/db.js` — base SQLite et schéma (`src/schema.sql`).

## Routeur MikroTik

Les identifiants se saisissent par zone dans l'administration (Zones → Modifier).
Pour tester un routeur réel sans les enregistrer en base, copier `.env.example`
vers `.env` et renseigner `MIKROTIK_HOST`, `MIKROTIK_USER` et `MIKROTIK_PASSWORD` :
ces valeurs servent de configuration par défaut, la zone reste prioritaire.
Au démarrage, `index.js` affiche dans les journaux le résultat de la connexion
au routeur par défaut sans bloquer le serveur si le routeur est injoignable.
Le client REST se trouve dans `src/mikrotik.js`, la configuration dans
`src/mikrotik-config.js`.

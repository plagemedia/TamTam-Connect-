"""Interface du portail captif Tam-Tam Hotspot G-B.

FastAPI sert l'interface (Jinja2 + CSS + JavaScript) et relaie les appels
`/api/*` vers l'API Node existante : la logique métier (tickets, sessions,
routeur MikroTik) reste inchangée, seule l'interface est recréée en Python.

Démarrage local : uvicorn main:app --reload --port 3000
"""
from __future__ import annotations

import os
from pathlib import Path
from typing import Any

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates

BASE_DIR = Path(__file__).resolve().parent
API_URL = os.environ.get("API_URL", "http://api:3000").rstrip("/")
API_TIMEOUT = float(os.environ.get("API_TIMEOUT", "8"))

app = FastAPI(
    title="Tam-Tam Hotspot — portail",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)
app.mount("/static", StaticFiles(directory=str(BASE_DIR / "static")), name="static")
templates = Jinja2Templates(directory=str(BASE_DIR / "templates"))

# En-têtes propres au saut HTTP : jamais recopiés vers le navigateur.
HOP_BY_HOP = {
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailer",
    "trailers",
    "transfer-encoding",
    "upgrade",
    "host",
    "content-length",
    "content-encoding",
}

METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"]


def price_label(value: Any) -> str:
    return f"{int(value or 0):,}".replace(",", " ")


def duration_label(hours: Any) -> str:
    hours = int(hours or 0)
    if hours and hours % 24 == 0:
        days = hours // 24
        return f"{days} jour{'s' if days > 1 else ''}"
    return f"{hours} heures"


def decorate(plan: dict) -> dict:
    """Prépare un forfait pour l'affichage (libellés et liste d'avantages)."""
    description = plan.get("description") or ""
    return {
        "id": plan.get("id"),
        "name": plan.get("name") or "Forfait",
        "price": price_label(plan.get("price_fcfa")),
        "price_fcfa": int(plan.get("price_fcfa") or 0),
        "duration": duration_label(plan.get("duration_hours")),
        "speed": plan.get("speed_mbps"),
        "features": [part.strip() for part in description.split("•") if part.strip()],
    }


async def fetch_plans() -> tuple[dict | None, list[dict], str | None]:
    """Lit les forfaits de la zone active depuis l'API ; ne bloque jamais la page."""
    try:
        async with httpx.AsyncClient(timeout=API_TIMEOUT) as client:
            response = await client.get(f"{API_URL}/api/public/plans")
            response.raise_for_status()
            payload = response.json()
    except (httpx.HTTPError, ValueError):
        return None, [], "Les forfaits ne sont pas disponibles pour le moment."

    zone = payload.get("zone") or None
    plans = [decorate(plan) for plan in payload.get("plans") or []]
    return zone, plans, None


async def forward(request: Request, path: str) -> Response:
    """Relaie une requête vers l'API Node en conservant cookies et statut."""
    headers = {key: value for key, value in request.headers.items() if key.lower() not in HOP_BY_HOP}
    if request.client:
        headers["x-forwarded-for"] = request.client.host

    body = await request.body()
    try:
        async with httpx.AsyncClient(timeout=API_TIMEOUT, follow_redirects=False) as client:
            upstream = await client.request(
                request.method,
                f"{API_URL}{path}",
                headers=headers,
                content=body,
                params=request.query_params,
            )
    except httpx.HTTPError:
        return JSONResponse({"error": "api_unavailable"}, status_code=503)

    response = Response(content=upstream.content, status_code=upstream.status_code)
    for key, value in upstream.headers.multi_items():
        if key.lower() not in HOP_BY_HOP:
            response.headers.append(key, value)
    return response


@app.get("/healthz")
async def healthz() -> dict:
    return {"ok": True}


@app.get("/", response_class=HTMLResponse)
async def portal(request: Request):
    zone, plans, error = await fetch_plans()
    return templates.TemplateResponse(
        request,
        "index.html",
        {
            "zone": zone,
            "plans": plans,
            "error": error,
            "min_price_label": price_label(min((plan["price_fcfa"] for plan in plans), default=0)),
        },
    )


@app.api_route("/api/{path:path}", methods=METHODS)
async def proxy_api(request: Request, path: str) -> Response:
    return await forward(request, f"/api/{path}")


@app.api_route("/{path:path}", methods=METHODS)
async def proxy_app(request: Request, path: str) -> Response:
    """Console d'administration et fichiers statiques de l'application Node."""
    return await forward(request, f"/{path}")

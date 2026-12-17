"""
Supermerca2 Backend - Proxy seguro de Apify (Unimarc y Líder) + caché en Firestore.

Seguridad:
- El token de Apify vive SOLO aquí (variable de entorno), nunca dentro del APK.
- Cada petición debe traer el ID token de Firebase del usuario logueado
  (header "Authorization: Bearer <idToken>") y su correo debe estar en ALLOWED_EMAILS.
- Límite simple de peticiones por usuario para no agotar el saldo de Apify.
"""
import os
import re
import json
import time
import logging
import unicodedata
from collections import defaultdict, deque
from datetime import datetime
from pathlib import Path
from typing import Optional

import requests
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Header
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

import firebase_admin
from firebase_admin import auth as fb_auth
from firebase_admin import credentials, firestore
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token

_google_request = google_requests.Request()


def verify_firebase_session(token: str) -> dict:
    """Verifica el ID token de Firebase con las claves públicas de Google.
    No necesita la clave de servicio: solo el ID del proyecto (que no es secreto)."""
    decoded = google_id_token.verify_firebase_token(
        token, _google_request, audience=FIREBASE_PROJECT_ID, clock_skew_in_seconds=60
    )
    if not decoded or decoded.get("iss") != f"https://securetoken.google.com/{FIREBASE_PROJECT_ID}":
        raise ValueError("emisor inválido")
    if not decoded.get("sub"):
        raise ValueError("token sin usuario")
    decoded.setdefault("uid", decoded["sub"])
    return decoded

# ---------------------------------------------------------------------------
# Configuración
# ---------------------------------------------------------------------------
logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(levelname)s - %(message)s")
logger = logging.getLogger("supermerca2-backend")

env_path = Path(__file__).parent / ".env"
load_dotenv(dotenv_path=env_path)

APIFY_TOKEN = os.getenv("APIFY_TOKEN", "").strip().strip('"\'')
if not APIFY_TOKEN.startswith("apify_api_"):
    # Vacío o todavía con el texto de ejemplo del .env
    APIFY_TOKEN = ""
FIREBASE_CREDENTIALS_PATH = os.getenv("FIREBASE_CREDENTIALS_PATH", "firebase_credenciales.json").strip()
FIREBASE_CREDENTIALS_JSON = os.getenv("FIREBASE_CREDENTIALS_JSON", "").strip()  # para Render
# Sin clave de servicio igual se puede verificar el login: basta el ID del proyecto (no es secreto).
FIREBASE_PROJECT_ID = os.getenv("FIREBASE_PROJECT_ID", "eva4-demo").strip()
ALLOWED_EMAILS = {
    e.strip().lower() for e in os.getenv("ALLOWED_EMAILS", "").split(",") if e.strip()
}
RATE_LIMIT_PER_MINUTE = int(os.getenv("RATE_LIMIT_PER_MINUTE", "30"))
PORT = int(os.getenv("PORT", "8000"))

STORES = {
    "unimarc": {
        "actor": os.getenv("APIFY_UNIMARC_ACTOR_ID", "scraperschile~unimarc"),
        "name": "Unimarc", "color": "#e11d48", "logoLetter": "u",
        "home": "https://www.unimarc.cl",
    },
    "lider": {
        "actor": os.getenv("APIFY_LIDER_ACTOR_ID", "scraperschile~lider-cl"),
        "name": "Líder", "color": "#0284c7", "logoLetter": "★",
        "home": "https://www.lider.cl",
    },
}

# ---------------------------------------------------------------------------
# Firebase Admin (verificación de login + caché en Firestore)
# ---------------------------------------------------------------------------
db = None          # Firestore (solo con clave de servicio)
auth_ready = False # verificación de login (basta el ID del proyecto)
try:
    cred = None
    if FIREBASE_CREDENTIALS_JSON:
        cred = credentials.Certificate(json.loads(FIREBASE_CREDENTIALS_JSON))
    else:
        cred_file = Path(FIREBASE_CREDENTIALS_PATH)
        if not cred_file.is_absolute():
            cred_file = Path(__file__).parent / cred_file
        if cred_file.exists():
            cred = credentials.Certificate(str(cred_file))

    if not firebase_admin._apps:
        if cred:
            firebase_admin.initialize_app(cred)
        else:
            # Modo solo-login: verify_id_token usa las claves públicas de Google.
            firebase_admin.initialize_app(options={"projectId": FIREBASE_PROJECT_ID})
    auth_ready = True
    if cred:
        db = firestore.client()
        logger.info("Firebase Admin inicializado (login + Firestore)")
    else:
        logger.info(f"Firebase Admin en modo solo-login (proyecto {FIREBASE_PROJECT_ID}); sin clave de servicio no se usa Firestore")
except Exception as e:
    logger.error(f"Firebase Admin NO inicializado ({e}). Todas las rutas protegidas responderán 503.")

if not ALLOWED_EMAILS:
    logger.warning("ALLOWED_EMAILS está vacío: nadie podrá usar las rutas protegidas.")

# ---------------------------------------------------------------------------
# App
# ---------------------------------------------------------------------------
app = FastAPI(
    title="Supermerca2 Backend",
    description="Proxy seguro de Apify para comparar precios en Unimarc y Líder",
    version="2.0.0",
)

# La app móvil no usa cookies; el token va en el header Authorization.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type"],
)

_request_log: dict = defaultdict(deque)


def require_member(authorization: Optional[str] = Header(default=None)) -> dict:
    """Valida el ID token de Firebase y que el correo esté autorizado."""
    if not auth_ready:
        raise HTTPException(status_code=503, detail="Servidor sin Firebase configurado")
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Falta el token de sesión")

    token = authorization.split(" ", 1)[1].strip()
    try:
        # clock_skew_seconds: tolera relojes desfasados unos segundos entre el celular, el PC y Google
        decoded = verify_firebase_session(token)
    except Exception as e:
        logger.warning(f"Token rechazado: {type(e).__name__}: {str(e)[:200]}")
        raise HTTPException(status_code=401, detail="Sesión inválida o expirada")

    email = (decoded.get("email") or "").lower()
    if email not in ALLOWED_EMAILS:
        raise HTTPException(status_code=403, detail="Usuario no autorizado")

    # Límite de peticiones por minuto por usuario
    uid = decoded["uid"]
    now = time.time()
    log = _request_log[uid]
    while log and now - log[0] > 60:
        log.popleft()
    if len(log) >= RATE_LIMIT_PER_MINUTE:
        raise HTTPException(status_code=429, detail="Demasiadas consultas, espera un minuto")
    log.append(now)

    return decoded


# ---------------------------------------------------------------------------
# Apify
# ---------------------------------------------------------------------------
def parse_price(val) -> int:
    if isinstance(val, (int, float)):
        return int(round(val))
    if isinstance(val, str):
        digits = re.sub(r"[^0-9]", "", val)
        return int(digits) if digits else 0
    return 0


def run_apify_actor(actor_id: str, payload: dict) -> list:
    """Ejecuta un actor de Apify de forma síncrona y devuelve la lista de resultados (puede ser vacía)."""
    if not APIFY_TOKEN:
        raise HTTPException(status_code=503, detail="APIFY_TOKEN no configurado en el servidor")

    # memory=512 / timeout=60: con 15 s Unimarc (proxy residencial) no alcanzaba a terminar.
    # El token va en el header (no en la URL) para que no quede en logs.
    url = f"https://api.apify.com/v2/acts/{actor_id}/run-sync-get-dataset-items"
    try:
        res = requests.post(
            url,
            params={"memory": 512, "timeout": 60},
            json=payload,
            headers={"Authorization": f"Bearer {APIFY_TOKEN}"},
            timeout=75,
        )
    except requests.exceptions.Timeout:
        logger.warning(f"Timeout en Apify ({actor_id})")
        return []
    except Exception as e:
        logger.error(f"Error de red con Apify ({actor_id}): {e}")
        return []

    if res.status_code not in (200, 201):
        try:
            msg = (res.json().get("error") or {}).get("message", "")
        except Exception:
            msg = ""
        logger.error(f"Apify {actor_id} respondió {res.status_code} {msg}")
        return []

    data = res.json()
    if isinstance(data, list):
        return [d for d in data if isinstance(d, dict)]
    if isinstance(data, dict) and isinstance(data.get("items"), list):
        return [d for d in data["items"] if isinstance(d, dict)]
    return []


def normalize_item(store_id: str, it: dict) -> Optional[dict]:
    meta = STORES[store_id]
    if store_id == "lider":
        price = parse_price(it.get("price") or ((it.get("priceInfo") or {}).get("currentPrice") or {}).get("price") or 0)
        title = it.get("name") or ""
        url = it.get("url") or (f"https://www.lider.cl{it['canonical_url']}" if it.get("canonical_url") else meta["home"])
        photo = it.get("thumbnail") or it.get("images") or ""
    else:  # unimarc
        price = parse_price(it.get("price") or it.get("currentPrice") or it.get("precio") or 0)
        title = it.get("name") or it.get("title") or it.get("nombre") or ""
        url = it.get("url") or meta["home"]
        photo = it.get("imageUrl") or it.get("image") or it.get("img") or ""

    if isinstance(photo, list):
        photo = photo[0] if photo else ""
    if price <= 0:
        return None

    return {
        "id": store_id,
        "name": meta["name"],
        "color": meta["color"],
        "logoLetter": meta["logoLetter"],
        "price": price,
        "productTitle": str(title).strip(),
        "brand": str(it.get("brand") or it.get("marca") or "").strip(),
        "url": url,
        "photoUrl": str(photo).strip(),
        "isReal": True,
    }


# ---------------------------------------------------------------------------
# Coincidencia de productos
# Las tiendas devuelven el resultado de su buscador, que muchas veces NO es el mismo
# producto (otra marca u otro tamaño). Se puntúa cada candidato contra la referencia.
# ---------------------------------------------------------------------------
STOPWORDS = {"de", "con", "sin", "para", "el", "la", "los", "las", "un", "una", "y", "en", "del", "al", "x"}
SIZE_RE = re.compile(r"(\d+(?:[.,]\d+)?)\s*(ml|cc|lts?|litros?|l|kgs?|kilos?|grs?|gramos?|g)\b", re.I)


def _strip_accents(text: str) -> str:
    return unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")


def tokens(text: str) -> set:
    # "Lay's" -> "lays" (sin el apóstrofo quedaría "lay" y calzaría con "Lay-Flat")
    text = re.sub(r"['’`´]", "", text or "")
    clean = re.sub(r"[^a-z0-9 ]", " ", _strip_accents(text.lower()))
    return {t for t in clean.split() if len(t) > 1 and t not in STOPWORDS and not t.isdigit()}


def parse_size(text: str) -> Optional[float]:
    """Devuelve el tamaño normalizado (ml o g) o None. '1 L' -> 1000, '500 g' -> 500."""
    m = SIZE_RE.search(_strip_accents((text or "").lower()))
    if not m:
        return None
    value = float(m.group(1).replace(",", "."))
    unit = m.group(2).lower()
    if unit.startswith("l") or unit.startswith("kg") or unit.startswith("kilo"):
        value *= 1000
    return value


def size_kind(text: str) -> Optional[str]:
    """'volume' (ml, L) o 'weight' (g, kg): 1 kg no es lo mismo que 1 L."""
    m = SIZE_RE.search(_strip_accents((text or "").lower()))
    if not m:
        return None
    u = m.group(2).lower()
    return "volume" if u in ("ml", "cc") or u.startswith("l") else "weight"


def match_score(reference: str, brand: str, cand: dict) -> float:
    ref_tokens = tokens(reference)
    if not ref_tokens:
        return 0.5
    cand_text = f"{cand.get('productTitle', '')} {cand.get('brand', '')}"
    cand_tokens = tokens(cand_text)
    score = len(ref_tokens & cand_tokens) / len(ref_tokens)

    brand_tokens = tokens(brand)
    if brand_tokens:
        if brand_tokens & cand_tokens:
            score += 0.1
        else:
            score *= 0.7  # otra marca: casi seguro es otro producto

    ref_size, cand_size = parse_size(reference), parse_size(cand.get("productTitle", ""))
    if ref_size and cand_size:
        same_kind = size_kind(reference) == size_kind(cand.get("productTitle", ""))
        score = score + 0.15 if same_kind and abs(ref_size - cand_size) < 1 else score * 0.6
    elif ref_size and not cand_size:
        score *= 0.85  # no se puede confirmar el tamaño

    return round(min(score, 1.0), 2)


def match_level(score: float) -> str:
    if score >= 0.7:
        return "alta"
    if score >= 0.45:
        return "media"
    return "baja"


# ---------------------------------------------------------------------------
# Rutas
# ---------------------------------------------------------------------------
class PriceRequest(BaseModel):
    query: str
    fallback: Optional[str] = None   # término alternativo si la búsqueda principal no encuentra nada
    reference: Optional[str] = None  # nombre (y tamaño) del producto buscado, para puntuar coincidencias
    brand: Optional[str] = None
    limit: int = Field(default=5, ge=1, le=8)
    # Producto que el usuario ya confirmó para este código de barras en esta tienda
    preferUrl: Optional[str] = None
    preferTitle: Optional[str] = None


def _norm_title(t: str) -> str:
    return re.sub(r"[^a-z0-9]", "", _strip_accents((t or "").lower()))


def _norm_url(u: str) -> str:
    return (u or "").split("?")[0].rstrip("/").lower()


@app.get("/")
def root():
    return {
        "status": "online",
        "service": "Supermerca2 Backend",
        "apify": bool(APIFY_TOKEN),
        "auth": auth_ready,
        "stores": list(STORES.keys()),
    }


@app.post("/api/prices/{store_id}")
def store_price(store_id: str, req: PriceRequest, user: dict = Depends(require_member)):
    """
    Busca un producto en una tienda (unimarc o lider).
    Devuelve el mejor candidato ('item') y las demás opciones ('candidates'),
    cada una con su nivel de coincidencia, para que el usuario corrija si no es el mismo producto.
    """
    if store_id not in STORES:
        raise HTTPException(status_code=404, detail="Tienda no soportada")

    terms = [t.strip() for t in (req.query, req.fallback) if t and t.strip()]
    terms = [t[:120] for t in terms if len(t) >= 3]
    if not terms:
        raise HTTPException(status_code=400, detail="Término de búsqueda muy corto")

    reference = (req.reference or "").strip()[:160]

    for term in terms:
        is_barcode = term.isdigit()
        # Se piden ~20 resultados y se elige el que mejor coincide: el buscador de Líder
        # mezcla marketplace y el producto correcto no siempre sale primero.
        fetch_n = 3 if is_barcode else 20
        payload = {"term": term, "maxItems": fetch_n, "maxPages": 1, "pageSize": fetch_n}

        candidates = []
        seen = set()
        for raw in run_apify_actor(STORES[store_id]["actor"], payload):
            item = normalize_item(store_id, raw)
            if not item:
                continue
            key = (item["productTitle"].lower(), item["price"])
            if key in seen:
                continue
            seen.add(key)
            score = match_score(reference or term, req.brand or "", item) if (reference or not is_barcode) else 0.5
            # Una búsqueda exacta por código de barras cuyo primer resultado existe es casi siempre el mismo producto
            if is_barcode and not candidates:
                score = max(score, 0.9)
            item["matchScore"] = score
            item["match"] = match_level(score)
            # ¿Es el mismo producto que el usuario eligió antes? -> confirmado
            if (req.preferUrl and _norm_url(item.get("url")) == _norm_url(req.preferUrl)
                    and _norm_url(req.preferUrl) != _norm_url(STORES[store_id]["home"])) or \
               (req.preferTitle and _norm_title(item["productTitle"]) == _norm_title(req.preferTitle)):
                item["matchScore"] = 1.01
                item["match"] = "confirmada"
            candidates.append(item)

        best = max(candidates, key=lambda c: c["matchScore"]) if candidates else None
        logger.info(
            f"[{store_id}] buscó '{term}' -> {len(candidates)} resultados"
            + (f"; mejor: '{best['productTitle']}' ${best['price']} ({best['match']})" if best else "")
        )
        if candidates:
            candidates.sort(key=lambda c: (-c["matchScore"], c["price"]))
            candidates = candidates[: req.limit]
            return {"success": True, "item": candidates[0], "candidates": candidates, "searchedTerm": term}

    return {"success": False, "item": None, "candidates": []}


class ScanRequest(BaseModel):
    codigo: Optional[str] = None
    search: Optional[str] = None


@app.post("/api/scan")
def scan_product(req: ScanRequest, user: dict = Depends(require_member)):
    """(Compatibilidad) Busca un código en Unimarc y lo guarda en el catálogo de Firestore."""
    codigo = (req.codigo or req.search or "").strip()
    if not codigo:
        raise HTTPException(status_code=400, detail="El campo 'codigo' es requerido")

    raws = run_apify_actor(STORES["unimarc"]["actor"], {"term": codigo, "maxItems": 1, "maxPages": 1})
    item = normalize_item("unimarc", raws[0]) if raws else None
    if not item:
        return {"success": False, "error": "Producto no encontrado en Unimarc", "codigo": codigo}

    try:
        if db is None:
            raise RuntimeError("sin clave de servicio, no se guarda en Firestore")
        db.collection("products").document(codigo).set({
            "name": item["productTitle"],
            "brand": item["brand"],
            "photoUrl": item["photoUrl"],
            "updatedAt": firestore.SERVER_TIMESTAMP,
            "priceHistory": firestore.ArrayUnion([{
                "date": datetime.now().strftime("%d-%m-%Y"),
                "price": item["price"],
            }]),
        }, merge=True)
    except Exception as e:
        logger.error(f"Error guardando {codigo} en Firestore: {e}")

    return {
        "success": True,
        "producto": {
            "id": codigo,
            "nombre": item["productTitle"],
            "marca": item["brand"],
            "precio": item["price"],
            "photoUrl": item["photoUrl"],
            "img": item["photoUrl"],
        },
    }


if __name__ == "__main__":
    import uvicorn
    logger.info(f"Iniciando servidor en http://0.0.0.0:{PORT}")
    uvicorn.run(app, host="0.0.0.0", port=PORT)

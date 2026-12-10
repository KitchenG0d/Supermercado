import os
import json
import logging
from datetime import datetime
from pathlib import Path
from typing import Optional

import requests
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Body
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

import firebase_admin
from firebase_admin import credentials, firestore

# Configuración de logging
logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(levelname)s - %(message)s")
logger = logging.getLogger("supermerca2-backend")

# Cargar variables de entorno desde .env
env_path = Path(__file__).parent / ".env"
load_dotenv(dotenv_path=env_path)

APIFY_TOKEN = os.getenv("APIFY_TOKEN", "").strip()
APIFY_ACTOR_ID = os.getenv("APIFY_ACTOR_ID", "scraperschile~unimarc").strip()
FIREBASE_CREDENTIALS_PATH = os.getenv("FIREBASE_CREDENTIALS_PATH", "firebase_credenciales.json").strip()
PORT = int(os.getenv("PORT", "8000"))

# Inicializar Firebase Admin SDK
db = None
try:
    cred_file = Path(FIREBASE_CREDENTIALS_PATH)
    if not cred_file.is_absolute():
        cred_file = Path(__file__).parent / cred_file
    
    if cred_file.exists():
        if not firebase_admin._apps:
            cred = credentials.Certificate(str(cred_file))
            firebase_admin.initialize_app(cred)
        db = firestore.client()
        logger.info(f"Firebase Firestore conectado exitosamente usando {cred_file}")
    else:
        logger.warning(f"No se encontró el archivo de credenciales en {cred_file}. La caché de Firestore en Python estará deshabilitada.")
except Exception as e:
    logger.error(f"Error inicializando Firebase Admin: {e}")

# Inicializar FastAPI
app = FastAPI(
    title="Supermerca2 Backend - Unimarc Scraper & Cache",
    description="API para consultar productos de Unimarc mediante Apify y cachear en Firebase Firestore",
    version="1.0.0"
)

# Configurar CORS para permitir peticiones desde React Native / Expo
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class ScanRequest(BaseModel):
    codigo: Optional[str] = None
    search: Optional[str] = None

def extract_product_data(item: dict) -> dict:
    """
    Extrae de forma robusta nombre, marca, precio e imagen del objeto retornado por Apify
    """
    nombre = item.get("name") or item.get("title") or item.get("productName") or item.get("nombre") or "Producto sin nombre"
    marca = item.get("brand") or item.get("brandName") or item.get("marca") or ""
    
    # Extracción y parseo de precio
    precio_raw = (
        item.get("price") 
        or item.get("currentPrice") 
        or item.get("finalPrice") 
        or item.get("precio") 
        or item.get("priceNormal") 
        or 0
    )
    
    precio = 0.0
    if isinstance(precio_raw, (int, float)):
        precio = float(precio_raw)
    elif isinstance(precio_raw, str):
        digits = "".join(ch for ch in precio_raw if ch.isdigit())
        precio = float(digits) if digits else 0.0

    # Imagen
    imagen_url = item.get("imageUrl") or item.get("image") or item.get("img") or ""
    if isinstance(imagen_url, list) and len(imagen_url) > 0:
        imagen_url = imagen_url[0]
        
    return {
        "nombre": str(nombre).strip(),
        "marca": str(marca).strip(),
        "precio": precio,
        "photoUrl": str(imagen_url).strip()
    }

def fetch_from_apify(codigo: str) -> Optional[dict]:
    """
    Ejecuta el actor de Apify de Unimarc con el payload {"search": codigo, "maxItems": 1}
    y retorna los datos limpios del producto.
    """
    if not APIFY_TOKEN or APIFY_TOKEN == "tu_apify_token_aqui":
        logger.error("APIFY_TOKEN no está configurado en backend/.env")
        raise HTTPException(
            status_code=500, 
            detail="APIFY_TOKEN no está configurado. Por favor agrega tu token en backend/.env"
        )
    
    # Endpoint síncrono de Apify para ejecutar el actor y recibir el dataset resultante
    actor_endpoint = f"https://api.apify.com/v2/acts/{APIFY_ACTOR_ID}/run-sync-get-dataset-items?token={APIFY_TOKEN}"
    
    payload = {
        "term": codigo,
        "search": codigo,
        "maxPages": 1,
        "maxItems": 1
    }
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {APIFY_TOKEN}"
    }
    
    logger.info(f"Llamando a Apify ({APIFY_ACTOR_ID}) para código: {codigo}")
    
    try:
        response = requests.post(actor_endpoint, json=payload, headers=headers, timeout=50)
        
        if response.status_code not in (200, 201):
            logger.error(f"Error en respuesta de Apify ({response.status_code}): {response.text}")
            return None
            
        data = response.json()
        if isinstance(data, list) and len(data) > 0:
            first_item = data[0]
            return extract_product_data(first_item)
        elif isinstance(data, dict) and "items" in data and len(data["items"]) > 0:
            return extract_product_data(data["items"][0])
            
        logger.info(f"Apify no encontró resultados para el código: {codigo}")
        return None
        
    except requests.exceptions.Timeout:
        logger.error("Timeout esperando respuesta de Apify")
        raise HTTPException(status_code=504, detail="Tiempo de espera agotado al consultar Unimarc en Apify")
    except Exception as e:
        logger.error(f"Excepción al consultar Apify: {e}")
        raise HTTPException(status_code=500, detail=f"Error consultando Apify: {str(e)}")

def save_to_firestore(codigo: str, prod_info: dict):
    """
    Guarda el resultado en Firebase Firestore usando el código de barras como ID
    """
    if db is None:
        logger.warning("Firestore client no inicializado; no se pudo guardar en caché")
        return
        
    today_str = datetime.now().strftime("%d-%m-%Y")
    
    doc_payload = {
        "name": prod_info["nombre"],
        "brand": prod_info["marca"],
        "price": prod_info["precio"],
        "photoUrl": prod_info.get("photoUrl", ""),
        "source": "unimarc_apify",
        "updatedAt": firestore.SERVER_TIMESTAMP,
        "priceHistory": firestore.ArrayUnion([{
            "date": today_str,
            "price": prod_info["precio"]
        }])
    }
    
    try:
        # Guardar en la colección 'products' (utilizada por la app de Expo)
        db.collection("products").document(codigo).set(doc_payload, merge=True)
        # Guardar también en 'productos' por consistencia
        db.collection("productos").document(codigo).set(doc_payload, merge=True)
        logger.info(f"Producto {codigo} guardado exitosamente en Firestore (products y productos)")
    except Exception as e:
        logger.error(f"Error guardando {codigo} en Firestore: {e}")

@app.get("/")
def root():
    return {
        "status": "online",
        "service": "Supermerca2 Backend - Unimarc Scraper & Cache",
        "firebase_connected": db is not None,
        "apify_configured": bool(APIFY_TOKEN and APIFY_TOKEN != "tu_apify_token_aqui")
    }

@app.post("/api/scan")
def scan_product(req: ScanRequest):
    """
    Endpoint principal consumido por la app móvil.
    Recibe {'codigo': '...'} o {'search': '...'}, consulta Apify Unimarc,
    guarda en Firestore y responde con los datos.
    """
    codigo = req.codigo or req.search
    if not codigo:
        raise HTTPException(status_code=400, detail="El campo 'codigo' es requerido")
        
    codigo = str(codigo).strip()
    
    # 1. Consultar Unimarc vía Apify
    prod_data = fetch_from_apify(codigo)
    
    if not prod_data:
        return {
            "success": False,
            "error": "Producto no encontrado en Unimarc",
            "codigo": codigo
        }
        
    # 2. Guardar en Firebase Firestore usando el código de barras como ID
    save_to_firestore(codigo, prod_data)
    
    # 3. Responder al celular
    return {
        "success": True,
        "producto": {
            "id": codigo,
            "nombre": prod_data["nombre"],
            "marca": prod_data["marca"],
            "precio": prod_data["precio"],
            "photoUrl": prod_data.get("photoUrl", ""),
            "img": prod_data.get("photoUrl", "")
        }
    }

@app.get("/api/scan/{codigo}")
def scan_product_get(codigo: str):
    """Permite probar cómodamente desde el navegador pasando el código en la URL"""
    return scan_product(ScanRequest(codigo=codigo))

if __name__ == "__main__":
    import uvicorn
    logger.info(f"Iniciando servidor en http://0.0.0.0:{PORT}")
    uvicorn.run(app, host="0.0.0.0", port=PORT)

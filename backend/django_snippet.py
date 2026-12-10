"""
SNIPPET DE REFERENCIA PARA DJANGO (c:/Users/KitchenGod/Documents/Supermercado/core_app/views.py)
-----------------------------------------------------------------------------------------------
Si deseas integrar esta funcionalidad directamente en tu backend existente de Django,
reemplaza tu función `api_scan_producto` en `core_app/views.py` con este código:
"""

import os
import json
import requests
from datetime import datetime
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
import firebase_admin
from firebase_admin import credentials, firestore

# Inicializar Firebase si aún no está inicializado
if not firebase_admin._apps:
    cred_path = os.path.join(os.path.dirname(__file__), '..', 'firebase_credenciales.json')
    if os.path.exists(cred_path):
        cred = credentials.Certificate(cred_path)
        firebase_admin.initialize_app(cred)

def get_firestore_db():
    if firebase_admin._apps:
        return firestore.client()
    return None

APIFY_TOKEN = os.getenv("APIFY_TOKEN", "TU_TOKEN_DE_APIFY")
APIFY_ACTOR_ID = os.getenv("APIFY_ACTOR_ID", "scraperschile~unimarc")

@csrf_exempt
def api_scan_producto(request):
    """
    1. Recibe el código de barras
    2. Consulta Unimarc en Apify con {"search": codigo, "maxItems": 1}
    3. Guarda en Firestore (colección 'products' y 'productos')
    4. Responde con los datos al cliente móvil
    """
    if request.method == 'POST':
        try:
            data = json.loads(request.body)
            codigo = str(data.get('codigo') or data.get('search') or '').strip()
            
            if not codigo:
                return JsonResponse({'success': False, 'error': 'Código no proporcionado'}, status=400)

            # Consulta a Apify
            endpoint = f"https://api.apify.com/v2/acts/{APIFY_ACTOR_ID}/run-sync-get-dataset-items?token={APIFY_TOKEN}"
            resp = requests.post(endpoint, json={"search": codigo, "maxItems": 1}, timeout=45)
            
            if resp.status_code not in (200, 201):
                return JsonResponse({'success': False, 'error': f'Error en Apify: {resp.status_code}'}, status=502)

            items = resp.json()
            if not items or len(items) == 0:
                return JsonResponse({'success': False, 'error': 'Producto no encontrado en Unimarc'})

            item = items[0]
            nombre = item.get("name") or item.get("title") or item.get("productName") or "Producto sin nombre"
            marca = item.get("brand") or item.get("brandName") or ""
            
            precio_raw = item.get("price") or item.get("currentPrice") or item.get("finalPrice") or item.get("precio") or 0
            precio = 0.0
            if isinstance(precio_raw, (int, float)):
                precio = float(precio_raw)
            elif isinstance(precio_raw, str):
                digits = "".join(ch for ch in precio_raw if ch.isdigit())
                precio = float(digits) if digits else 0.0

            img = item.get("imageUrl") or item.get("image") or item.get("img") or ""
            if isinstance(img, list) and len(img) > 0:
                img = img[0]

            producto_info = {
                'id': codigo,
                'nombre': str(nombre).strip(),
                'marca': str(marca).strip(),
                'precio': precio,
                'photoUrl': str(img).strip(),
                'img': str(img).strip()
            }

            # Guardar en Firebase Firestore
            db = get_firestore_db()
            if db:
                today_str = datetime.now().strftime("%d-%m-%Y")
                doc_payload = {
                    "name": producto_info["nombre"],
                    "brand": producto_info["marca"],
                    "price": producto_info["precio"],
                    "photoUrl": producto_info["photoUrl"],
                    "source": "unimarc_apify",
                    "updatedAt": firestore.SERVER_TIMESTAMP,
                    "priceHistory": firestore.ArrayUnion([{
                        "date": today_str,
                        "price": producto_info["precio"]
                    }])
                }
                db.collection("products").document(codigo).set(doc_payload, merge=True)
                db.collection("productos").document(codigo).set(doc_payload, merge=True)

            return JsonResponse({'success': True, 'producto': producto_info})

        except Exception as e:
            return JsonResponse({'success': False, 'error': str(e)}, status=500)

    return JsonResponse({'success': False, 'error': 'Método no permitido'}, status=405)

"""
Script de prueba para el backend de Unimarc / Apify
Simula la llamada que realiza la app móvil a /api/scan
"""
import sys
import requests

def test_scan(codigo="7801234567890", base_url="http://localhost:8000"):
    print(f"Probando escaneo de código: {codigo} en {base_url}...")
    try:
        res = requests.post(f"{base_url}/api/scan", json={"codigo": codigo}, timeout=60)
        print(f"Status Code: {res.status_code}")
        print("Respuesta:")
        print(res.json())
    except Exception as e:
        print(f"Error conectando con el servidor: {e}")

if __name__ == "__main__":
    codigo_test = sys.argv[1] if len(sys.argv) > 1 else "7801234567890"
    test_scan(codigo_test)

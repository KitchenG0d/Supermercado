"""
Script de prueba del backend.

Uso:
  python backend/test_backend.py <ID_TOKEN_DE_FIREBASE> [termino] [url_base]

El ID token se obtiene desde la app logueada (auth.currentUser.getIdToken()).
Sin token, el backend debe responder 401 (eso también sirve como prueba de seguridad).
"""
import sys
import requests


def main():
    token = sys.argv[1] if len(sys.argv) > 1 else ""
    term = sys.argv[2] if len(sys.argv) > 2 else "leche colun"
    base_url = sys.argv[3] if len(sys.argv) > 3 else "http://localhost:8000"

    headers = {"Authorization": f"Bearer {token}"} if token else {}
    for store in ("unimarc", "lider", "tottus"):
        try:
            res = requests.post(f"{base_url}/api/prices/{store}", json={"query": term}, headers=headers, timeout=60)
            print(f"[{store}] {res.status_code}: {res.json()}")
        except Exception as e:
            print(f"[{store}] Error conectando con el servidor: {e}")


if __name__ == "__main__":
    main()

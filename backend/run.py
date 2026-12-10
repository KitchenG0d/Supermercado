import os
import sys
from pathlib import Path

backend_dir = Path(__file__).parent.resolve()
sys.path.insert(0, str(backend_dir))

if __name__ == "__main__":
    import uvicorn
    from dotenv import load_dotenv
    
    load_dotenv(backend_dir / ".env")
    port = int(os.getenv("PORT", "8000"))
    
    print(f"==================================================")
    print(f" Iniciando Backend de Supermerca2 (Unimarc Apify)")
    print(f" URL Local:    http://localhost:{port}")
    print(f" Documentación: http://localhost:{port}/docs")
    print(f"==================================================")
    
    uvicorn.run("backend.main:app", host="0.0.0.0", port=port, reload=True)

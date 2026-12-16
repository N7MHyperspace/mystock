"""MyStock API — run with: uvicorn app.main:app"""
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from .config import CORS_ORIGINS, FRONTEND_DIR
from .db import connect, init_db
from .routers import admin, auth, containers, homes, items, misc, persons, placements, rooms
from .security import create_codes, format_code
from .version import BUILD, VERSION


def bootstrap_first_code() -> None:
    """On a fresh database, print one access code so the first client can log in."""
    conn = connect()
    try:
        if conn.execute("SELECT COUNT(*) FROM access_codes").fetchone()[0] == 0:
            code = format_code(create_codes(conn, 1, "bootstrap")[0])
            banner = "=" * 48
            print(f"\n{banner}\n  MyStock {VERSION} ({BUILD})\n  First access code:  {code}\n"
                  f"  More codes: python manage.py codes new -n 5\n{banner}\n", flush=True)
    finally:
        conn.close()


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    bootstrap_first_code()
    yield


app = FastAPI(title="MyStock API", version=VERSION, lifespan=lifespan, docs_url="/api/docs",
              openapi_url="/api/openapi.json", redoc_url=None)

if CORS_ORIGINS:
    app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS, allow_credentials=True,
                       allow_methods=["*"], allow_headers=["*"])


@app.middleware("http")
async def csrf_guard(request: Request, call_next):
    """State-changing API calls must carry the X-MyStock header.

    Browsers cannot add a custom header to a cross-site request without a CORS preflight,
    so this blocks cross-site request forgery on top of the SameSite cookie.
    """
    path = request.url.path
    if (path.startswith("/api/") and not path.startswith("/api/admin/")
            and request.method not in ("GET", "HEAD", "OPTIONS")
            and "x-mystock" not in request.headers):
        return JSONResponse({"detail": "missing_x_mystock_header"}, status_code=403)
    return await call_next(request)


@app.get("/api/version", tags=["misc"])
def version():
    """Public: lets the web client check that it matches the server after an update."""
    return {"version": VERSION, "build": BUILD}


for r in (auth.router, admin.router, persons.router, items.router, rooms.router, containers.router, placements.router, homes.router, misc.router):
    app.include_router(r)

if FRONTEND_DIR:
    app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")

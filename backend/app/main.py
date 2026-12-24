"""MyStock API — run with: uvicorn app.main:app"""
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from .config import API_DOCS, CORS_ORIGINS, FRONTEND_DIR
from .db import connect, init_db
from .routers import admin, auth, containers, homes, items, misc, person_layout, persons, placements, rooms
from .security import create_codes, format_code, has_session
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


# The interactive docs are off unless MYSTOCK_API_DOCS=1: no need to hand a map of the API to strangers.
app = FastAPI(title="MyStock API", version=VERSION, lifespan=lifespan, redoc_url=None,
              docs_url="/api/docs" if API_DOCS else None,
              openapi_url="/api/openapi.json" if API_DOCS else None)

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
def version(logged_in: bool = Depends(has_session)):
    """Lets the web client check that it matches the server after an update.

    The exact commit is only given to logged-in devices: it would tell a stranger which code runs.
    """
    return {"version": VERSION, "build": BUILD} if logged_in else {"version": VERSION}


for r in (auth.router, admin.router, persons.router, person_layout.router, items.router, rooms.router, containers.router, placements.router, homes.router, misc.router):
    app.include_router(r)

if FRONTEND_DIR:
    app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")

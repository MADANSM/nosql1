"""FastAPI application entry point.

Run for development:   uvicorn app.main:app --reload --port 8000   (from backend/)
Run the built app:     uvicorn app.main:app --port 8000            (serves frontend/dist)
"""
import logging
import os
import threading
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.core import neo4j as db
from app.core.config import FRONTEND_DIST, ROOT, get_settings
from app.core.exceptions import register_exception_handlers
from app.routers import analytics, auth, dashboard, entities, graph, meta, reports, users
from app.services import user_service

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("crime-network")
# The driver logs every server notification (e.g. "index already exists") at INFO.
logging.getLogger("neo4j.notifications").setLevel(logging.ERROR)

SCHEMA_FILE = ROOT / "database" / "schema.cypher"
IS_VERCEL = bool(os.environ.get("VERCEL"))
_db_initialized = False
_db_init_lock = threading.Lock()


def init_database() -> None:
    """Verify Neo4j connectivity, apply idempotent schema, and seed default accounts."""
    global _db_initialized
    if _db_initialized:
        return
    with _db_init_lock:
        if _db_initialized:
            return
        settings = get_settings()
        db.verify_connectivity()
        ensure_schema()
        with db.session() as session:
            created = user_service.ensure_default_users(session)
        if created:
            log.warning(
                "Demo accounts created (%s). Change their passwords in Settings before sharing this "
                "installation; credentials are configured in .env.", ", ".join(created),
            )
        log.info("Connected to Neo4j at %s (database '%s')", settings.neo4j_uri, settings.neo4j_database)
        _db_initialized = True


def ensure_schema() -> None:
    """Create constraints and indexes (idempotent) so the app also works on a fresh database."""
    with db.session() as session:
        statements, buffer = [], []
        for line in SCHEMA_FILE.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line.startswith("//") or not line:
                continue
            buffer.append(line)
            if line.endswith(";"):
                statements.append(" ".join(buffer).rstrip(";"))
                buffer = []
        for statement in statements:
            session.run(statement).consume()


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        init_database()
    except Exception as exc:  # noqa: BLE001
        log.error("%s", exc)
        # On Vercel, keep the app booting so /api/health returns a clear 503
        # instead of crashing every route with FUNCTION_INVOCATION_FAILED.
        if not IS_VERCEL:
            raise
    yield
    db.close_driver()


app = FastAPI(
    title="Crime Network Relationship Analysis API",
    description=(
        "Investigative decision-support API over a Neo4j graph. Works only with synthetic "
        "or authorised data; metrics are leads, never proof of criminal activity."
    ),
    version="1.0.0",
    lifespan=lifespan,
)
register_exception_handlers(app)

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router, prefix="/api")
app.include_router(dashboard.router, prefix="/api")
app.include_router(meta.router, prefix="/api")
app.include_router(graph.router, prefix="/api")
app.include_router(analytics.router, prefix="/api")
app.include_router(reports.router, prefix="/api")
app.include_router(users.router, prefix="/api")
for router in entities.ALL_ENTITY_ROUTERS:
    app.include_router(router, prefix="/api")


@app.get("/api/health", tags=["meta"])
def health():
    """Unauthenticated liveness probe (used by tests and docker)."""
    try:
        if not _db_initialized:
            init_database()
        with db.session() as session:
            nodes = session.run("MATCH (n:Entity) RETURN count(n) AS n").single()["n"]
        return {"status": "ok", "entities": nodes}
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=503, detail="Neo4j is not reachable") from exc


# Serve the built React app when it exists (production-like single-port setup).
if not IS_VERCEL and get_settings().serve_frontend and (FRONTEND_DIST / "index.html").exists():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = FRONTEND_DIST / full_path
        if full_path and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(FRONTEND_DIST / "index.html")

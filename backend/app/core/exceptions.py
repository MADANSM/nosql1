"""Application-level errors and HTTP exception handlers.

Every error the API returns uses the same JSON shape so the React front end
can show one consistent message:

    {"detail": {"code": "not_found", "message": "...", "status": 404}}
"""
import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from neo4j.exceptions import ClientError, ConstraintError, ServiceUnavailable

log = logging.getLogger("crime-network")


class AppError(Exception):
    """Raise anywhere in a service or router to return a clean JSON error."""

    def __init__(self, status_code: int, code: str, message: str):
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message


def not_found(what: str, entity_id: str | None = None) -> AppError:
    target = f"{what} '{entity_id}'" if entity_id else what
    return AppError(404, "not_found", f"{target} was not found.")


def conflict(message: str) -> AppError:
    return AppError(409, "conflict", message)


def forbidden(message: str = "You do not have permission to perform this action.") -> AppError:
    return AppError(403, "forbidden", message)


def _payload(code: str, message: str, status: int, extra: dict | None = None) -> dict:
    body = {"code": code, "message": message, "status": status}
    if extra:
        body.update(extra)
    return {"detail": body}


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def handle_app_error(request: Request, exc: AppError):
        return JSONResponse(
            status_code=exc.status_code,
            content=_payload(exc.code, exc.message, exc.status_code),
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(request: Request, exc: RequestValidationError):
        # Turn Pydantic's verbose error list into one readable sentence.
        parts = []
        for error in exc.errors():
            field = ".".join(str(p) for p in error.get("loc", []) if p not in ("body", "query", "path"))
            message = error.get("msg", "invalid value")
            parts.append(f"{field}: {message}" if field else message)
        message = "; ".join(parts[:5]) or "Invalid request data."
        return JSONResponse(
            status_code=422,
            content=_payload("validation_error", message, 422, {"errors": exc.errors()}),
        )

    @app.exception_handler(ConstraintError)
    async def handle_constraint_error(request: Request, exc: ConstraintError):
        # A unique-constraint violation means the id already exists.
        return JSONResponse(
            status_code=409,
            content=_payload("conflict", "A record with this id already exists.", 409),
        )

    @app.exception_handler(ClientError)
    async def handle_client_error(request: Request, exc: ClientError):
        log.error("Neo4j client error: %s", exc)
        return JSONResponse(
            status_code=400,
            content=_payload("database_error", "The database rejected the request.", 400),
        )

    @app.exception_handler(ServiceUnavailable)
    async def handle_service_unavailable(request: Request, exc: ServiceUnavailable):
        return JSONResponse(
            status_code=503,
            content=_payload(
                "database_unavailable",
                "Neo4j is not reachable. Check that the database is running and that "
                "NEO4J_URI / NEO4J_USER / NEO4J_PASSWORD in .env are correct.",
                503,
            ),
        )

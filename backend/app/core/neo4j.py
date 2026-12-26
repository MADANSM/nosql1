"""Neo4j driver lifecycle and a small query helper."""
import os
from collections.abc import Generator
from contextlib import contextmanager

import certifi
from neo4j import GraphDatabase, Session
from neo4j.exceptions import ServiceUnavailable, AuthError

from app.core.config import get_settings

# Ensure AuraDB TLS verification works cleanly on Windows/Python 3.14
# when the OS trust store lacks an intermediate/root certificate.
os.environ.setdefault("SSL_CERT_FILE", certifi.where())

_driver = None


def get_driver():
    """Create the driver once and reuse it for the whole application."""
    global _driver
    if _driver is None:
        settings = get_settings()
        _driver = GraphDatabase.driver(
            settings.neo4j_uri,
            auth=(settings.neo4j_user, settings.neo4j_password),
            max_connection_pool_size=20,
            # AuraDB closes idle Bolt connections; recycle and health-check
            # pooled sockets so requests don't hit defunct connections (WinError 10054).
            max_connection_lifetime=300,
            liveness_check_timeout=30,
            keep_alive=True,
            connection_acquisition_timeout=30,
        )
    return _driver


def close_driver() -> None:
    global _driver
    if _driver is not None:
        _driver.close()
        _driver = None


def verify_connectivity() -> None:
    """Raise a clear error if Neo4j is unreachable or the credentials are wrong."""
    try:
        get_driver().verify_connectivity()
    except AuthError as exc:
        raise RuntimeError(
            "Neo4j rejected the credentials. Check NEO4J_USER / NEO4J_PASSWORD in .env."
        ) from exc
    except (ServiceUnavailable, OSError) as exc:
        raise RuntimeError(
            "Cannot reach Neo4j. Is the database running? Check NEO4J_URI in .env "
            "(start it with: docker compose up -d neo4j)."
        ) from exc


@contextmanager
def session() -> Generator[Session, None, None]:
    """Yield a Neo4j session bound to the configured database."""
    settings = get_settings()
    s = get_driver().session(database=settings.neo4j_database)
    try:
        yield s
    finally:
        s.close()

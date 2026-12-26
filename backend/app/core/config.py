"""Application settings.

Values are read from environment variables or from the project-root `.env`
file (see `.env.example`).  Every setting has a demo default so the project
runs out of the box; change the secrets before any real deployment.
"""
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

# backend/app/core/config.py -> project root is four levels up
ROOT = Path(__file__).resolve().parents[3]
BACKEND_DIR = ROOT / "backend"
FRONTEND_DIST = ROOT / "frontend" / "dist"


class Settings(BaseSettings):
    # --- Neo4j ---------------------------------------------------------------
    neo4j_uri: str = "bolt://localhost:7687"
    neo4j_user: str = "neo4j"
    neo4j_password: str = "password"
    neo4j_database: str = "neo4j"

    # --- Authentication ------------------------------------------------------
    # Used to sign JSON Web Tokens. Set a long random string in production:
    #   python -c "import secrets; print(secrets.token_hex(48))"
    jwt_secret: str = "dev-secret-change-me-0123456789abcdef"
    jwt_expire_minutes: int = 480

    # --- Demo investigator accounts (created at start-up if missing) --------
    admin_username: str = "admin"
    admin_password: str = "Admin@123"
    investigator_username: str = "investigator"
    investigator_password: str = "Investigator@123"
    viewer_username: str = "viewer"
    viewer_password: str = "Viewer@123"

    # --- Analytics -----------------------------------------------------------
    # "auto"  -> use the GDS plugin when it is installed, otherwise NetworkX
    # "networkx" -> always NetworkX (pure Python, always available)
    # "gds"    -> require GDS; falls back to NetworkX with a warning
    analytics_engine: str = "auto"

    # --- HTTP ----------------------------------------------------------------
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    # Serve the built React app (frontend/dist) from the API server.
    serve_frontend: bool = True

    model_config = SettingsConfigDict(
        env_file=str(ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    STL_DATA_DIR: Path = Path("../stl-hackathon-2026-grid-starter")
    STRATOS_DB_PATH: Path = Path("data/cache/stratos.sqlite")

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    @property
    def stl_data_dir(self) -> Path:
        return self.STL_DATA_DIR

    @property
    def stratos_db_path(self) -> Path:
        return self.STRATOS_DB_PATH


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
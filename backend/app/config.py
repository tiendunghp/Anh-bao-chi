from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "Ảnh Báo Chí - Lê Tiến Dũng"
    host: str = "0.0.0.0"
    port: int = 8000
    data_dir: Path = Path("./data")
    max_workers: int = 4

    # Google Drive OAuth 2.0
    google_client_id: str = ""
    google_client_secret: str = ""
    google_redirect_uri: str = "http://localhost:8000/api/v1/drive/oauth/callback"
    mobile_oauth_redirect: str = "anhbaochi://oauth-done"

    # Default journalistic processing values
    default_auto_light: bool = True
    default_color_adjust: int = 10
    default_denoise_sharpen: int = 80
    default_skin_smooth: int = 80
    default_long_edge: int = 2048
    default_jpeg_quality: int = 88

    @property
    def uploads_dir(self) -> Path:
        p = self.data_dir / "uploads"
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def outputs_dir(self) -> Path:
        p = self.data_dir / "outputs"
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def watermarks_dir(self) -> Path:
        p = self.data_dir / "watermarks"
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def tokens_file(self) -> Path:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        return self.data_dir / "drive_accounts.json"

    @property
    def jobs_file(self) -> Path:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        return self.data_dir / "jobs_state.json"


settings = Settings()

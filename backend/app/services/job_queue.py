from __future__ import annotations

import json
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Optional

from ..config import settings
from ..engine import PressPhotoPipeline
from ..models import BatchJob, DriveDestination, JobItem, JobItemStatus, ProcessingOptions
from .drive_service import drive_service


class JobQueueService:
    """Background batch queue manager supporting mobile uploads and server-side Drive folders."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._executor = ThreadPoolExecutor(max_workers=settings.max_workers)
        self._pipeline = PressPhotoPipeline()
        self._jobs: dict[str, BatchJob] = {}
        self._load_persisted_jobs()

    def _load_persisted_jobs(self) -> None:
        path = settings.jobs_file
        if not path.exists():
            return
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
            for jid, payload in raw.items():
                self._jobs[jid] = BatchJob.model_validate(payload)
        except Exception:
            self._jobs = {}

    def _persist(self) -> None:
        with self._lock:
            serialized = {jid: job.model_dump(mode="json") for jid, job in self._jobs.items()}
            settings.jobs_file.write_text(json.dumps(serialized, ensure_ascii=False, indent=2), encoding="utf-8")

    def list_jobs(self) -> list[BatchJob]:
        with self._lock:
            return sorted(self._jobs.values(), key=lambda j: j.created_at, reverse=True)

    def get_job(self, job_id: str) -> Optional[BatchJob]:
        with self._lock:
            return self._jobs.get(job_id)

    def _resolve_watermark_image(self, image_id: Optional[str]) -> Optional[Path]:
        if not image_id:
            return None
        matches = list(settings.watermarks_dir.glob(f"{image_id}.*"))
        return matches[0] if matches else None

    def create_upload_job(
        self,
        saved_files: list[tuple[str, Path]],
        options: ProcessingOptions,
        destination: Optional[DriveDestination] = None,
    ) -> BatchJob:
        job_id = f"job_{uuid.uuid4().hex[:10]}"
        items: list[JobItem] = []
        file_map: dict[str, Path] = {}

        job_dir = settings.uploads_dir / job_id
        job_dir.mkdir(parents=True, exist_ok=True)

        for original_name, path in saved_files:
            item_id = f"it_{uuid.uuid4().hex[:8]}"
            ext = path.suffix.lstrip(".").upper() or "IMG"
            final_src = job_dir / f"{item_id}_{original_name}"
            path.replace(final_src)
            items.append(
                JobItem(
                    id=item_id,
                    original_filename=original_name,
                    source_format=ext,
                    input_bytes=final_src.stat().st_size,
                    before_url=f"/api/v1/jobs/{job_id}/items/{item_id}/before",
                )
            )
            file_map[item_id] = final_src

        # Clean up empty staging parent if it exists
        if saved_files:
            staging_parent = saved_files[0][1].parent
            if staging_parent != job_dir and staging_parent.exists():
                try:
                    staging_parent.rmdir()
                except OSError:
                    pass

        job = BatchJob(
            id=job_id,
            source_type="upload",
            options=options,
            destination=destination,
            status="queued",
            total_items=len(items),
            items=items,
        )
        with self._lock:
            self._jobs[job_id] = job
        self._persist()

        self._executor.submit(self._run_job_items, job_id, file_map)
        return job

    def create_drive_folder_job(
        self,
        source_drive_url: str,
        source_account_id: Optional[str],
        options: ProcessingOptions,
        destination: Optional[DriveDestination] = None,
    ) -> BatchJob:
        job_id = f"job_{uuid.uuid4().hex[:10]}"
        job = BatchJob(
            id=job_id,
            source_type="drive_folder",
            source_drive_url=source_drive_url,
            options=options,
            destination=destination,
            status="queued",
            total_items=0,
            items=[],
        )
        with self._lock:
            self._jobs[job_id] = job
        self._persist()

        self._executor.submit(self._run_drive_folder_job, job_id, source_drive_url, source_account_id)
        return job

    def _run_drive_folder_job(self, job_id: str, source_drive_url: str, source_account_id: Optional[str]) -> None:
        job = self.get_job(job_id)
        if not job:
            return
        account_id = source_account_id or (job.destination.account_id if job.destination else None)
        if not account_id:
            with self._lock:
                job.status = "failed"
                job.error = "Cần kết nối ít nhất 1 tài khoản Google Drive để đọc thư mục nguồn."
            self._persist()
            return

        try:
            with self._lock:
                job.status = "processing"
            self._persist()

            dl_dir = settings.uploads_dir / job_id
            paths = drive_service.download_folder_images(account_id, source_drive_url, dl_dir)
            if not paths:
                with self._lock:
                    job.status = "failed"
                    job.error = "Không tìm thấy ảnh hợp lệ (RAW/HEIC/JPG/PNG) trong thư mục Google Drive này."
                self._persist()
                return

            file_map: dict[str, Path] = {}
            items: list[JobItem] = []
            for p in paths:
                item_id = f"it_{uuid.uuid4().hex[:8]}"
                items.append(
                    JobItem(
                        id=item_id,
                        original_filename=p.name,
                        source_format=p.suffix.lstrip(".").upper() or "IMG",
                        input_bytes=p.stat().st_size,
                        before_url=f"/api/v1/jobs/{job_id}/items/{item_id}/before",
                    )
                )
                file_map[item_id] = p

            with self._lock:
                job.items = items
                job.total_items = len(items)
            self._persist()

            self._run_job_items(job_id, file_map)
        except Exception as exc:
            with self._lock:
                job.status = "failed"
                job.error = str(exc)
            self._persist()

    def _run_job_items(self, job_id: str, file_map: dict[str, Path]) -> None:
        job = self.get_job(job_id)
        if not job:
            return

        with self._lock:
            job.status = "processing"
        self._persist()

        # Ensure destination folder Public flag if requested
        if job.destination:
            try:
                folder_info = drive_service.set_folder_public(
                    job.destination.account_id,
                    job.destination.folder_id,
                    job.destination.make_public,
                )
                with self._lock:
                    job.destination_folder_link = folder_info.web_view_link
            except Exception:
                # Non-fatal; individual upload will surface Drive errors if credentials expired
                pass

        wm_path = self._resolve_watermark_image(job.options.watermark.image_id)
        out_dir = settings.outputs_dir / job_id
        out_dir.mkdir(parents=True, exist_ok=True)

        for idx, item in enumerate(job.items, start=1):
            src_path = file_map.get(item.id)
            if not src_path or not src_path.exists():
                with self._lock:
                    item.status = JobItemStatus.failed
                    item.error = "Không tìm thấy file ảnh nguồn."
                    job.failed_items += 1
                self._persist()
                continue

            with self._lock:
                item.status = JobItemStatus.processing
                item.step_label = "Đang khởi động..."
                item.progress = 5
            self._persist()

            stem = Path(item.original_filename).stem
            prefix = job.options.file_prefix.strip()
            rename_base = job.options.rename_base.strip()
            if rename_base:
                out_filename = f"{rename_base}_{idx:03d}.jpg" if len(job.items) > 1 else f"{rename_base}.jpg"
            else:
                out_filename = f"{prefix}{stem}.jpg"
            out_path = out_dir / f"{item.id}_{out_filename}"

            def on_progress(label: str, pct: int, _item: JobItem = item) -> None:
                with self._lock:
                    _item.step_label = label
                    _item.progress = pct

            try:
                res = self._pipeline.process_file(
                    input_path=src_path,
                    output_path=out_path,
                    options=job.options,
                    watermark_image_path=wm_path,
                    progress_cb=on_progress,
                )

                drive_file_id: Optional[str] = None
                drive_web_link: Optional[str] = None
                if job.destination:
                    on_progress("Đang đẩy lên Google Drive", 97)
                    drive_file_id, drive_web_link = drive_service.upload_jpg(
                        account_id=job.destination.account_id,
                        folder_id=job.destination.folder_id,
                        file_path=out_path,
                        filename=out_filename,
                    )

                with self._lock:
                    item.status = JobItemStatus.done
                    item.step_label = "Đã lên Drive" if drive_file_id else "Hoàn tất sRGB"
                    item.progress = 100
                    item.output_filename = out_filename
                    item.output_bytes = res.output_bytes
                    item.rotation_applied_deg = res.rotation_applied_deg
                    item.faces_locked = res.faces_locked
                    item.text_regions_locked = res.text_regions_locked
                    item.after_url = f"/api/v1/jobs/{job_id}/items/{item.id}/after"
                    item.drive_file_id = drive_file_id
                    item.drive_web_link = drive_web_link
                    job.completed_items += 1
                self._persist()
            except Exception as exc:
                with self._lock:
                    item.status = JobItemStatus.failed
                    item.step_label = "Lỗi xử lý"
                    item.error = str(exc)
                    job.failed_items += 1
                self._persist()

        with self._lock:
            if job.failed_items == 0:
                job.status = "completed"
            elif job.completed_items > 0:
                job.status = "completed_with_errors"
            else:
                job.status = "failed"
        self._persist()

    def get_item_paths(self, job_id: str, item_id: str) -> tuple[Optional[Path], Optional[Path]]:
        job = self.get_job(job_id)
        if not job:
            return None, None
        item = next((i for i in job.items if i.id == item_id), None)
        if not item:
            return None, None

        upload_matches = list((settings.uploads_dir / job_id).glob(f"{item_id}_*"))
        if not upload_matches:
            upload_matches = list((settings.uploads_dir / job_id).glob(item.original_filename))
        before_path = upload_matches[0] if upload_matches else None

        output_matches = list((settings.outputs_dir / job_id).glob(f"{item_id}_*"))
        after_path = output_matches[0] if output_matches else None
        return before_path, after_path


job_queue_service = JobQueueService()

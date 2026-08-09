"""Central service manager for SCTD runtime services."""

from __future__ import annotations

import asyncio
import json
import os
import shutil
import subprocess
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

try:
    import psutil
except Exception:  # pragma: no cover - optional import guard
    psutil = None


@dataclass(frozen=True)
class ServiceConfig:
    name: str
    port: int
    health_url: str
    expected_engine: str | None
    command: list[str]
    cwd: Path
    log_file: Path
    err_file: Path
    ownership_tokens: tuple[str, ...]


class SctdServiceManagerV1:
    """Centralized lifecycle and health orchestration for local services."""

    def __init__(self, project_root: Path, mode: str = "production") -> None:
        self.project_root = Path(project_root)
        self.mode = str(mode or "production").strip().lower() or "production"
        self.logs_dir = self.project_root / "logs" / "services"
        self.logs_dir.mkdir(parents=True, exist_ok=True)
        self.state_file = self.logs_dir / "service-manager-state.json"
        self.manager_log_file = self.logs_dir / "service-manager.log"

        python_bin = self._resolve_python_bin()
        node_bin = shutil.which("node") or "node"

        self.services = {
            "backend": ServiceConfig(
                name="backend",
                port=8000,
                health_url="http://127.0.0.1:8000/api/health",
                expected_engine=None,
                command=[python_bin, "-m", "uvicorn", "backend.app:app", "--host", "127.0.0.1", "--port", "8000"],
                cwd=self.project_root,
                log_file=self.logs_dir / "backend.log",
                err_file=self.logs_dir / "backend-error.log",
                ownership_tokens=("backend.app:app", "uvicorn", "--port 8000"),
            ),
            "pdf": ServiceConfig(
                name="pdf",
                port=4174,
                health_url="http://127.0.0.1:4174/api/pdf/health",
                expected_engine="chromium-v2",
                command=[node_bin, "server.js"],
                cwd=self.project_root / "pdf-server",
                log_file=self.logs_dir / "pdf-server.log",
                err_file=self.logs_dir / "pdf-server-error.log",
                ownership_tokens=("server.js", "pdf-server", "127.0.0.1:4174"),
            ),
        }

        self.managed_pids: dict[str, int] = self._load_state()

    def _resolve_python_bin(self) -> str:
        venv_python = self.project_root / ".venv" / "Scripts" / "python.exe"
        if venv_python.exists():
            return str(venv_python)
        return shutil.which("python") or "python"

    def _utc_iso(self) -> str:
        return datetime.now(timezone.utc).isoformat()

    def _append_manager_log(self, level: str, message: str, extra: dict[str, Any] | None = None) -> None:
        payload = {
            "timestamp": self._utc_iso(),
            "level": level,
            "message": message,
            "extra": extra or {},
        }
        line = json.dumps(payload, ensure_ascii=True)
        with self.manager_log_file.open("a", encoding="utf-8") as fh:
            fh.write(line + "\n")

    def _load_state(self) -> dict[str, int]:
        if not self.state_file.exists():
            return {}
        try:
            data = json.loads(self.state_file.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                result: dict[str, int] = {}
                for key, value in data.items():
                    if isinstance(key, str) and isinstance(value, int):
                        result[key] = value
                return result
        except Exception:
            self._append_manager_log("warning", "Unable to parse service-manager state file; resetting state")
        return {}

    def _persist_state(self) -> None:
        self.state_file.write_text(json.dumps(self.managed_pids, ensure_ascii=True, indent=2), encoding="utf-8")

    def _get_process_meta(self, pid: int) -> dict[str, Any]:
        if psutil is None:
            return {"pid": pid, "name": "", "cmdline": "", "cwd": "", "exists": False}
        try:
            proc = psutil.Process(pid)
            cmdline = " ".join(proc.cmdline())
            cwd = proc.cwd()
            return {
                "pid": pid,
                "name": proc.name(),
                "cmdline": cmdline,
                "cwd": cwd,
                "exists": proc.is_running(),
            }
        except Exception:
            return {"pid": pid, "name": "", "cmdline": "", "cwd": "", "exists": False}

    def _get_port_owner_pid(self, port: int) -> int | None:
        if psutil is None:
            return None
        try:
            for conn in psutil.net_connections(kind="tcp"):
                if conn.status != psutil.CONN_LISTEN:
                    continue
                if not conn.laddr:
                    continue
                if int(conn.laddr.port) == int(port) and conn.pid:
                    return int(conn.pid)
        except Exception:
            return None
        return None

    def _belongs_to_project(self, config: ServiceConfig, meta: dict[str, Any]) -> bool:
        cmdline = str(meta.get("cmdline") or "").lower()
        cwd = str(meta.get("cwd") or "").lower()
        if not cmdline and not cwd:
            return False
        if str(config.cwd).lower() in cwd:
            return True
        return any(token.lower() in cmdline for token in config.ownership_tokens)

    async def checkServiceHealth(self, service_name: str, timeout_sec: float = 3.0) -> dict[str, Any]:
        config = self.services[service_name]
        start = time.perf_counter()
        try:
            async with httpx.AsyncClient(timeout=timeout_sec) as client:
                response = await client.get(config.health_url)
            payload = {}
            if "application/json" in str(response.headers.get("content-type", "")).lower():
                payload = response.json()
            engine = payload.get("engine")
            ready = response.status_code < 500
            if config.expected_engine is not None:
                ready = ready and payload.get("status") == "ok" and engine == config.expected_engine
            return {
                "status": "ok" if ready else "error",
                "ready": bool(ready),
                "service": service_name,
                "httpStatus": response.status_code,
                "engine": engine,
                "payload": payload,
                "elapsedMs": round((time.perf_counter() - start) * 1000, 2),
            }
        except Exception as error:
            return {
                "status": "error",
                "ready": False,
                "service": service_name,
                "error": str(error),
                "elapsedMs": round((time.perf_counter() - start) * 1000, 2),
            }

    async def getServiceStatus(self, service_name: str) -> dict[str, Any]:
        config = self.services[service_name]
        health = await self.checkServiceHealth(service_name)
        owner_pid = self._get_port_owner_pid(config.port)
        owner_meta = self._get_process_meta(owner_pid) if owner_pid else None
        return {
            "service": service_name,
            "port": config.port,
            "health": health,
            "ownerPid": owner_pid,
            "ownerMeta": owner_meta,
            "managedPid": self.managed_pids.get(service_name),
        }

    def _build_subprocess_kwargs(self, config: ServiceConfig, out_handle, err_handle) -> dict[str, Any]:
        kwargs: dict[str, Any] = {
            "cwd": str(config.cwd),
            "stdout": out_handle,
            "stderr": err_handle,
            "stdin": subprocess.DEVNULL,
            "shell": False,
            "env": {
                **os.environ,
                "SCTD_RUNTIME_MODE": self.mode,
                "NODE_ENV": "production" if self.mode != "development" else "development",
            },
        }
        if os.name == "nt" and self.mode != "development":
            kwargs["creationflags"] = (
                subprocess.CREATE_NEW_PROCESS_GROUP
                | subprocess.DETACHED_PROCESS
                | subprocess.CREATE_NO_WINDOW
            )
            startupinfo = subprocess.STARTUPINFO()
            startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW
            startupinfo.wShowWindow = 0
            kwargs["startupinfo"] = startupinfo
        return kwargs

    def _terminate_pid(self, pid: int, timeout_sec: float = 8.0) -> bool:
        if psutil is None:
            return False
        try:
            proc = psutil.Process(pid)
            proc.terminate()
            proc.wait(timeout=timeout_sec)
            return True
        except psutil.TimeoutExpired:
            try:
                proc.kill()
                proc.wait(timeout=3.0)
                return True
            except Exception:
                return False
        except Exception:
            return False

    async def stopService(self, service_name: str, managed_only: bool = True) -> dict[str, Any]:
        config = self.services[service_name]
        pid = self.managed_pids.get(service_name)
        source = "managed"
        if pid is None and not managed_only:
            owner = self._get_port_owner_pid(config.port)
            if owner is not None:
                owner_meta = self._get_process_meta(owner)
                if self._belongs_to_project(config, owner_meta):
                    pid = owner
                    source = "port-owner"

        if pid is None:
            return {"status": "skipped", "service": service_name, "reason": "no-managed-process"}

        stopped = self._terminate_pid(pid)
        if not stopped:
            # Managed PID can go stale between restarts; retry on live port owner when safe.
            owner = self._get_port_owner_pid(config.port)
            if owner and owner != pid:
                owner_meta = self._get_process_meta(owner)
                if self._belongs_to_project(config, owner_meta):
                    stopped = self._terminate_pid(owner)
                    if stopped:
                        pid = owner
                        source = "port-owner-fallback"

        if stopped:
            self.managed_pids.pop(service_name, None)
            self._persist_state()
            self._append_manager_log("info", "Service stopped", {"service": service_name, "pid": pid, "source": source})
            return {"status": "ok", "service": service_name, "pid": pid, "source": source}

        self._append_manager_log("error", "Unable to stop service process", {"service": service_name, "pid": pid})
        return {"status": "error", "service": service_name, "pid": pid}

    async def startService(self, service_name: str) -> dict[str, Any]:
        config = self.services[service_name]

        healthy = await self.checkServiceHealth(service_name)
        if healthy.get("ready") is True:
            owner = self._get_port_owner_pid(config.port)
            if owner:
                self.managed_pids[service_name] = owner
                self._persist_state()
            return {"status": "ok", "service": service_name, "reused": True, "pid": owner, "health": healthy}

        owner_pid = self._get_port_owner_pid(config.port)
        if owner_pid:
            owner_meta = self._get_process_meta(owner_pid)
            if not self._belongs_to_project(config, owner_meta):
                self._append_manager_log(
                    "warning",
                    "Port occupied by unknown process; refusing termination",
                    {"service": service_name, "port": config.port, "pid": owner_pid, "meta": owner_meta},
                )
                return {
                    "status": "blocked",
                    "service": service_name,
                    "reason": "unknown-process-owns-port",
                    "pid": owner_pid,
                    "port": config.port,
                }

            terminated = self._terminate_pid(owner_pid)
            self._append_manager_log(
                "info" if terminated else "error",
                "Terminated stale SCTD service process" if terminated else "Failed to terminate stale SCTD service process",
                {"service": service_name, "pid": owner_pid, "port": config.port},
            )
            if not terminated:
                return {"status": "error", "service": service_name, "reason": "failed-to-terminate-stale-process", "pid": owner_pid}

        config.log_file.parent.mkdir(parents=True, exist_ok=True)
        with config.log_file.open("a", encoding="utf-8") as out_handle, config.err_file.open("a", encoding="utf-8") as err_handle:
            kwargs = self._build_subprocess_kwargs(config, out_handle, err_handle)
            process = subprocess.Popen(config.command, **kwargs)

        self.managed_pids[service_name] = int(process.pid)
        self._persist_state()
        self._append_manager_log(
            "info",
            "Service process started",
            {
                "service": service_name,
                "pid": process.pid,
                "command": config.command,
                "cwd": str(config.cwd),
                "port": config.port,
            },
        )
        return {
            "status": "ok",
            "service": service_name,
            "pid": process.pid,
            "command": config.command,
            "cwd": str(config.cwd),
            "port": config.port,
            "reused": False,
        }

    async def waitUntilReady(
        self,
        service_name: str,
        timeout_sec: float = 45.0,
        max_attempts: int = 18,
        initial_delay_sec: float = 0.35,
        backoff_factor: float = 1.35,
    ) -> dict[str, Any]:
        deadline = time.monotonic() + timeout_sec
        delay = initial_delay_sec
        attempts = 0

        while attempts < max_attempts and time.monotonic() < deadline:
            attempts += 1
            health = await self.checkServiceHealth(service_name)
            if health.get("ready") is True:
                return {
                    "status": "ok",
                    "ready": True,
                    "service": service_name,
                    "attempts": attempts,
                    "health": health,
                }
            await asyncio.sleep(delay)
            delay = min(delay * backoff_factor, 4.0)

        last_health = await self.checkServiceHealth(service_name)
        return {
            "status": "error",
            "ready": False,
            "service": service_name,
            "attempts": attempts,
            "health": last_health,
            "timeoutSec": timeout_sec,
        }

    async def restartService(self, service_name: str) -> dict[str, Any]:
        await self.stopService(service_name, managed_only=False)
        started = await self.startService(service_name)
        if started.get("status") not in {"ok"}:
            return started
        awaited = await self.waitUntilReady(service_name)
        return {
            "status": "ok" if awaited.get("ready") else "error",
            "service": service_name,
            "start": started,
            "ready": awaited,
        }

    async def ensure_ready(
        self,
        service_name: str,
        max_restarts: int = 2,
    ) -> dict[str, Any]:
        health = await self.checkServiceHealth(service_name)
        if health.get("ready") is True:
            owner = self._get_port_owner_pid(self.services[service_name].port)
            if owner:
                self.managed_pids[service_name] = owner
                self._persist_state()
            return {"status": "ok", "ready": True, "service": service_name, "health": health, "restarts": 0}

        restart_count = 0
        last_result: dict[str, Any] = {"health": health}
        while restart_count < max_restarts:
            restart_count += 1
            self._append_manager_log(
                "warning",
                "Service health failed, attempting silent restart",
                {"service": service_name, "attempt": restart_count, "health": health},
            )
            started = await self.startService(service_name)
            if started.get("status") == "blocked":
                return {
                    "status": "blocked",
                    "ready": False,
                    "service": service_name,
                    "restarts": restart_count,
                    "result": started,
                }

            waited = await self.waitUntilReady(service_name)
            last_result = {"start": started, "ready": waited}
            if waited.get("ready") is True:
                return {
                    "status": "ok",
                    "ready": True,
                    "service": service_name,
                    "restarts": restart_count,
                    "result": last_result,
                }
            health = waited.get("health", health)

        return {
            "status": "error",
            "ready": False,
            "service": service_name,
            "restarts": restart_count,
            "result": last_result,
        }

    async def monitor_services(self, interval_sec: float = 60.0, service_names: list[str] | None = None) -> None:
        tracked = service_names or ["pdf"]
        while True:
            for service_name in tracked:
                result = await self.ensure_ready(service_name, max_restarts=2)
                if result.get("status") != "ok":
                    self._append_manager_log("error", "Service monitor failed to auto-repair", {"service": service_name, "result": result})
            await asyncio.sleep(interval_sec)

    async def shutdown_managed_services(self, service_names: list[str] | None = None) -> list[dict[str, Any]]:
        targets = service_names or list(self.managed_pids.keys())
        results: list[dict[str, Any]] = []
        for service_name in targets:
            results.append(await self.stopService(service_name, managed_only=True))
        return results

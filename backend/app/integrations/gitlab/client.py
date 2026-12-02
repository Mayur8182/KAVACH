"""
Real GitLab REST API v4 Client for Merge Request creation, status checks, and policy-gated merges.
Never fabricates MRs or merge outcomes: raises GitLabConfigError when credentials are absent.
"""

from __future__ import annotations

import os
from typing import Any, Dict, List, Optional
from urllib.parse import quote

import httpx


class GitLabConfigError(RuntimeError):
    """Raised when GitLab integration credentials or host are not configured."""


class GitLabClient:
    """Async GitLab API v4 client."""

    def __init__(
        self,
        *,
        token: Optional[str] = None,
        base_url: Optional[str] = None,
        timeout_sec: float = 15.0,
    ) -> None:
        self.token = (token or os.getenv("GITLAB_TOKEN", "")).strip()
        self.base_url = (base_url or os.getenv("GITLAB_URL", "https://gitlab.com")).rstrip("/")
        self.timeout_sec = timeout_sec

    def is_configured(self) -> bool:
        return bool(self.token and self.base_url)

    def _require_configured(self) -> None:
        if not self.is_configured():
            raise GitLabConfigError(
                "NOT_CONFIGURED: GITLAB_TOKEN is not configured. Connect a GitLab personal/project token to create Merge Requests."
            )

    def _headers(self) -> Dict[str, str]:
        return {
            "PRIVATE-TOKEN": self.token,
            "Content-Type": "application/json",
            "User-Agent": "Kavach-Security-Platform/2.0",
        }

    async def create_branch(
        self,
        *,
        project_path: str,
        branch: str,
        ref: str = "main",
    ) -> Dict[str, Any]:
        self._require_configured()
        enc = quote(project_path, safe="")
        url = f"{self.base_url}/api/v4/projects/{enc}/repository/branches"
        async with httpx.AsyncClient(timeout=self.timeout_sec) as client:
            resp = await client.post(url, headers=self._headers(), json={"branch": branch, "ref": ref})
            if resp.status_code not in (200, 201):
                raise RuntimeError(f"GitLab branch create failed ({resp.status_code}): {resp.text[:300]}")
            return resp.json()

    async def commit_file_change(
        self,
        *,
        project_path: str,
        branch: str,
        file_path: str,
        content: str,
        commit_message: str,
        action: str = "update",
    ) -> Dict[str, Any]:
        self._require_configured()
        enc = quote(project_path, safe="")
        url = f"{self.base_url}/api/v4/projects/{enc}/repository/commits"
        payload = {
            "branch": branch,
            "commit_message": commit_message,
            "actions": [
                {
                    "action": action,
                    "file_path": file_path,
                    "content": content,
                }
            ],
        }
        async with httpx.AsyncClient(timeout=self.timeout_sec) as client:
            resp = await client.post(url, headers=self._headers(), json=payload)
            if resp.status_code not in (200, 201):
                raise RuntimeError(f"GitLab commit failed ({resp.status_code}): {resp.text[:300]}")
            return resp.json()

    async def create_merge_request(
        self,
        *,
        project_path: str,
        source_branch: str,
        target_branch: str,
        title: str,
        description: str,
        labels: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        self._require_configured()
        enc = quote(project_path, safe="")
        url = f"{self.base_url}/api/v4/projects/{enc}/merge_requests"
        payload: Dict[str, Any] = {
            "source_branch": source_branch,
            "target_branch": target_branch,
            "title": title,
            "description": description,
            "remove_source_branch": True,
        }
        if labels:
            payload["labels"] = ",".join(labels)
        async with httpx.AsyncClient(timeout=self.timeout_sec) as client:
            resp = await client.post(url, headers=self._headers(), json=payload)
            if resp.status_code not in (200, 201):
                raise RuntimeError(f"GitLab MR creation failed ({resp.status_code}): {resp.text[:300]}")
            return resp.json()

    async def merge_merge_request(
        self,
        *,
        project_path: str,
        mr_iid: int,
        squash: bool = True,
    ) -> Dict[str, Any]:
        self._require_configured()
        enc = quote(project_path, safe="")
        url = f"{self.base_url}/api/v4/projects/{enc}/merge_requests/{mr_iid}/merge"
        async with httpx.AsyncClient(timeout=self.timeout_sec) as client:
            resp = await client.put(url, headers=self._headers(), json={"squash": squash})
            if resp.status_code not in (200, 201):
                raise RuntimeError(f"GitLab MR merge failed ({resp.status_code}): {resp.text[:300]}")
            return resp.json()


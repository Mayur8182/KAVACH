"""GitLab Merge Request integration package."""

from app.integrations.gitlab.client import GitLabClient, GitLabConfigError

__all__ = ["GitLabClient", "GitLabConfigError"]


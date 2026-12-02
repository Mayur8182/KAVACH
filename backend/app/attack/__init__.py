"""
app.attack — lazy-import package init.
All heavy imports are deferred to avoid circular dependency between
app.attack.models → app.models.base → app.models.__init__ → app.attack.models.
"""

_MODEL_NAMES = {
    "AttackSurfaceAsset",
    "AttackApiEndpoint",
    "AttackDiscoveryRun",
    "AttackDastRun",
    "AttackPentest",
    "AttackFindingRecord",
    "AttackEvidenceItem",
    "AttackPathGraphRecord",
    "AttackSchedule",
    "AttackReport",
    "AttackPolicy",
}


def __getattr__(name: str):
    if name in _MODEL_NAMES:
        import importlib
        mod = importlib.import_module("app.attack.models")
        return getattr(mod, name)
    if name == "router":
        from app.attack.router import router  # noqa: PLC0415
        return router
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")


__all__ = ["router", *_MODEL_NAMES]

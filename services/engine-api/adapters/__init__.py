"""Adapter registry: EngineBackendId -> adapter instance."""
from .cloud_adapters import (BaseEngineAdapter, CustomEndpointAdapter, Hunyuan3DAdapter,
                             Trellis2Adapter, TripoApiAdapter, TripoSgWorkerAdapter)
from .local_blender_adapter import LocalBlenderCvAdapter, PipelineError

ADAPTERS = {
    "local-blender-cv": LocalBlenderCvAdapter(),
    "hunyuan3d-2.1": Hunyuan3DAdapter(),
    "trellis-2": Trellis2Adapter(),
    "tripo-v3-api": TripoApiAdapter(),
    "custom-endpoint": CustomEndpointAdapter(),
    "triposg-worker": TripoSgWorkerAdapter(),
}

BACKEND_IDS = list(ADAPTERS.keys())


def get_adapter(backend_id: str):
    try:
        return ADAPTERS[backend_id]
    except KeyError:
        raise PipelineError(f"Unknown backend '{backend_id}'. Valid: {', '.join(BACKEND_IDS)}") from None


__all__ = ["ADAPTERS", "BACKEND_IDS", "BaseEngineAdapter", "LocalBlenderCvAdapter", "PipelineError", "get_adapter"]

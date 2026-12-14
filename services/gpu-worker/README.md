# Vigil GPU Worker (Open-Source Tripo Stack)

Self-hosted NVIDIA GPU inference server (`16–24 GB VRAM` recommended — RTX 3090 / 4090 / L4 / A100 on RunPod, Vast.ai, or Linux workstation) running the open-source VAST AI Research stack:

1. **TripoSG** (`VAST-AI-Research/TripoSG`): Rectified-Flow Single-Image-to-3D geometry reconstruction.
2. **MV-Adapter** (`huanngzh/MV-Adapter`): Consistent multi-view PBR texture synthesis.
3. **UniRig** (`VAST-AI-Research/UniRig`): Autoregressive skeleton tree tokenization & skinning weight prediction.

## Quick Run (Docker + NVIDIA Container Toolkit)

```bash
docker build -t vigil-gpu-worker .
docker run --gpus all -p 8790:8790 vigil-gpu-worker
```

Then in **Vigil Model Engine Web Studio** (`Engine Settings`), point **`Vigil TripoSG + UniRig Worker URL`** to `http://<your-gpu-host>:8790` (or `http://127.0.0.1:8790` over SSH tunnel) and select **`Vigil Open-Source Tripo Stack`** on the **Generate** tab.

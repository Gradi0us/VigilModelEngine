FROM nvidia/cuda:12.4.1-cudnn-devel-ubuntu22.04

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    HF_HUB_ENABLE_HF_TRANSFER=1 \
    VIGIL_GPU_WORKER_PORT=8790 \
    TRIPOSG_DIR=/opt/models/TripoSG \
    MVADAPTER_DIR=/opt/models/MV-Adapter \
    UNIRIG_DIR=/opt/models/UniRig

RUN apt-get update && apt-get install -y --no-install-recommends \
    git git-lfs python3.11 python3.11-venv python3-pip \
    libgl1-mesa-glx libglib2.0-0 build-essential ninja-build \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip3 install --no-cache-dir -r requirements.txt

# Clone VAST AI Research open-source Tripo stack
RUN mkdir -p /opt/models && \
    git clone --depth 1 https://github.com/VAST-AI-Research/TripoSG.git /opt/models/TripoSG && \
    git clone --depth 1 https://github.com/huanngzh/MV-Adapter.git /opt/models/MV-Adapter && \
    git clone --depth 1 https://github.com/VAST-AI-Research/UniRig.git /opt/models/UniRig

COPY worker_server.py .
EXPOSE 8790
CMD ["python3", "worker_server.py"]

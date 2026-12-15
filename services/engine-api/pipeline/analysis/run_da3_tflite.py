"""Run Depth Anything V3 Small FP32 TFLite on pre-letterboxed float32 inputs (needs only numpy + tensorflow)."""
import os
import sys
from pathlib import Path

import numpy as np
import tensorflow as tf

DA3_TFLITE = Path(os.getenv("VIGIL_DA3_MODEL", r"D:\Vivo\NotiGuard\app\src\main\assets\npu-sr\depth_anything_v3_small_392x224_fp32.tflite"))


def main():
    analysis_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent
    inputs = np.load(str(analysis_dir / "da3_inputs.npy")).astype(np.float32)

    itp = tf.lite.Interpreter(model_path=str(DA3_TFLITE))
    itp.allocate_tensors()
    in_idx = itp.get_input_details()[0]["index"]
    out_idx = itp.get_output_details()[0]["index"]

    preds = []
    for i in range(inputs.shape[0]):
        itp.set_tensor(in_idx, inputs[i : i + 1])
        itp.invoke()
        preds.append(itp.get_tensor(out_idx)[0, :, :, 0].copy())

    out_arr = np.stack(preds, axis=0).astype(np.float32)
    np.save(str(analysis_dir / "da3_outputs.npy"), out_arr)
    print(f"DA3_TFLITE_OK: shape={out_arr.shape}, min={out_arr.min():.4f}, max={out_arr.max():.4f}, std={out_arr.std():.4f}")


if __name__ == "__main__":
    main()

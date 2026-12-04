"""Seed-VC v2 modellerini indirir ve bir kez yukler (Tufanbeyli Video Studyosu kurulumu)."""
import os
import sys

os.chdir(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.getcwd())

import torch  # noqa: E402
import yaml  # noqa: E402
from hydra.utils import instantiate  # noqa: E402
from omegaconf import DictConfig  # noqa: E402

cfg = DictConfig(yaml.safe_load(open("configs/v2/vc_wrapper.yaml", "r")))
wrapper = instantiate(cfg)
wrapper.load_checkpoints()
print("Seed-VC v2 modelleri hazir. CUDA:", torch.cuda.is_available(), flush=True)

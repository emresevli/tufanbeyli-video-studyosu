"""
Tufanbeyli Video Stüdyosu için Seed-VC v2 ses dönüştürme sunucusu (yalnız bu bilgisayar: 127.0.0.1:3902).

Panel her cümleyi önce Chatterbox'ın kendi (anadili İngilizce) sesiyle okutur, sonra buraya gönderir;
Seed-VC sesin rengini referans sese çevirir. Böylece ses referanstaki kişinin sesi olur, aksan doğal kalır.

  GET  /health                  -> {"ok": true, "device": "cuda"}
  GET  /profiles                -> referans sesler (Chatterbox'ın sesler/ klasörü; id = dosya adı, uzantısız)
  POST /v1/convert?target=emre&diffusion_steps=30&length_adjust=1.0&intelligibility_cfg=0.7
                   &similarity_cfg=0.7&top_p=0.9&temperature=1.0&repetition_penalty=1.0&convert_style=0
       gövde: kaynak ses (wav, en fazla 30 MB) -> yanıt: audio/wav (22.05 kHz, mono, 16 bit)

convert_style=1: aksanı ve tonlamayı da referanstan alır (referans aksanlıysa aksanı geri getirir; genelde kapalı).
Başlatma: seedvc-sunucu.bat. Referans klasörü TUFANBEYLI_VOICES ile değiştirilebilir.
"""

import io
import json
import os
import sys
import tempfile
import threading
import time
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

HOST = "127.0.0.1"
PORT = int(os.environ.get("TUFANBEYLI_SEEDVC_PORT", "3902"))
ROOT = Path(__file__).resolve().parent
os.chdir(ROOT)
sys.path.insert(0, str(ROOT))


def find_voices_dir():
    env = os.environ.get("TUFANBEYLI_VOICES")
    if env:
        return Path(env)
    for cand in (ROOT.parent / "chatterbox-tts-ui" / "sesler", Path.home() / "chatterbox-tts-ui" / "sesler"):
        if cand.is_dir():
            return cand
    fallback = ROOT / "sesler"
    fallback.mkdir(exist_ok=True)
    return fallback


VOICES = find_voices_dir()

print("Seed-VC v2 modeli yukleniyor (ilk acilista birkac dakika surebilir)...", flush=True)
import numpy as np  # noqa: E402
import torch  # noqa: E402
import yaml  # noqa: E402
from hydra.utils import instantiate  # noqa: E402
from omegaconf import DictConfig  # noqa: E402

DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")
DTYPE = torch.float16 if DEVICE.type == "cuda" else torch.float32
if DEVICE.type != "cuda":
    print("UYARI: ekran karti kullanilamiyor; CPU ile cok yavas olur.", flush=True)

# Seed-VC (hf_utils.py) modelleri göreli "./checkpoints" ile arar. Windows bunu çalışma klasörüyle birleştirip
# 260 karakter sınırını aşınca (uzun kullanıcı adı) en uzun model yolu bulunamıyor, sunucu açılmıyordu.
# Seed-VC'nin dosyasına dokunmadan aynı işi kısa, mutlak yolla yapan sürüm konur (vc_wrapper bunu çağırır).
import hf_utils  # noqa: E402
from huggingface_hub import hf_hub_download  # noqa: E402

CHECKPOINTS = os.path.realpath(str(ROOT / "checkpoints"))


def _load_custom_model_from_hf(repo_id, model_filename="pytorch_model.bin", config_filename=None):
    os.makedirs(CHECKPOINTS, exist_ok=True)
    model_path = hf_hub_download(repo_id=repo_id, filename=model_filename, cache_dir=CHECKPOINTS)
    if config_filename is None:
        return model_path
    return model_path, hf_hub_download(repo_id=repo_id, filename=config_filename, cache_dir=CHECKPOINTS)


hf_utils.load_custom_model_from_hf = _load_custom_model_from_hf

cfg = DictConfig(yaml.safe_load(open("configs/v2/vc_wrapper.yaml", "r")))
WRAPPER = instantiate(cfg)
WRAPPER.load_checkpoints()
WRAPPER.to(DEVICE)
WRAPPER.eval()
WRAPPER.setup_ar_caches(max_batch_size=1, max_seq_len=4096, dtype=DTYPE, device=DEVICE)
LOCK = threading.Lock()
# Bekci: bir donusum normal suresinin cok ustune cikarsa (GPU takilmasi) sunucu kendini kapatir;
# seedvc-sunucu.bat onu birkac saniyede yeniden acar. Normalde 30 sn kaynak ~20-30 sn surer.
STATE = {"busy_since": None, "busy_limit": None, "done": 0, "last_seconds": None, "last_error": None}


def watchdog():
    while True:
        time.sleep(5)
        since, limit = STATE["busy_since"], STATE["busy_limit"]
        if since is not None and limit is not None and time.time() - since > limit:
            log(f"BEKCI: donusum {time.time() - since:.0f} sn surdu (sinir {limit:.0f} sn); sunucu yeniden baslatiliyor | {vram()}")
            os._exit(3)


threading.Thread(target=watchdog, daemon=True).start()
print(f"Hazir: http://{HOST}:{PORT}  (cihaz: {DEVICE.type}, referanslar: {VOICES})", flush=True)


LOG_FILE = ROOT / "sunucu.log"


def log(msg):
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {msg}"
    print(line, flush=True)
    try:
        with open(LOG_FILE, "a", encoding="utf-8") as fh:
            fh.write(line + "\n")
    except OSError:
        pass


def vram():
    """Ekran karti bellegi: bos/toplam (tum surecler) ve bu surecin ayirdigi; tasma (paylasimli bellege dusme) yavasligi gosterir."""
    if DEVICE.type != "cuda":
        return ""
    try:
        free, total = torch.cuda.mem_get_info()
        return f"VRAM bos {free / 2**30:.1f}/{total / 2**30:.1f} GB, seedvc {torch.cuda.memory_reserved() / 2**30:.1f} GB"
    except Exception:  # noqa: BLE001
        return ""


# Referansin yalniz ilk REF_MAX_SEC saniyesi kullanilir. Seed-VC her parcada en fazla 30 sn islenir ve referans
# (en fazla 25 sn) her parcaya eklenir: 41 sn'lik referansla parca basina 5 sn yeni ses kalir, is ~6 kat uzar.
REF_MAX_SEC = float(os.environ.get("TUFANBEYLI_SEEDVC_REF_SEC", "15"))
_REF_CACHE = {}


def trimmed_reference(path):
    """Uzun referansin ilk REF_MAX_SEC saniyesini (dosya degisene kadar onbellekte) wav olarak dondurur."""
    st = path.stat()
    key = (str(path), st.st_mtime, st.st_size, REF_MAX_SEC)
    cached = _REF_CACHE.get(key)
    if cached and os.path.exists(cached):
        return cached
    import librosa  # noqa: E402

    audio, sr = librosa.load(str(path), sr=None, mono=True)
    if len(audio) <= sr * REF_MAX_SEC:
        return str(path)
    out = os.path.join(tempfile.gettempdir(), f"seedvc-ref-{path.stem}-{int(REF_MAX_SEC)}s.wav")
    with open(out, "wb") as fh:
        fh.write(to_wav_bytes(audio[: int(sr * REF_MAX_SEC)], sr))
    _REF_CACHE[key] = out
    return out


def list_voices():
    return sorted(p for p in VOICES.iterdir() if p.suffix.lower() in (".wav", ".mp3", ".flac") and p.is_file())


def voice_path(voice_id):
    for p in list_voices():
        if p.stem == voice_id or p.name == voice_id:
            return p
    return None


def to_wav_bytes(audio, sr):
    arr = np.asarray(audio, dtype=np.float32).squeeze()
    arr = np.clip(arr, -1.0, 1.0)
    pcm = (arr * 32767.0).astype(np.int16).tobytes()
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(int(sr))
        w.writeframes(pcm)
    return buf.getvalue()


def clamp(q, key, default, lo, hi, cast=float):
    try:
        v = cast((q.get(key) or [default])[0])
    except (TypeError, ValueError):
        v = default
    return max(lo, min(hi, v))


class Handler(BaseHTTPRequestHandler):
    server_version = "TufanbeyliSeedVC/1.0"

    def _json(self, status, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _host_ok(self):
        host = (self.headers.get("Host") or "").split(":")[0].strip("[]").lower()
        return host in ("127.0.0.1", "localhost", "::1")

    def log_message(self, fmt, *args):
        sys.stdout.write("[seedvc] " + (fmt % args) + "\n")

    def do_GET(self):
        if not self._host_ok():
            return self._json(403, {"error": "yalniz bu bilgisayar"})
        if self.path.startswith("/health"):
            since = STATE["busy_since"]
            return self._json(200, {
                "ok": True, "device": DEVICE.type, "voices": str(VOICES),
                "busy_seconds": round(time.time() - since, 1) if since else None,
                "done": STATE["done"], "vram": vram(), "last_seconds": STATE["last_seconds"], "last_error": STATE["last_error"],
            })
        if self.path.startswith("/profiles"):
            return self._json(200, [{"id": p.stem, "name": p.stem, "language": ""} for p in list_voices()])
        return self._json(404, {"error": "yok"})

    def do_POST(self):
        if not self._host_ok():
            return self._json(403, {"error": "yalniz bu bilgisayar"})
        url = urlparse(self.path)
        if url.path != "/v1/convert":
            return self._json(404, {"error": "yok"})
        q = parse_qs(url.query)
        target = voice_path((q.get("target") or [""])[0])
        if target is None:
            return self._json(400, {"error": f"referans ses yok: {(q.get('target') or [''])[0]}"})
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 1000 or length > 30 * 1024 * 1024:
            return self._json(400, {"error": "kaynak ses bos ya da 30 MB'tan buyuk"})
        data = self.rfile.read(length)
        if data[:4] != b"RIFF" or data[8:12] != b"WAVE":
            return self._json(400, {"error": "kaynak wav olmali"})

        opts = dict(
            diffusion_steps=clamp(q, "diffusion_steps", 30, 1, 500, int),
            length_adjust=clamp(q, "length_adjust", 1.0, 0.5, 2.0),
            intelligebility_cfg_rate=clamp(q, "intelligibility_cfg", 0.7, 0.0, 1.0),
            similarity_cfg_rate=clamp(q, "similarity_cfg", 0.7, 0.0, 1.0),
            top_p=clamp(q, "top_p", 0.9, 0.1, 1.0),
            temperature=clamp(q, "temperature", 1.0, 0.1, 2.0),
            repetition_penalty=clamp(q, "repetition_penalty", 1.0, 1.0, 3.0),
            convert_style=(q.get("convert_style") or ["0"])[0] in ("1", "true"),
        )
        src_sec = max(0, length - 44) / 2 / 22050
        t_wait = time.time()
        with LOCK:
            t0 = time.time()
            STATE["busy_since"] = t0
            STATE["busy_limit"] = 180 + 10 * src_sec * max(1.0, opts["diffusion_steps"] / 30)
            log(f"basladi: hedef={target.stem} ~{src_sec:.1f} sn kaynak, adim={opts['diffusion_steps']}, stil={opts['convert_style']}, sirada bekledi {t0 - t_wait:.1f} sn | {vram()}")
            src = tempfile.NamedTemporaryFile(suffix=".wav", delete=False)
            try:
                src.write(data)
                src.close()
                full = None
                for _, full in WRAPPER.convert_voice_with_streaming(
                    source_audio_path=src.name,
                    target_audio_path=trimmed_reference(target),
                    anonymization_only=(q.get("anonymization_only") or ["0"])[0] in ("1", "true"),
                    device=DEVICE,
                    dtype=DTYPE,
                    stream_output=True,
                    **opts,
                ):
                    pass
                if full is None:
                    return self._json(500, {"error": "donusturulemedi"})
                sr, audio = full
                body = to_wav_bytes(audio, sr)
                STATE["done"] += 1
                STATE["last_seconds"] = round(time.time() - t0, 1)
                STATE["last_error"] = None
                log(f"bitti: {time.time() - t0:.1f} sn | {vram()}")
            except Exception as exc:  # model hatasi
                log(f"HATA ({time.time() - t0:.1f} sn): {exc!r}")
                STATE["last_error"] = str(exc)[:300]
                return self._json(500, {"error": f"donusturulemedi: {exc}"})
            finally:
                STATE["busy_since"] = None
                STATE["busy_limit"] = None
                if DEVICE.type == "cuda":
                    torch.cuda.empty_cache()
                try:
                    os.unlink(src.name)
                except OSError:
                    pass
        self.send_response(200)
        self.send_header("Content-Type", "audio/wav")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()

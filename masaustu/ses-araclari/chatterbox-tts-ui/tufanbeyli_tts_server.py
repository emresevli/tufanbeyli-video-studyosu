"""
Tufanbeyli Video Stüdyosu için Chatterbox ses sunucusu (yalnız bu bilgisayar: 127.0.0.1:3901).

VoiceStudio ile aynı uç noktaları sunar, panel onu "VoiceStudio" gibi kullanır:
  GET  /profiles             -> sesler/ klasöründeki referans sesler (id = dosya adı, uzantısız)
  GET  /engines/tts          -> {"active": "chatterbox", ...}
  GET  /health
  POST /v1/audio/speech      -> {"input": "...", "voice": "emre", "language": "en",
                                 "exaggeration": 0.5, "cfg_weight": 0.5, "temperature": 0.7, "seed": 0}
                                 yanıt: audio/wav (24 kHz, mono, 16 bit)

Başlatma: chatterbox-sunucu.bat (bu klasörde). Referans sesleri "sesler" klasörüne .wav olarak koyun.
"""

import io
import json
import os
import sys
import threading
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HOST = "127.0.0.1"
PORT = int(os.environ.get("TUFANBEYLI_TTS_PORT", "3901"))
ROOT = Path(__file__).resolve().parent
VOICES = ROOT / "sesler"
VOICES.mkdir(exist_ok=True)

DEFAULTS = {
    "exaggeration": float(os.environ.get("TTS_EXAGGERATION", "0.5")),
    "cfg_weight": float(os.environ.get("TTS_CFG", "0.5")),
    "temperature": float(os.environ.get("TTS_TEMPERATURE", "0.7")),
    "repetition_penalty": 1.2,
    "min_p": 0.05,
    "top_p": 1.0,
}

print("Chatterbox modeli yukleniyor (ilk acilista birkac dakika surebilir)...", flush=True)
import torch  # noqa: E402
from model_backends import BACKEND_MULTILINGUAL, DEFAULT_MODEL_REPO, load_chatterbox_model, probe_usable_torch_cuda  # noqa: E402

cuda_ok, cuda_err = probe_usable_torch_cuda()
DEVICE = "cuda" if cuda_ok else "cpu"
if not cuda_ok:
    print(f"UYARI: ekran karti kullanilamiyor ({cuda_err}); CPU ile cok yavas olur.", flush=True)
MODEL = load_chatterbox_model(DEFAULT_MODEL_REPO, BACKEND_MULTILINGUAL, DEVICE, "v3")
LANGS = set(MODEL.supported_languages.keys())
# Yerlesik ses (conds.pt): referansli uretim MODEL.conds'u degistirdigi icin her "__native__" isteginde dosyadan yeniden yuklenir
# (tensörler deepcopy ile kopyalanamiyor).
NATIVE_CONDS_PATH = None
try:
    from huggingface_hub import hf_hub_download
    from chatterbox.mtl_tts import Conditionals

    NATIVE_CONDS_PATH = hf_hub_download(DEFAULT_MODEL_REPO, "conds.pt")
except Exception as exc:  # yerlesik ses yoksa aksan duzeltme calismaz, klonlama calisir
    print(f"UYARI: yerlesik ses bulunamadi: {exc}", flush=True)
print("Yerlesik ses:", "hazir" if NATIVE_CONDS_PATH else "yok", flush=True)
LOCK = threading.Lock()
print(f"Hazir: http://{HOST}:{PORT}  (cihaz: {DEVICE}, sesler: {VOICES})", flush=True)


def list_voices():
    return sorted(p for p in VOICES.iterdir() if p.suffix.lower() in (".wav", ".mp3", ".flac") and p.is_file())


def voice_path(voice_id):
    # Yalnız sesler/ klasöründeki dosyalar (klasör dışına çıkma engeli)
    for p in list_voices():
        if p.stem == voice_id or p.name == voice_id:
            return p
    return None


def to_wav_bytes(tensor, sr):
    audio = tensor.detach().float().cpu().squeeze()
    audio = torch.clamp(audio, -1.0, 1.0)
    pcm = (audio * 32767.0).to(torch.int16).numpy().tobytes()
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(int(sr))
        w.writeframes(pcm)
    return buf.getvalue()


class Handler(BaseHTTPRequestHandler):
    server_version = "TufanbeyliTTS/1.0"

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
        sys.stdout.write("[tts] " + (fmt % args) + "\n")

    def do_GET(self):
        if not self._host_ok():
            return self._json(403, {"error": "yalniz bu bilgisayar"})
        if self.path.startswith("/health"):
            return self._json(200, {"ok": True, "device": DEVICE})
        if self.path.startswith("/profiles"):
            return self._json(200, [{"id": p.stem, "name": p.stem, "language": ""} for p in list_voices()])
        if self.path.startswith("/engines/tts"):
            return self._json(200, {"active": "chatterbox", "backends": [{"id": "chatterbox", "available": True}]})
        if self.path.startswith("/v1/models"):
            return self._json(200, {"data": [{"id": "chatterbox"}]})
        return self._json(404, {"error": "yok"})

    def _upload_voice(self):
        # POST /profiles/upload?name=emre-anlatim  (govde: ham ses dosyasi, en fazla 60 MB)
        from urllib.parse import parse_qs, urlparse
        import re

        name = (parse_qs(urlparse(self.path).query).get("name") or [""])[0]
        name = re.sub(r"[^A-Za-z0-9_-]+", "-", name).strip("-")[:40]
        if not name:
            return self._json(400, {"error": "ad gerekli (harf, rakam, tire)"})
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 1000 or length > 60 * 1024 * 1024:
            return self._json(400, {"error": "dosya bos ya da 60 MB'tan buyuk"})
        data = self.rfile.read(length)
        head = data[:12]
        if head[:4] == b"RIFF" and head[8:12] == b"WAVE":
            ext = ".wav"
        elif head[:3] == b"ID3" or (head[0] == 0xFF and (head[1] & 0xE0) == 0xE0):
            ext = ".mp3"
        elif head[:4] == b"fLaC":
            ext = ".flac"
        else:
            return self._json(400, {"error": "wav, mp3 ya da flac olmali"})
        for old in VOICES.glob(name + ".*"):
            old.unlink()
        (VOICES / (name + ext)).write_bytes(data)
        return self._json(200, [{"id": p.stem, "name": p.stem, "language": ""} for p in list_voices()])

    def do_POST(self):
        if not self._host_ok():
            return self._json(403, {"error": "yalniz bu bilgisayar"})
        if self.path.startswith("/profiles/upload"):
            return self._upload_voice()
        if not self.path.startswith("/v1/audio/speech"):
            return self._json(404, {"error": "yok"})
        try:
            length = int(self.headers.get("Content-Length") or 0)
            if length <= 0 or length > 200_000:
                return self._json(400, {"error": "gecersiz istek boyutu"})
            req = json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception:
            return self._json(400, {"error": "JSON okunamadi"})

        text = str(req.get("input") or "").strip()
        if not text:
            return self._json(400, {"error": "input bos"})
        if len(text) > 1500:
            return self._json(400, {"error": "metin cok uzun (cumle cumle gonderin)"})
        # "__native__": Chatterbox'in kendi (anadili Ingilizce) sesi; aksan duzeltmede Seed-VC sonra rengi referansa cevirir.
        native = str(req.get("voice") or "") == "__native__"
        voice = None if native else voice_path(str(req.get("voice") or ""))
        if voice is None and not native:
            return self._json(400, {"error": f"ses profili yok: {req.get('voice')} (sesler/ klasorune .wav koyun)"})
        lang = str(req.get("language") or "en").lower()[:5]
        if lang not in LANGS:
            lang = "en"

        def num(key):
            try:
                return float(req.get(key, DEFAULTS[key]))
            except (TypeError, ValueError):
                return DEFAULTS[key]

        seed = int(req.get("seed") or 0)
        with LOCK:
            try:
                if native:
                    if not NATIVE_CONDS_PATH:
                        return self._json(500, {"error": "Chatterbox yerlesik sesi bulunamadi"})
                    MODEL.conds = Conditionals.load(NATIVE_CONDS_PATH, map_location="cpu").to(DEVICE)
                if seed:
                    torch.manual_seed(seed)
                    if DEVICE == "cuda":
                        torch.cuda.manual_seed_all(seed)
                wav = MODEL.generate(
                    text,
                    audio_prompt_path=None if native else str(voice),
                    exaggeration=num("exaggeration"),
                    temperature=num("temperature"),
                    cfg_weight=num("cfg_weight"),
                    language_id=lang,
                    # Programdaki "Advanced Sampling" ayarlari
                    repetition_penalty=num("repetition_penalty"),
                    min_p=num("min_p"),
                    top_p=num("top_p"),
                )
                data = to_wav_bytes(wav, MODEL.sr)
            except Exception as exc:  # model hatasi
                return self._json(500, {"error": f"uretilemedi: {exc}"})
        self.send_response(200)
        self.send_header("Content-Type", "audio/wav")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()

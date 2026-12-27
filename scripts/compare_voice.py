"""Score processed narration against the original, sentence by sentence (DNSMOS).

Needs: pip install speechmos onnxruntime librosa soundfile numpy ; ffmpeg on PATH.
Scores are a screening aid, not a substitute for listening.
"""
import argparse
import json
import os
from multiprocessing import Pool
import subprocess
import sys

for name in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS"):
    os.environ.setdefault(name, "1")
import numpy as np

RATE = 16000
KEYS = ("sig_mos", "bak_mos", "ovrl_mos")
AUDIO = []


def decode(path):
    raw = subprocess.check_output([os.environ.get("FFMPEG", "ffmpeg"), "-v", "error", "-i", path, "-map", "0:a:0",
                                   "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-"])
    return np.frombuffer(raw, np.float32)


def limit_threads():
    import onnxruntime as ort
    make = ort.InferenceSession

    def session(*args, **kwargs):
        options = ort.SessionOptions()
        options.intra_op_num_threads = 1
        kwargs["sess_options"] = options
        return make(*args, **kwargs)
    ort.InferenceSession = session


def score(job):
    from speechmos import dnsmos
    which, start, end = job
    x = AUDIO[which][round(start*RATE):round(min(end, start+11)*RATE)]
    peak = float(np.abs(x).max()) if len(x) else 0
    if peak < 1e-4:
        return [float("nan")]*3
    result = dnsmos.run(x/peak*.7, RATE)  # equal peaks, so loudness alone does not win
    return [float(result[k]) for k in KEYS]


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("original")
    p.add_argument("processed", help="Processed voice without music")
    p.add_argument("--cuts", help='JSON list of {"source_in","source_out","film_in","film_out"} in seconds; '
                                  "omit when both files share one timeline")
    p.add_argument("--max-drop", type=float, default=.3, help="Allowed overall drop per sentence")
    p.add_argument("--jobs", type=int, default=min(4, os.cpu_count() or 1))
    a = p.parse_args()
    AUDIO.extend([decode(a.original), decode(a.processed)])
    if a.cuts:
        with open(a.cuts, encoding="utf-8") as f:
            spans = [((c["source_in"], c["source_out"]), (c["film_in"], c["film_out"])) for c in json.load(f)]
    else:
        n = min(map(len, AUDIO))/RATE
        spans = [((t, min(t+10, n)),)*2 for t in np.arange(0, n, 10)]
    spans = [s for s in spans if min(s[0][1]-s[0][0], s[1][1]-s[1][0]) >= 1.5]
    if not spans:
        p.error("No span of 1.5 s or longer to compare")
    limit_threads()
    with Pool(a.jobs) as pool:  # fork shares the decoded audio
        r = np.array(pool.map(score, [(k, *s[k]) for s in spans for k in (0, 1)])).reshape(len(spans), 2, 3)
    ok = np.isfinite(r).all(axis=(1, 2))
    if not ok.any():
        p.error("Every span is silent in one of the files")
    for k, label in enumerate(("original ", "processed")):
        print(label, "signal %.2f  background %.2f  overall %.2f" % tuple(r[ok, k].mean(0)))
    drop = r[:, 0, 2]-r[:, 1, 2]
    bad = [i for i in np.argsort(-np.nan_to_num(drop)) if drop[i] > a.max_drop]
    for i in bad:
        print("LISTEN  %.1f-%.1f s  overall %.2f -> %.2f" % (*spans[i][1], r[i, 0, 2], r[i, 1, 2]))
    for i in np.flatnonzero(~ok):
        print("SILENT  %.1f-%.1f s" % spans[i][1])
    print(f"{len(spans)} spans, {len(bad)} dropped more than {a.max_drop}")
    return 1 if bad or not ok.all() or r[ok, 1, 2].mean() < r[ok, 0, 2].mean()-.1 else 0


if __name__ == "__main__":
    if sys.platform == "win32":
        sys.exit("Run under Linux, macOS or WSL: decoded audio is shared by fork")
    import multiprocessing
    multiprocessing.set_start_method("fork")
    sys.exit(main())

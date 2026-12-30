"""Original music and sound effects for a Short, made from scratch with numpy (no samples, so no rights to clear).
usage: python synth.py <cues.json> <voice.wav> <out folder> <seconds>
cues.json: [["whoosh", 6.4, 0.8], ...] = sound, time in seconds, level. Three cues steer the music:
["hush", 17, 0.4] = it steps back for 0.4 s, ["music", 0, 0.7] = its level in this film, ["wrap", 0, 1] = its echo runs on over the loop point. Writes music.wav (ducked under the voice) and sfx.wav."""
import json
import sys

import numpy as np
import soundfile as sf

SR = 48000
rng = np.random.default_rng(7)


def t_(d):
    return np.arange(int(d * SR)) / SR


def noise(d):
    return rng.standard_normal(int(d * SR))


def band(x, lo, hi):
    n = len(x)
    f = np.fft.rfftfreq(n, 1 / SR)
    w = 1 / (1 + (lo / np.maximum(f, 1)) ** 6) / (1 + (f / hi) ** 6)
    return np.fft.irfft(np.fft.rfft(x) * w, n)


def sweep(x, f0, f1, q=1.4):
    """band-pass moving from f0 to f1: a state-variable filter, sample by sample"""
    n = len(x)
    f = f0 * (f1 / f0) ** (np.arange(n) / n)
    g = 2 * np.sin(np.pi * np.minimum(f, SR / 6.5) / SR)
    low = bandv = 0.0
    out = np.empty(n)
    for i in range(n):
        low += g[i] * bandv
        high = x[i] - low - bandv / q
        bandv += g[i] * high
        out[i] = bandv
    return out


def smooth(x, w):
    """np.convolve(x, w, "same") by FFT: seconds instead of minutes for a whole film"""
    n = len(x) + len(w) - 1
    i = (len(w) - 1) // 2
    return np.fft.irfft(np.fft.rfft(x, n) * np.fft.rfft(w, n), n)[i : i + len(x)]


def env(n, a, d):
    t = np.arange(n) / SR
    return np.minimum(1, t / a) * np.exp(-np.maximum(0, t - a) / d)


def whoosh(d=0.5, up=True):
    n = int(d * SR)
    x = sweep(noise(d), *((300, 2600) if up else (2600, 260)))
    return x * np.sin(np.pi * np.linspace(0, 1, n) ** 0.8) ** 2 * 0.5


def thunk(f=92, d=0.32):
    t = t_(d)
    body = np.sin(2 * np.pi * (f * t + 26 * (1 - np.exp(-t * 42)) / 42 * 2.4)) * np.exp(-t / 0.075)
    return body * 0.9 + band(noise(d), 500, 3200) * np.exp(-t / 0.010) * 0.3


def pop(f=520, d=0.13):
    t = t_(d)
    return np.sin(2 * np.pi * (f * t + f * 0.7 * t**2 * 5)) * env(len(t), 0.002, 0.028) * 0.7


def tick(f=2100, d=0.06):
    t = t_(d)
    return (np.sin(2 * np.pi * f * t) * 0.4 + band(noise(d), 1500, 8000) * 0.5) * np.exp(-t / 0.007) * 0.6


def ding(f=1046.5, d=1.1):
    t = t_(d)
    return sum(a * np.sin(2 * np.pi * f * m * t) * np.exp(-t / k) for m, a, k in ((1, 0.5, 0.42), (2.0, 0.2, 0.25), (3.01, 0.12, 0.13), (5.4, 0.05, 0.05))) * np.minimum(1, t / 0.002)


def wrong(d=0.42):
    t = t_(d)
    x = np.zeros(len(t))
    for at, f in ((0, 233.1), (0.17, 174.6)):
        i = int(at * SR)
        u = t[: len(t) - i]
        x[i:] += np.tanh(2.2 * np.sin(2 * np.pi * f * u)) * env(len(u), 0.004, 0.09)
    return band(x, 90, 1500) * 0.42


def slice_(d=0.24):
    n = int(d * SR)
    return sweep(noise(d), 6500, 1500, 2.4) * env(n, 0.006, 0.05) * 0.55


def rise(d=0.9):
    t = t_(d)
    return (np.sin(2 * np.pi * (180 * t + 260 * t**2)) * 0.16 + sweep(noise(d), 400, 4200) * 0.28) * (t / d) ** 2.2


def tap(f=1700, d=0.35, ring=0.05):
    """glass set down on a table: partials that do not line up, as in real glass"""
    t = t_(d)
    x = sum(a * np.sin(2 * np.pi * f * m * t) * np.exp(-t / (ring * k)) for m, a, k in ((1, 0.5, 1), (2.32, 0.28, 0.7), (4.25, 0.14, 0.4)))
    return x * np.minimum(1, t / 0.001) + thunk(150, d) * 0.35


def clink(d=1.3):
    """two glass discs meet"""
    return tap(1480, d, 0.34) + 0.7 * tap(1530, d, 0.3)


def slide(d=0.55):
    """glass over a smooth table"""
    n = int(d * SR)
    return band(noise(d), 500, 2400) * np.sin(np.pi * np.linspace(0, 1, n) ** 0.7) ** 2 * 0.3


def lock(d=0.3):
    x = thunk(120, d) * 0.8
    k = tick(1500)
    x[: len(k)] += k
    x[int(0.045 * SR) : int(0.045 * SR) + len(k)] += k * 0.6
    return x


SOUNDS = dict(whoosh=whoosh, down=lambda: whoosh(0.5, False), thunk=thunk, land=lambda: thunk(70, 0.42), pop=pop, pop2=lambda: pop(690),
              pop3=lambda: pop(860), tick=tick, ding=ding, ding2=lambda: ding(1318.5), ding3=lambda: ding(1568.0), wrong=wrong, slice=slice_, rise=rise,
              clink=clink, slide=slide, lock=lock, **{f"tap{i + 1}": lambda i=i: tap(1150 * 2 ** (n / 12)) for i, n in enumerate((0, 2, 4, 7, 9, 12, 14))})


def room(x, wet=0.16):
    """a short, soft room"""
    d = 0.7
    ir = band(noise(d), 300, 5200) * np.exp(-t_(d) / 0.13)
    ir /= np.sqrt((ir**2).sum())
    n = len(x) + len(ir)
    return x + wet * np.fft.irfft(np.fft.rfft(x, n) * np.fft.rfft(ir, n), n)[: len(x)]


def music(secs):
    """twelve bars that end where they begin: warm keys, a soft pulse and a round bass"""
    bar = secs / 12
    beat = bar / 4
    n = int(secs * SR)
    out = np.zeros(n)

    def put(x, at, g):
        i = (int(at * SR) + np.arange(len(x))) % n
        np.add.at(out, i, x * g)

    hz = lambda m: 440 * 2 ** ((m - 69) / 12)
    chords = [(50, (66, 69, 73, 76)), (47, (66, 69, 74, 78)), (43, (66, 71, 74, 78)), (45, (64, 69, 73, 76))]
    for b in range(12):
        root, notes = chords[b % 4]
        d = bar * 1.25
        t = t_(d)
        for m in notes:
            f = hz(m - 12)
            pad = sum(np.sin(2 * np.pi * f * (1 + c) * t + c * 900) for c in (-0.0016, 0, 0.0018)) * np.minimum(1, t / 0.5) * np.minimum(1, (d - t) / 0.5)
            put(pad, b * bar, 0.011)
        for k, st in enumerate((0, 0.75, 1.5, 2, 2.75, 3.5)):
            m = notes[(k * 3 + b) % 4]
            u = t_(0.7)
            f = hz(m)
            key = (np.sin(2 * np.pi * f * u) + 0.32 * np.sin(2 * np.pi * 4 * f * u) * np.exp(-u / 0.03)) * env(len(u), 0.003, 0.17)
            put(key, b * bar + st * beat, 0.055)
        for st, g in ((0, 1), (1.5, 0.6), (2.5, 0.75)):
            u = t_(0.6)
            f = hz(root - 12)
            put((np.sin(2 * np.pi * f * u) + 0.25 * np.sin(4 * np.pi * f * u)) * env(len(u), 0.008, 0.2), b * bar + st * beat, 0.15 * g)
        for q in range(4):
            u = t_(0.22)
            put(np.sin(2 * np.pi * (48 * u + 3.2 * (1 - np.exp(-u * 34)))) * np.exp(-u / 0.06), b * bar + q * beat, 0.16)
            put(band(noise(0.05), 6000, 14000) * np.exp(-t_(0.05) / 0.011), b * bar + (q + 0.5) * beat, 0.04)
    return out


def main():
    cues, voice, folder, secs = sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4])
    n = int(secs * SR)
    fx = np.zeros(n + 2 * SR)
    made = {}
    cues = json.load(open(cues))
    for name, at, level in cues:
        if name in ("hush", "music", "wrap"):
            continue
        x = made.setdefault(name, SOUNDS[name]())
        i = int(at * SR)
        fx[i : i + len(x)] += x[: len(fx) - i] * level
    fx = room(fx)
    fx[:SR] += fx[n : n + SR]  # what rings past the end is heard at the start: the loop has no seam
    sf.write(folder + "/sfx.wav", np.clip(fx[:n] * 0.5, -1, 1), SR)
    v, sr = sf.read(voice)
    assert sr == SR
    loud = np.sqrt(np.maximum(0, smooth(v**2, np.ones(4800) / 4800)))[:n]
    talk = np.clip(loud / 0.04, 0, 1)
    k = int(0.25 * SR)
    talk = smooth(np.pad(talk, k, mode="wrap"), np.hanning(k) / np.hanning(k).sum())[k:-k]
    m = music(secs)
    wrap = SR if any(c[0] == "wrap" for c in cues) else 0
    m = room(np.concatenate([m[len(m) - wrap :], m]), 0.25)[wrap:]
    m = np.pad(m, (0, n - len(m))) if len(m) < n else m[:n]
    for name, at, long in cues:
        if name == "hush":  # down in 0.12 s, back in 0.25 s
            t = np.arange(n) / SR
            m = m * (1 - 0.85 * np.clip((t - at) / 0.12, 0, 1) * np.clip((at + long + 0.25 - t) / 0.25, 0, 1))
        if name == "music":
            m = m * long
    sf.write(folder + "/music.wav", np.clip(m * (1 - 0.55 * talk) * 0.62, -1, 1), SR)


main()

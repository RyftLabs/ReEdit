"""Render a REC render plan with ffmpeg.

The plan is a plain JSON object (see PROTOCOL.md). This module turns it into one
ffmpeg command, runs that command, reports the progress ffmpeg actually made,
and stops the process when the user cancels.

Everything here is standard library plus the `ffmpeg` binary. Media stays on
disk: REC never holds a whole video in memory.
"""

from __future__ import annotations

import math
import os
import re
import shutil
import subprocess
import threading
import time

FFMPEG = os.environ.get("REC_FFMPEG", "ffmpeg")

# Hard limits. A job above these is refused with a clear message instead of
# letting the machine run out of memory.
MAX_PIXELS = 3840 * 2160
MAX_FRAMES = 200_000
MIN_FREE_RAM_MB = 220
DEFAULT_RAM_FRACTION = 0.55


class BadPlan(Exception):
    """The plan is missing something or has a value REC cannot render."""


class JobTooBig(Exception):
    """The job would use more memory or disk than this machine can spare."""


class RenderFailed(Exception):
    """ffmpeg could not finish the job."""


# --------------------------------------------------------------- environment


def ffmpeg_version() -> str | None:
    """The `ffmpeg` version string, or None when the binary is not on PATH."""
    try:
        out = subprocess.run(
            [FFMPEG, "-hide_banner", "-version"],
            capture_output=True,
            text=True,
            timeout=10,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if out.returncode != 0:
        return None
    first = out.stdout.splitlines()[0] if out.stdout else ""
    match = re.search(r"ffmpeg version (\S+)", first)
    return match.group(1) if match else first.strip() or "unknown"


def missing_encoders() -> list[str]:
    """Encoders REC needs but this ffmpeg does not have."""
    try:
        out = subprocess.run([FFMPEG, "-hide_banner", "-encoders"], capture_output=True, text=True, timeout=15)
    except (OSError, subprocess.SubprocessError):
        return ["libx264", "aac"]
    text = out.stdout or ""
    return [name for name in ("libx264", "aac") if not re.search(rf"\s{name}\s", text)]


def mem_available_mb() -> int | None:
    """MemAvailable from /proc/meminfo, in MB. None when unknown."""
    try:
        with open("/proc/meminfo", "r", encoding="ascii", errors="ignore") as handle:
            for line in handle:
                if line.startswith("MemAvailable:"):
                    return int(line.split()[1]) // 1024
    except OSError:
        return None
    try:  # macOS and BSD have no /proc
        total = subprocess.run(["sysctl", "-n", "hw.memsize"], capture_output=True, text=True, timeout=5)
        return int(total.stdout.strip()) // (1024 * 1024) if total.returncode == 0 else None
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


def free_disk_mb(path: str) -> int:
    try:
        return shutil.disk_usage(path).free // (1024 * 1024)
    except OSError:
        return 0


# ------------------------------------------------------------------ the plan


def _num(value, name: str, default: float, low: float, high: float) -> float:
    if value is None:
        return default
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise BadPlan(f"{name} must be a number")
    number = float(value)
    if number != number or number in (float("inf"), float("-inf")):
        raise BadPlan(f"{name} is not a finite number")
    return max(low, min(high, number))


def _even(value: int) -> int:
    value = int(round(value))
    return value if value % 2 == 0 else value + 1


def _color(value, name: str) -> str:
    """'#rrggbb' or '#rrggbbaa' to the ffmpeg 0xrrggbb[@alpha] form."""
    text = str(value or "").strip()
    if not text:
        raise BadPlan(f"{name} is empty")
    if re.fullmatch(r"#[0-9a-fA-F]{6}", text):
        return "0x" + text[1:]
    if re.fullmatch(r"#[0-9a-fA-F]{8}", text):
        alpha = round(int(text[7:9], 16) / 255, 4)
        return f"0x{text[1:7]}@{alpha}"
    if re.fullmatch(r"0x[0-9a-fA-F]{6}", text):
        return text
    raise BadPlan(f"{name} must look like #rrggbb")


def _transform(raw) -> dict:
    data = raw if isinstance(raw, dict) else {}

    def get(key: str, default: float = 0.0) -> float:
        return _num(data.get(key), f"transform.{key}", default, -10000.0, 10000.0)

    return {
        "x": get("x"),
        "y": get("y"),
        "scale": _num(data.get("scale"), "transform.scale", 100.0, 1.0, 2000.0),
        "rotation": get("rotation"),
        "cropTop": max(0.0, min(95.0, get("cropTop"))),
        "cropRight": max(0.0, min(95.0, get("cropRight"))),
        "cropBottom": max(0.0, min(95.0, get("cropBottom"))),
        "cropLeft": max(0.0, min(95.0, get("cropLeft"))),
    }


def normalize_plan(raw: dict) -> dict:
    """Validate a plan and fill in safe defaults."""
    if not isinstance(raw, dict):
        raise BadPlan("the render plan must be an object")
    width = _even(_num(raw.get("width"), "width", 1280, 16, 4096))
    height = _even(_num(raw.get("height"), "height", 720, 16, 4096))
    if width * height > MAX_PIXELS:
        raise BadPlan(f"{width}x{height} is above the 4K limit REC accepts")
    fps = _num(raw.get("fps"), "fps", 30.0, 1.0, 60.0)
    duration = _num(raw.get("duration"), "duration", 0.0, 0.0, 6 * 3600.0)
    if duration <= 0.02:
        raise BadPlan("the timeline is empty, so there is nothing to render")

    layers_in = raw.get("layers")
    if not isinstance(layers_in, list):
        raise BadPlan("layers must be a list")
    layers: list[dict] = []
    for index, item in enumerate(layers_in):
        if not isinstance(item, dict):
            raise BadPlan(f"layer {index} is not an object")
        kind = str(item.get("type") or "")
        if kind not in ("media", "sprite"):
            raise BadPlan(f"layer {index} has the unknown type {kind!r}")
        asset_id = item.get("assetId")
        if not isinstance(asset_id, str) or not asset_id:
            raise BadPlan(f"layer {index} has no assetId")
        start = _num(item.get("start"), "start", 0.0, 0.0, 6 * 3600.0)
        layer_duration = _num(item.get("duration"), "duration", duration - start, 0.01, 6 * 3600.0)
        source_w = _even(_num(item.get("sourceWidth"), "sourceWidth", width, 2, 8192))
        source_h = _even(_num(item.get("sourceHeight"), "sourceHeight", height, 2, 8192))
        keyframes = []
        for kf in item.get("opacityKeyframes") or []:
            if not isinstance(kf, dict):
                continue
            keyframes.append(
                {
                    "t": _num(kf.get("t"), "keyframe.t", 0.0, 0.0, 6 * 3600.0),
                    "v": _num(kf.get("v"), "keyframe.v", 100.0, 0.0, 100.0),
                }
            )
        keyframes.sort(key=lambda k: k["t"])
        media_kind = str(item.get("kind") or ("video" if kind == "media" else "image"))
        if media_kind not in ("video", "image"):
            raise BadPlan(f"layer {index} has the unknown media kind {media_kind!r}")
        layers.append(
            {
                "id": str(item.get("id") or f"layer-{index}"),
                "type": kind,
                "kind": media_kind,
                "assetId": asset_id,
                "start": start,
                "duration": layer_duration,
                "in": _num(item.get("in"), "in", 0.0, 0.0, 6 * 3600.0),
                "speed": _num(item.get("speed"), "speed", 1.0, 0.0625, 16.0),
                "opacity": _num(item.get("opacity"), "opacity", 100.0, 0.0, 100.0),
                "fadeIn": _num(item.get("fadeIn"), "fadeIn", 0.0, 0.0, 60.0),
                "fadeOut": _num(item.get("fadeOut"), "fadeOut", 0.0, 0.0, 60.0),
                "transform": _transform(item.get("transform")),
                "sourceWidth": source_w,
                "sourceHeight": source_h,
                "keyframes": keyframes,
            }
        )

    audio_in = raw.get("audio") or {}
    audio_clips = []
    for index, item in enumerate(audio_in.get("clips") or [] if isinstance(audio_in, dict) else []):
        if not isinstance(item, dict):
            continue
        asset_id = item.get("assetId")
        if not isinstance(asset_id, str) or not asset_id:
            continue
        audio_clips.append(
            {
                "assetId": asset_id,
                "start": _num(item.get("start"), "audio.start", 0.0, 0.0, 6 * 3600.0),
                "in": _num(item.get("in"), "audio.in", 0.0, 0.0, 6 * 3600.0),
                "duration": _num(item.get("duration"), "audio.duration", duration, 0.01, 6 * 3600.0),
                "speed": _num(item.get("speed"), "audio.speed", 1.0, 0.0625, 16.0),
                "volume": _num(item.get("volume"), "audio.volume", 100.0, 0.0, 400.0),
                "fadeIn": _num(item.get("fadeIn"), "audio.fadeIn", 0.0, 0.0, 60.0),
                "fadeOut": _num(item.get("fadeOut"), "audio.fadeOut", 0.0, 0.0, 60.0),
            }
        )

    quality = _num(raw.get("quality"), "quality", 0.65, 0.2, 1.0)
    return {
        "width": width,
        "height": height,
        "fps": fps,
        "duration": duration,
        "background": _color(raw.get("background") or "#000000", "background"),
        "layers": layers,
        "audio": audio_clips,
        "quality": quality,
        "crf": int(round(34 - 16 * quality)),
        "frames": max(1, int(round(duration * fps))),
    }


def plan_summary(plan: dict) -> dict:
    return {
        "width": plan["width"],
        "height": plan["height"],
        "fps": plan["fps"],
        "duration": round(plan["duration"], 3),
        "frames": plan["frames"],
        "layers": len(plan["layers"]),
        "audioClips": len(plan["audio"]),
    }


def estimate_peak_mb(plan: dict) -> int:
    """A peak-RSS estimate in MB, calibrated against real ffmpeg runs.

    Measured on a 2 second job with a video layer, a sprite and audio, at 2
    threads: about 105 MB at 640x360, 200 MB at 1280x720 and 440 MB at
    1920x1080. That is close to linear in pixels, so this line is too, with a
    margin on top. 4K is extrapolated and is the reason a Pi 5 gets a clear
    refusal instead of an out-of-memory kill.
    """
    megapixels = plan["width"] * plan["height"] / 1_000_000
    estimate = 70 + 200 * megapixels + 8 * len(plan["layers"])
    if any(layer["keyframes"] for layer in plan["layers"]):
        estimate += 40
    return int(round(estimate))


def check_limits(plan: dict, temp_dir: str, output_dir: str, media_bytes: int, ram_fraction: float, ram_cap_mb: int | None) -> dict:
    """Refuse a job that would not fit. Raises JobTooBig with a clear message."""
    if plan["frames"] > MAX_FRAMES:
        raise JobTooBig(
            f"this job is {plan['frames']} frames; REC stops at {MAX_FRAMES} frames "
            f"({plan['duration'] / 60:.1f} minutes at {plan['fps']:g} fps). "
            "Shorten the cut or lower the frame rate."
        )
    available = mem_available_mb()
    estimate = estimate_peak_mb(plan)
    if available is not None:
        budget = int(available * ram_fraction)
        if ram_cap_mb:
            budget = min(budget, ram_cap_mb)
        if estimate > budget:
            raise JobTooBig(
                f"this job needs about {estimate} MB of memory but only {available} MB is free "
                f"(REC will use at most {budget} MB). Lower the resolution, shorten the cut, "
                "or close other programs."
            )
        if available < MIN_FREE_RAM_MB:
            raise JobTooBig(
                f"only {available} MB of memory is free. Close some programs and try again."
            )
    need_mb = (media_bytes // (1024 * 1024)) + 400
    for folder, label in ((temp_dir, "temporary storage"), (output_dir, "the output folder")):
        free = free_disk_mb(folder)
        if free < need_mb:
            raise JobTooBig(
                f"{label} has {free} MB free but this job needs about {need_mb} MB. "
                "Free some space or pick another output folder."
            )
    return {"estimatedPeakMB": estimate, "availableMB": available, "mediaMB": media_bytes // (1024 * 1024)}


# ------------------------------------------------------------ filter builder


def _atempo_chain(speed: float) -> list[str]:
    """atempo only accepts 0.5..100, so chain it for extreme speeds."""
    chain: list[str] = []
    value = speed
    while value < 0.5:
        chain.append("atempo=0.5")
        value /= 0.5
    while value > 100:
        chain.append("atempo=100")
        value /= 100
    if abs(value - 1) > 0.0001:
        chain.append(f"atempo={value:.6f}")
    return chain


def _alpha_expression(layer: dict) -> str | None:
    """An opacity expression for the layer, or None when it is fully opaque.

    Keyframes are linear between their points and in layer-local seconds, which
    is what the frame timestamp `T` is after `setpts=PTS-STARTPTS`.
    """
    base = layer["opacity"] / 100
    points = [(k["t"], k["v"] / 100) for k in layer["keyframes"]]
    if not points:
        return None if base >= 0.999 else f"{base:.5f}"
    if points[0][0] > 0:
        points.insert(0, (0.0, points[0][1]))
    expression = f"{points[-1][1]:.5f}"
    for i in range(len(points) - 2, -1, -1):
        t0, v0 = points[i]
        t1, v1 = points[i + 1]
        if t1 - t0 < 0.0001:
            segment = f"{v1:.5f}"
        else:
            slope = (v1 - v0) / (t1 - t0)
            low, high = min(v0, v1), max(v0, v1)
            segment = f"clip({v0:.5f}+(T-{t0:.4f})*{slope:.6f},{low:.5f},{high:.5f})"
        expression = f"if(lt(T,{t1:.4f}),{segment},{expression})"
    if base >= 0.999:
        return expression
    return f"({expression})*{base:.5f}"


def build_command(plan: dict, media_paths: dict, out_path: str, threads: int, ffmpeg: str = FFMPEG) -> list[str]:
    width, height, fps, duration = plan["width"], plan["height"], plan["fps"], plan["duration"]
    command = [
        ffmpeg,
        "-hide_banner",
        "-nostdin",
        "-loglevel",
        "error",
        "-progress",
        "pipe:1",
        "-nostats",
        "-y",
        "-f",
        "lavfi",
        "-i",
        f"color=c={plan['background']}:s={width}x{height}:r={fps:g}:d={duration:.3f}",
    ]

    filters: list[str] = ["[0:v]format=rgba,settb=AVTB[base]"]
    current = "base"
    input_index = 1

    for layer in plan["layers"]:
        src = media_paths.get(layer["assetId"])
        if not src:
            raise BadPlan(f"layer {layer['id']} points at media that was not uploaded")
        clip_duration = layer["duration"]
        if layer["type"] == "media" and layer["kind"] == "video":
            source_span = max(0.05, clip_duration * layer["speed"])
            command += ["-ss", f"{layer['in']:.3f}", "-t", f"{source_span:.3f}", "-i", src]
        else:
            command += ["-loop", "1", "-framerate", f"{fps:g}", "-t", f"{clip_duration:.3f}", "-i", src]

        chain: list[str] = []
        if layer["type"] == "media" and layer["kind"] == "video" and abs(layer["speed"] - 1) > 0.0001:
            chain.append("settb=AVTB")
            chain.append(f"setpts=(PTS-STARTPTS)/{layer['speed']:.6f}")
        else:
            chain.append("setpts=PTS-STARTPTS")
        chain.append(f"fps={fps:g}")
        chain.append("format=rgba")

        transform = layer["transform"]
        source_w = layer["sourceWidth"]
        source_h = layer["sourceHeight"]
        crop_l = round(source_w * transform["cropLeft"] / 100)
        crop_t = round(source_h * transform["cropTop"] / 100)
        crop_w = max(2, source_w - crop_l - round(source_w * transform["cropRight"] / 100))
        crop_h = max(2, source_h - crop_t - round(source_h * transform["cropBottom"] / 100))
        if crop_l or crop_t or crop_w != source_w or crop_h != source_h:
            crop_w, crop_h = _even(crop_w), _even(crop_h)
            chain.append(f"crop=w={crop_w}:h={crop_h}:x={crop_l}:y={crop_t}")

        scale = transform["scale"] / 100
        if layer["type"] == "media":
            # Same rule as the page preview: cover the frame, then scale.
            cover = max(width / crop_w, height / crop_h) * scale
            draw_w, draw_h = _even(crop_w * cover), _even(crop_h * cover)
        else:
            draw_w, draw_h = _even(width * scale), _even(height * scale)
        chain.append(f"scale={draw_w}:{draw_h}:flags=bicubic")

        draw_box_w, draw_box_h = draw_w, draw_h
        rotation = transform["rotation"]
        if abs(rotation) > 0.01:
            radians = rotation * 3.141592653589793 / 180
            chain.append(
                f"rotate={radians:.8f}:ow=rotw({radians:.8f}):oh=roth({radians:.8f}):c=0x00000000"
            )
            # Rotation grows the frame to its bounding box, so keep the centre
            # of that box where the plan puts the layer.
            cos_a, sin_a = abs(math.cos(radians)), abs(math.sin(radians))
            draw_box_w = _even(draw_w * cos_a + draw_h * sin_a)
            draw_box_h = _even(draw_w * sin_a + draw_h * cos_a)

        alpha = _alpha_expression(layer)
        if layer["keyframes"]:
            chain.append(
                "geq="
                f"a='alpha(X,Y)*({alpha})':"
                "r='r(X,Y)':g='g(X,Y)':b='b(X,Y)'"
            )
        elif alpha:
            chain.append(f"colorchannelmixer=aa={alpha}")

        if layer["fadeIn"] > 0.01:
            chain.append(f"fade=t=in:st=0:d={min(layer['fadeIn'], clip_duration):.3f}:alpha=1")
        if layer["fadeOut"] > 0.01:
            start = max(0.0, clip_duration - layer["fadeOut"])
            chain.append(f"fade=t=out:st={start:.3f}:d={min(layer['fadeOut'], clip_duration):.3f}:alpha=1")

        chain.append(f"setpts=PTS+{layer['start']:.4f}/TB")

        label = f"l{input_index}"
        filters.append(f"[{input_index}:v]{','.join(chain)}[{label}]")

        centre_x = width / 2 + transform["x"] / 100 * width
        centre_y = height / 2 + transform["y"] / 100 * height
        overlay_x = round(centre_x - draw_box_w / 2)
        overlay_y = round(centre_y - draw_box_h / 2)
        end = layer["start"] + clip_duration
        out_label = f"v{input_index}"
        filters.append(
            f"[{current}][{label}]overlay=x={overlay_x}:y={overlay_y}:"
            f"eof_action=pass:repeatlast=0:"
            f"enable='between(t,{layer['start']:.4f},{end:.4f})'[{out_label}]"
        )
        current = out_label
        input_index += 1

    filters.append(f"[{current}]format=yuv420p[vout]")

    audio_labels: list[str] = []
    for clip in plan["audio"]:
        if clip["volume"] <= 0.01:
            continue
        src = media_paths.get(clip["assetId"])
        if not src:
            raise BadPlan("an audio clip points at media that was not uploaded")
        span = max(0.05, clip["duration"] * clip["speed"])
        command += ["-ss", f"{clip['in']:.3f}", "-t", f"{span:.3f}", "-i", src]
        chain = ["asetpts=PTS-STARTPTS", "aresample=48000", "aformat=sample_fmts=fltp:channel_layouts=stereo"]
        chain += _atempo_chain(clip["speed"])
        chain.append(f"atrim=duration={clip['duration']:.3f}")
        chain.append(f"volume={clip['volume'] / 100:.4f}")
        delay = int(round(clip["start"] * 1000))
        if delay:
            chain.append(f"adelay={delay}|{delay}")
        if clip["fadeIn"] > 0.01:
            chain.append(f"afade=t=in:st={clip['start']:.3f}:d={clip['fadeIn']:.3f}")
        if clip["fadeOut"] > 0.01:
            start = max(0.0, clip["start"] + clip["duration"] - clip["fadeOut"])
            chain.append(f"afade=t=out:st={start:.3f}:d={min(clip['fadeOut'], clip['duration']):.3f}")
        label = f"a{input_index}"
        filters.append(f"[{input_index}:a]{','.join(chain)}[{label}]")
        audio_labels.append(label)
        input_index += 1

    maps: list[str] = ["-map", "[vout]"]
    if audio_labels:
        mix_inputs = "".join(f"[{name}]" for name in audio_labels)
        filters.append(
            f"{mix_inputs}amix=inputs={len(audio_labels)}:normalize=0:dropout_transition=0,"
            f"alimiter=limit=0.98,apad,atrim=duration={duration:.3f}[aout]"
        )
        maps += ["-map", "[aout]"]

    command += ["-filter_complex", ";".join(filters)]
    command += maps
    command += [
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        str(plan["crf"]),
        "-pix_fmt",
        "yuv420p",
        "-profile:v",
        "high",
        "-g",
        str(max(2, int(round(fps * 2)))),
    ]
    if audio_labels:
        command += ["-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-ac", "2"]
    else:
        command += ["-an"]
    command += [
        "-t",
        f"{duration:.3f}",
        # A short lookahead saves about 110 MB at 1080p for about 4% speed.
        "-x264-params",
        "rc-lookahead=8:sync-lookahead=0",
        "-movflags",
        "+faststart",
        "-max_muxing_queue_size",
        "1024",
        "-threads",
        str(max(1, threads)),
        out_path,
    ]
    return command


# ------------------------------------------------------------------- running


def render(
    plan: dict,
    media_paths: dict,
    out_path: str,
    on_progress=None,
    cancel: threading.Event | None = None,
    threads: int = 2,
    ffmpeg: str = FFMPEG,
) -> dict:
    """Run the job. Returns a result dict; raises RenderFailed on an ffmpeg error."""
    cancel = cancel or threading.Event()
    command = build_command(plan, media_paths, out_path, threads, ffmpeg)
    started = time.monotonic()
    total_frames = plan["frames"]

    try:
        process = subprocess.Popen(
            command,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            bufsize=1,
        )
    except OSError as exc:
        raise RenderFailed(f"could not start ffmpeg: {exc}") from exc

    stderr_tail: list[str] = []

    def drain_stderr() -> None:
        assert process.stderr is not None
        for line in process.stderr:
            line = line.strip()
            if not line:
                continue
            stderr_tail.append(line)
            if len(stderr_tail) > 40:
                stderr_tail.pop(0)

    watcher = threading.Thread(target=drain_stderr, daemon=True)
    watcher.start()

    state = {"frame": 0, "fps": 0.0, "speed": 0.0, "size": 0, "time": 0.0}
    last_emit = 0.0
    cancelled = False
    finished_naturally = False

    def emit(force: bool = False) -> None:
        nonlocal last_emit
        now = time.monotonic()
        if not force and now - last_emit < 0.2:
            return
        last_emit = now
        frame = min(total_frames, max(0, state["frame"]))
        percent = 100.0 * frame / total_frames if total_frames else 0.0
        elapsed = now - started
        if frame > 0 and percent < 100:
            eta = elapsed * (total_frames - frame) / frame
        elif percent >= 100:
            eta = 0.0
        else:
            eta = None
        if on_progress:
            on_progress(
                {
                    "frame": frame,
                    "totalFrames": total_frames,
                    "percent": round(percent, 2),
                    "fps": round(state["fps"], 2),
                    "speed": round(state["speed"], 2),
                    "elapsedSeconds": round(elapsed, 2),
                    "etaSeconds": None if eta is None else round(eta, 1),
                    "bytes": state["size"],
                }
            )

    assert process.stdout is not None
    for line in process.stdout:
        line = line.strip()
        if not line or "=" not in line:
            continue
        key, _, value = line.partition("=")
        value = value.strip()
        try:
            if key == "frame":
                state["frame"] = int(float(value))
            elif key == "fps":
                state["fps"] = float(value)
            elif key == "speed":
                state["speed"] = float(value.rstrip("x") or 0)
            elif key == "total_size":
                state["size"] = int(float(value))
            elif key == "out_time_us":
                state["time"] = float(value) / 1_000_000
        except ValueError:
            continue
        if key == "progress":
            if cancel.is_set():
                cancelled = True
                break
            emit(force=value == "end")
            if value == "end":
                finished_naturally = True

    if cancel.is_set() and not finished_naturally:
        cancelled = True
    if cancelled:
        _stop(process)
    code = process.wait()
    watcher.join(timeout=2)
    elapsed = time.monotonic() - started

    if cancelled:
        _remove_partial(out_path)
        raise RenderFailed("cancelled")

    if code != 0 or not os.path.exists(out_path):
        _remove_partial(out_path)
        detail = " / ".join(stderr_tail[-4:]) or f"ffmpeg exited with code {code}"
        raise RenderFailed(detail)

    emit(force=True)
    size = os.path.getsize(out_path)
    return {
        "path": os.path.abspath(out_path),
        "bytes": size,
        "seconds": round(elapsed, 2),
        "frames": total_frames,
        "width": plan["width"],
        "height": plan["height"],
        "duration": plan["duration"],
        "fps": plan["fps"],
    }


def _stop(process: subprocess.Popen) -> None:
    """SIGTERM, then SIGKILL. Cancel must really stop ffmpeg."""
    if process.poll() is not None:
        return
    try:
        process.terminate()
    except OSError:
        pass
    try:
        process.wait(timeout=3)
        return
    except subprocess.TimeoutExpired:
        pass
    try:
        process.kill()
    except OSError:
        pass
    try:
        process.wait(timeout=3)
    except subprocess.TimeoutExpired:
        pass


def _remove_partial(path: str) -> None:
    try:
        if os.path.exists(path):
            os.remove(path)
    except OSError:
        pass

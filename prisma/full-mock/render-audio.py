"""Generate the bundled listening audio on Windows with System.Speech and ffmpeg."""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import wave


ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "prisma" / "full-mock"
MEDIA = ROOT / "public" / "exam-media"
RATE = 22050
FFMPEG = os.environ.get("TOEIC_FFMPEG") or shutil.which("ffmpeg")
SPEECH_SHELL = os.environ.get("TOEIC_POWERSHELL") or shutil.which("pwsh.exe") or "powershell.exe"

POWERSHELL = """
param($WorkDir)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$synth = [System.Speech.Synthesis.SpeechSynthesizer]::new()
$format = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(
    22050, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,
    [System.Speech.AudioFormat.AudioChannel]::Mono)
$synth.Rate = -1
$items = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $WorkDir 'manifest.json') | ConvertFrom-Json
try {
    foreach ($item in $items) {
        for ($i = 0; $i -lt $item.lines.Count; $i++) {
            $explicit = if ($item.voices -and $i -lt $item.voices.Count) { $item.voices[$i] } else { '' }
            $isDialogue = $item.dialogue -or $item.file.StartsWith('part-3-')
            $voice = if ($explicit -eq 'W' -or (!$explicit -and !$item.voices -and $isDialogue -and $i % 2 -eq 0 -and $i -lt $item.lines.Count - 3)) {
                'Microsoft Zira Desktop'
            } elseif ($item.voice -eq 'zira') {
                'Microsoft Zira Desktop'
            } elseif ($item.voice -eq 'mark') {
                'Microsoft Mark'
            } else {
                'Microsoft David Desktop'
            }
            $synth.SelectVoice($voice)
            $file = Join-Path $WorkDir ($item.file + '-' + $i + '.wav')
            $synth.SetOutputToWaveFile($file, $format)
            $line = $item.lines[$i] -replace '^([A-D])\\. ', '$1.  '
            $synth.Speak($line)
            $synth.SetOutputToNull()
        }
    }
} finally {
    $synth.Dispose()
}
"""


def silence(seconds):
    return b"\0" * (round(RATE * seconds) * 2)


def render_batch(items, media, bitrate):
    timings = {}
    with tempfile.TemporaryDirectory() as directory:
        work = Path(directory)
        (work / "manifest.json").write_text(json.dumps(items, ensure_ascii=False), encoding="utf-8")
        script = work / "synthesize.ps1"
        script.write_text(POWERSHELL, encoding="utf-8")
        subprocess.run([SPEECH_SHELL, "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
                        str(script), str(work)], check=True)
        for item in items:
            file = item["file"]
            current = len(silence(0.35)) // 2
            entries = []
            merged = work / "merged.wav"
            with wave.open(str(merged), "wb") as output:
                output.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
                output.writeframes(silence(0.35))
                for index, line in enumerate(item["lines"]):
                    with wave.open(str(work / f"{file}-{index}.wav"), "rb") as segment:
                        if (segment.getnchannels(), segment.getsampwidth(), segment.getframerate()) != (1, 2, RATE):
                            raise ValueError(f"Unexpected WAV format for {file}")
                        count = segment.getnframes()
                        output.writeframes(segment.readframes(count))
                    entries.append({"startTime": round(current / RATE, 3), "endTime": round((current + count) / RATE, 3), "text": line})
                    gap = silence(item["pause"])
                    output.writeframes(gap)
                    current += count + len(gap) // 2
            subprocess.run([FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-i", str(merged),
                            "-c:a", "libmp3lame", "-b:a", bitrate, str(media / f"{file}.mp3")], check=True)
            timings[file] = entries
    print(f"Generated {len(items)} clips through {items[-1]['file']}.", flush=True)
    return timings


def render():
    if not FFMPEG:
        raise SystemExit("Set TOEIC_FFMPEG or install ffmpeg on PATH.")
    series = "--series" in sys.argv[1:]
    practice = "--practice" in sys.argv[1:]
    source = (["prisma/full-mock/extend-series.ts", "--manifest"] if series else
              ["-e", "console.log(JSON.stringify(require('./prisma/full-mock/practice-listening').practiceCues))"] if practice else
              ["-e", "console.log(JSON.stringify(require('./prisma/full-mock/pack').loadFullMock(false).cues))"])
    manifest = subprocess.check_output(["node", "--import", "tsx", *source], cwd=ROOT)
    media = MEDIA / ("full-series" if series else "practice-extra" if practice else "mock-01")
    media.mkdir(parents=True, exist_ok=True)
    items = json.loads(manifest)
    if not items:
        raise SystemExit("No audio to render. Use a database with the original short tests for --series.")
    requested = set(sys.argv[1:]) - {"--series", "--practice"}
    if requested - {item["file"] for item in items}:
        raise SystemExit("Unknown audio clip name.")
    timing_path = DATA / ("series-timing.json" if series else "practice-timing.json" if practice else "timing.json")
    timings = json.loads(timing_path.read_text(encoding="utf-8")) if requested and timing_path.exists() else {}
    items = [item for item in items if not requested or item["file"] in requested]
    batches = [items[start:start + 54] for start in range(0, len(items), 54)]
    with ThreadPoolExecutor(max_workers=4 if series else 1) as executor:
        for batch in executor.map(lambda part: render_batch(part, media, "32k" if series else "48k"), batches):
            timings.update(batch)
    timing_path.write_text(json.dumps(timings, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Generated {len(items)} audio clips.")


if __name__ == "__main__":
    render()

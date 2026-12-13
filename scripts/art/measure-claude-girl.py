# /// script
# requires-python = ">=3.10"
# dependencies = ["Pillow"]
# ///
"""Compare Claude girl's animation timing and adjacent-frame changes as Markdown.

Run `uv run scripts/art/measure-claude-girl.py --base HEAD [--frames] [keys...]`.
Use trusted revisions: Node (22.18+) executes each version's sheets.ts in memory.
"""

import argparse
import json
import subprocess
from io import BytesIO
from itertools import pairwise, product
from pathlib import Path
from statistics import mean, median

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SHEETS = 'packages/client/src/features/mascot/sheets.ts'
STRIPS = 'packages/assets/src/mascot/claudegirl'
KEYS = ('thinking', 'happy', 'error', 'music', 'conducting', 'drag', 'drag-lift', 'drag-land')
WIDTH, HEIGHT = 69, 66


def revision(ref):
    return subprocess.check_output(
        ['git', 'rev-parse', '--verify', '--end-of-options', f'{ref}^{{commit}}'], cwd=ROOT, text=True,
    ).strip()


def read_bytes(commit, path):
    if commit is None:
        return (ROOT / path).read_bytes()
    return subprocess.check_output(['git', 'show', f'{commit}:{path}'], cwd=ROOT)


def read_sheets(commit):
    export = b'\n;process.stdout.write(JSON.stringify([CLAUDE_GIRL_SOURCES, CLAUDE_GIRL_SHEETS]))'
    sources, sheets = json.loads(subprocess.check_output(
        ['node', '--input-type=module-typescript', '-'], cwd=ROOT, input=read_bytes(commit, SHEETS) + export,
    ))
    return {key: (source, sheets[key]) for key, source in sources.items()}


def visible_frames(strip, count):
    pixels = strip.load()
    for offset in range(0, count * WIDTH, WIDTH):
        yield {(x, y): rgba for y in range(HEIGHT) for x in range(WIDTH)
               if (rgba := pixels[offset + x, y])[3]}


def change(previous, current):
    # Unbounded coordinates keep pixels that move past a frame edge in the union.
    best = 1.0
    for dx, dy in product(range(-2, 3), repeat=2):
        shifted = {(x + dx, y + dy): rgba for (x, y), rgba in current.items()}
        union = len(previous.keys() | shifted.keys())
        same = len(previous.items() & shifted.items())
        best = min(best, (union - same) / union if union else 0.0)
    return best


def fps(durations):
    return f'{1000 * len(durations) / sum(durations):.2f}'


def check_strip(source, frames, rest, changes, active):
    if frames[0] != rest or frames[-1] != rest:
        raise ValueError(f'{source}: expected idle bookends')
    palette = set(rest.values())
    baseline = max(y for x, y in rest)
    crown = []
    for index, frame in enumerate(frames):
        if any(color not in palette or color[3] != 255 for color in frame.values()):
            raise ValueError(f'{source}[{index}]: non-palette or translucent pixel')
        if max(y for x, y in frame) != baseline:
            raise ValueError(f'{source}[{index}]: baseline moved')
        # Ignore the symbols to either side of the head.
        crown.append(min(y for x, y in frame if 28 <= x <= 40))
    if any(abs(a - b) > 1 for a, b in pairwise(crown)):
        raise ValueError(f'{source}: head moved more than one row')
    if any(not 0.05 <= ratio <= 0.15 for ratio in changes):
        raise ValueError(f'{source}: expected 5–15% adjacent changes, got {changes}')
    if any(not 66 <= ms <= 83 for ms in active):
        raise ValueError(f'{source}: expected 66–83 ms action frames')


def measure(commit, source, sheet, rest):
    path = f'{STRIPS}/{source}.png'
    count, durations = sheet['frames'], sheet['durs']
    if not count or len(durations) != count or min(durations) <= 0:
        raise ValueError(f'{source}: expected {count} positive frame durations, got {durations}')
    with Image.open(BytesIO(read_bytes(commit, path))) as image:
        if image.size != (count * WIDTH, HEIGHT) or sheet['columns'] != count:
            raise ValueError(f'{path}: expected one row of {count} {WIDTH}×{HEIGHT} frames, got {image.size}')
        frames = list(visible_frames(image.convert('RGBA'), count))
        changes = [change(a, b) for a, b in pairwise(frames)]

    pause = max(200, 2 * median(durations))
    active = [duration for duration in durations if duration < pause]
    if rest is not None:
        check_strip(source, frames, rest, changes, active)
    summary = [str(count), fps(durations), fps(active),
               f'{mean(changes):.2%}' if changes else '—', f'{max(changes):.2%}' if changes else '—']
    return summary, durations, changes, pause


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base', default='HEAD', help='before revision (default: HEAD)')
    parser.add_argument('--head', help='after revision (default: working tree)')
    parser.add_argument('--check', action='store_true', help='validate the new strips against idle, timing and pixel limits')
    parser.add_argument('--frames', action='store_true', help='show durations and changes for every adjacent pair')
    parser.add_argument('keys', nargs='*', help='animation keys (default: %(default)s)', default=KEYS)
    args = parser.parse_args()
    before, after = revision(args.base), revision(args.head) if args.head else None
    rest = None
    if args.check:
        with Image.open(BytesIO(read_bytes(after, f'{STRIPS}/idle.png'))) as image:
            rest = next(visible_frames(image.convert('RGBA'), 1))
    versions = [(before, read_sheets(before), None), (after, read_sheets(after), rest)]
    details = []
    print(f'改前 `{before[:8]}` → 改后 `{after[:8] if after else "工作区"}`，— 表示无数据。\n')
    print('| 动画 | 帧数 | 整段 fps | 动作段 fps | 相邻变化均值 | 相邻变化最大值 |')
    print('| --- | ---: | ---: | ---: | ---: | ---: |')
    for key in args.keys:
        if key not in KEYS and not any(key in sheets for _, sheets, _ in versions):
            parser.error(f'unknown animation: {key}')
        rows = []
        for commit, sheets, reference in versions:
            if key not in sheets:
                if reference is not None:
                    parser.error(f'missing animation: {key}')
                rows.append(['—'] * 5)
                continue
            summary, durations, changes, pause = measure(commit, *sheets[key], reference)
            rows.append(summary)
            if args.frames:
                for index, duration in enumerate(durations, start=1):
                    ratio = f'{changes[index - 1]:.2%}' if index < len(durations) else '—'
                    kind = '停顿' if duration >= pause else '动作'
                    details.append(f'| {key} | {commit[:8] if commit else "工作区"} | {index} | {duration} | {kind} | {ratio} |')
        print(f'| {key} | ' + ' | '.join(f'{a} → {b}' for a, b in zip(*rows)) + ' |')
    print('\nfps = 帧数 ÷ 总秒数。动作段剔除时长 ≥200 ms 且 ≥该组时长中位数两倍的帧。')
    print('相邻变化包含停顿，不计首尾接缝。横纵各平移 −2 至 +2 px，取非透明像素并集中 RGBA 不同占比的最小值。')
    if details:
        print('\n| 动画 | 版本 | 帧序号 | 时长 (ms) | 分类 | 与下一帧变化 |')
        print('| --- | --- | ---: | ---: | --- | ---: |')
        print(*details, sep='\n')


if __name__ == '__main__':
    main()

"""Run the Xidian page checks on an already signed-in Android Debug App."""

import argparse
import json
from pathlib import Path
import subprocess
import sys


TESTS = Path(__file__).resolve().parents[1]
CHECKS = TESTS / "fixtures" / "android-pages.zh.json"


def debug(command, operation, *arguments, timeout):
    try:
        result = subprocess.run(
            [*command, operation, *arguments], capture_output=True, timeout=timeout + 2
        )
    except subprocess.TimeoutExpired:
        raise RuntimeError(f"{operation} 超时，请核对当前页面") from None
    if result.returncode:
        if b"select and unlock the target Profile" in result.stderr:
            raise RuntimeError("目标 Profile 已切换或锁定")
        if b"UI condition timed out" in result.stderr:
            raise RuntimeError("等待预期控件超时")
        raise RuntimeError(f"{operation} 失败，请核对前台 Debug App 与调试连接")
    # Debug output can contain personal information; report case results only.
    data = json.loads(result.stdout)
    if not isinstance(data, dict):
        raise ValueError("调试响应格式无效")
    return data


def run(args):
    cli = args.repo / "scripts" / "elecon-debug.py"
    if not cli.is_file():
        raise RuntimeError("找不到 scripts/elecon-debug.py，请用 --repo 指定 elecon 仓库")
    command = [sys.executable, str(cli), "--timeout", str(args.timeout)]
    for key in ("serial", "package", "local"):
        value = getattr(args, key)
        if value is not None:
            command.extend(["--" + key, value])

    cases = json.loads(CHECKS.read_text(encoding="utf-8"))
    status = debug(command, "status", timeout=args.timeout)
    profile = status.get("profileId")
    if status.get("locked") is not False or not isinstance(profile, str) or not profile:
        raise RuntimeError("请先解锁前台测试 Profile")
    if status.get("uiProtocol") != 1:
        raise RuntimeError("Debug App 需要支持 ADR-122 界面调试")
    command.extend(["--profile", profile])
    pages = debug(command, "pages", timeout=args.timeout).get("pages")
    if not isinstance(pages, list) or any(case["page"] not in pages for case in cases):
        raise RuntimeError("当前学校来源缺少清单中的页面，请核对选校和已批准的包")

    for case in cases:
        page = case["page"]
        try:
            if debug(command, "open", page, timeout=args.timeout).get("page") != page:
                raise RuntimeError("目标页面未打开")
            (selector, value), = case["expect"].items()
            if selector not in {"identifier", "label"}:
                raise ValueError("页面清单需使用 label 或 identifier")
            observed = debug(command, "wait", f"--{selector}={value}", timeout=args.timeout)
            if not observed.get("nodes"):
                raise RuntimeError("页面没有预期控件")
        except RuntimeError as error:
            raise RuntimeError(f"FAIL {case['name']} · {error}") from None
        print(f"PASS {case['name']}", flush=True)
    print(f"{len(cases)} 项检查通过")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--serial", help="ADB 设备序列号")
    parser.add_argument("--package", help="Debug APK 的应用 ID")
    parser.add_argument("--local", help="本地 debug-tools 协议测试目录")
    parser.add_argument("--repo", type=Path, default=TESTS.parents[2], help="elecon 核心仓库")
    parser.add_argument("--timeout", type=float, default=20, help="单次调试操作的超时秒数")
    args = parser.parse_args()
    if not 0 < args.timeout <= 300:
        parser.error("--timeout 必须大于 0 且不超过 300")
    try:
        run(args)
    except (OSError, KeyError, ValueError, RuntimeError) as error:
        sys.exit(str(error))

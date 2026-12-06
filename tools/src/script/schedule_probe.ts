/** Temporary read-only device research; no production provider registration. */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { developmentKeyPath, loadKey, signScript } from "./sign.js";

const root = fileURLToPath(new URL("../../../school-scripts/xidian-chaoxing/", import.meta.url));
export async function buildScheduleProbe(): Promise<Buffer> {
  const output = await build({
    entryPoints: [join(root, "research/schedule-device.js")],
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    target: "es2020",
    external: ["elecon:html"],
    legalComments: "inline",
    charset: "utf8",
    logLevel: "silent",
  });
  const keyPath = developmentKeyPath(fileURLToPath(new URL("../../../", import.meta.url)));
  return signScript(
    {
      sdkVersion: 28,
      id: "research-xidian-schedule-probe",
      version: "0.3.1",
      schoolId: "xidian_undergraduate",
      name: "西电课表来源研究（临时）",
      browser: false,
      network: {
        origins: [
          "https://ehall.xidian.edu.cn",
          "http://ehall.xidian.edu.cn",
          "https://ids.xidian.edu.cn",
          "https://kb.chaoxing.com",
        ],
      },
      accounts: [
        {
          id: "existing-sessions",
          name: "已有学校与学习通会话",
          instructions: "仅复用同校已保存会话，不进行密码登录。研究后删除本包。",
          capabilities: ["generic.section"],
        },
      ],
      capabilities: [{ id: "generic.section", schema: "elecon.generic.section", schemaVersion: "1.0" }],
    },
    output.outputFiles[0]!.text,
    loadKey(keyPath, !process.env.ELECON_SCRIPT_KEY),
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== "--out-dir") throw new Error("usage: --out-dir directory");
  const destination = resolve(args[1]!);
  await mkdir(destination, { recursive: true });
  await writeFile(join(destination, "research-xidian-schedule-probe.eleconpkg"), await buildScheduleProbe());
  await writeFile(join(destination, "LICENSE.txt"), await readFile(join(root, "LICENSE")));
  console.log("schedule_probe_package_created");
}

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const dir = new URL("../src-tauri/binaries/", import.meta.url);
const sha = data => createHash("sha256").update(data).digest("hex");
const recipe = sha(Buffer.concat(["build-whisper.mjs", "whisper-serve.h"].map(file =>
  readFileSync(new URL(file, import.meta.url)))));

test("Windows package contains distinct verified CPU and Vulkan executables",
  { skip: process.platform !== "win32" }, () => {
    for (const gpu of [false, true]) {
      const file = fileURLToPath(new URL(gpu ? "whisper-gpu/whisper-cli.exe" : "whisper-cli-x86_64-pc-windows-msvc.exe", dir));
      const data = readFileSync(file);
      assert.equal(data.subarray(0, 2).toString(), "MZ");
      assert.equal(data.toString("latin1").toLowerCase().includes("vulkan-1.dll"), gpu);
      assert.equal(readFileSync(file + ".sha256", "utf8"), (gpu ? sha(recipe + "Vulkan") : recipe) + " " + sha(data));
      execFileSync(file, ["--help"], { stdio: "ignore" });
    }
  });

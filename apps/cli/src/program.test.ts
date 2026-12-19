import { describe, expect, it } from "vitest";
import { createProgram, readCliPackageInfo } from "./program.js";

describe("@oryxjs/cli smoke tests", () => {
  it("outputs the version from package.json on --version", () => {
    const pkg = readCliPackageInfo();
    let stdout = "";

    const program = createProgram();
    program.exitOverride();
    program.configureOutput({
      writeOut: (str) => {
        stdout += str;
      },
      writeErr: () => {},
    });

    expect(() => program.parse(["node", "oryxjs", "--version"])).toThrow();
    expect(stdout.trim()).toBe(pkg.version);
  });
});
it("routes help and invalid arguments to separate streams", async () => {
  const { runCli } = await import("./program.js");
  let out = "",
    err = "";
  const io = {
    stdin: process.stdin,
    stdout: {
      write: (s: string) => {
        out += s;
      },
    },
    stderr: {
      write: (s: string) => {
        err += s;
      },
    },
  };
  expect(await runCli(["--help"], io)).toBe(0);
  expect(out).toContain("Usage");
  expect(err).toBe("");
  expect(await runCli(["--invalid"], io)).toBe(2);
  expect(err).toContain("unknown option");
});

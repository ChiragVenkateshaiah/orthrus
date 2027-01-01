import { expect, test } from "bun:test";
import { parse } from "../src/cli/args";
import { DUMMY_KEY } from "./support/helpers";

test("help wins over everything but an unknown option", () => {
  for (const args of [[], ["--help"], ["-h"], ["run", "--help"], ["-v", "-h"], ["nope", "-h"]]) {
    expect(parse(args)).toEqual({ name: "help" });
  }
  expect(parse(["--help", "--nope"]).name).toBe("error");
});

test("version", () => {
  for (const args of [["--version"], ["-v"], ["run", "hi", "-v"]]) {
    expect(parse(args)).toEqual({ name: "version" });
  }
});

test("run joins the remaining words into one message", () => {
  expect(parse(["run", "Say", "hello"])).toEqual({ name: "run", message: "Say hello" });
  expect(parse(["run", "-"])).toEqual({ name: "run", message: "-" });
});

test("mini takes no arguments, and an extra word is not repeated", () => {
  expect(parse(["mini"])).toEqual({ name: "mini" });
  expect(parse(["mini", "--help"])).toEqual({ name: "help" });
  expect(parse(["mini", DUMMY_KEY])).toEqual({ name: "error", message: "mini takes no arguments." });
  expect(parse(["mini", "--", "-x"])).toEqual({ name: "error", message: "mini takes no arguments." });
});

test("service takes one of three actions", () => {
  for (const action of ["start", "status", "stop"] as const) {
    expect(parse(["service", action])).toEqual({ name: "service", action });
  }
  for (const args of [["service"], ["service", "restart"], ["service", "stop", DUMMY_KEY]]) {
    expect(parse(args)).toEqual({ name: "error", message: "service takes start, status, stop, set disabled true or unset disabled." });
  }
});

test("-- ends the options", () => {
  expect(parse(["run", "--", "-x"])).toEqual({ name: "run", message: "-x" });
  expect(parse(["run", "--", "--help", "--version"])).toEqual({
    name: "run",
    message: "--help --version",
  });
  // Only the first -- is an option.
  expect(parse(["run", "--", "a", "--", "b"])).toEqual({ name: "run", message: "a -- b" });
  expect(parse(["--", "run", "hi"])).toEqual({ name: "run", message: "hi" });
});

test("errors", () => {
  const error = (message: string) => ({ name: "error" as const, message });
  expect(parse(["--"])).toEqual(error("No command."));
  for (const args of [["ask", "hi"], ["RUN", "hi"], [""], ["run hi"]]) {
    expect(parse(args)).toEqual(error("Unknown command."));
  }
  for (const args of [["--nope"], ["run", "-x"], ["-hv"], ["--version=1"], ["--HELP"]]) {
    expect(parse(args)).toEqual(error("Unknown option."));
  }
  for (const args of [["run"], ["run", "--"], ["run", ""], ["run", " ", "\t\n"]]) {
    expect(parse(args)).toEqual(error("No message."));
  }
});

test("an error never quotes a key or control characters", () => {
  const hostile = `${DUMMY_KEY}\x1b[2J`;
  for (const args of [[hostile], [`--${hostile}`], [`--api-key=${hostile}`], ["run", `-${hostile}`]]) {
    const result = parse(args);
    expect(result.name).toBe("error");
    expect(JSON.stringify(result)).not.toContain(DUMMY_KEY);
    expect(JSON.stringify(result)).not.toContain("u001b");
  }
});

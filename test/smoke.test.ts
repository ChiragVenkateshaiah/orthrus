import { expect, test } from "bun:test";
import { name } from "../src/index";

test("the package loads", () => {
  expect(name).toBe("orthrus");
});

import { describe, expect, it } from "vitest";
import { splitStatements } from "@/lib/migrate";

describe("migrate", () => {
  it("splits statements, ignoring ; in -- comments and strings", () => {
    const sql = "-- header; still a comment\nCREATE TABLE a (x String) ENGINE = Log; -- trailing; comment\nINSERT INTO a VALUES ('a;b'' -- c');\n";
    expect(splitStatements(sql)).toEqual(["CREATE TABLE a (x String) ENGINE = Log", "INSERT INTO a VALUES ('a;b'' -- c')"]);
  });
});

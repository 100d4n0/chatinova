import { describe, expect, it } from "vitest";
import { mysqlAffectedRows } from "./otp";

describe("MySQL update metadata", () => {
  it("reads affectedRows from the mysql2 result tuple", () => {
    expect(mysqlAffectedRows([{ affectedRows: 1 }, []])).toBe(1);
  });

  it("accepts direct driver metadata and safely rejects unknown shapes", () => {
    expect(mysqlAffectedRows({ affectedRows: 0 })).toBe(0);
    expect(mysqlAffectedRows({ rowsAffected: 2 })).toBe(2);
    expect(mysqlAffectedRows(null)).toBe(0);
  });
});

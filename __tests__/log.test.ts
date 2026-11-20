import { logError } from "@/lib/log";

describe("SEC-15: logError never leaks error content", () => {
  let spy: jest.SpyInstance;
  beforeEach(() => (spy = jest.spyOn(console, "error").mockImplementation(() => {})));
  afterEach(() => spy.mockRestore());
  const output = () => spy.mock.calls.map((c) => c.map(String).join(" ")).join("\n");

  it("SEC-15: logs only label, error name and pg code", () => {
    const e = Object.assign(new Error("secret message with Key (title)=(Holiday)"), {
      name: "DatabaseError",
      code: "23505",
      detail: "Key (title_enc)=(\xdeadbeef) already exists.",
      stack: "STACK-MARKER",
      where: "WHERE-MARKER",
      parameters: ["PARAM-MARKER"],
    });
    logError("GET /api/pictures", e);
    expect(spy).toHaveBeenCalledTimes(1);
    const out = output();
    expect(JSON.parse(spy.mock.calls[0][0])).toEqual({ level: "error", where: "GET /api/pictures", name: "DatabaseError", code: "23505" });
    for (const s of ["secret message", "Holiday", "deadbeef", "STACK-MARKER", "WHERE-MARKER", "PARAM-MARKER", "already exists"]) {
      expect(out).not.toContain(s);
    }
  });

  it("SEC-15: a plain Error logs its name but not its message", () => {
    logError("x", new Error("DATABASE_URL=postgres://user:pw@host/db"));
    const out = output();
    expect(out).toContain("Error");
    expect(out).not.toContain("postgres://");
    expect(out).not.toContain("pw@host");
  });

  it("SEC-15: non-Error values (string, null, undefined) never leak content", () => {
    logError("a", "plaintext secret string");
    logError("b", null);
    logError("c", undefined);
    expect(output()).not.toContain("plaintext secret string");
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it("SEC-15: a non-string code is ignored", () => {
    logError("a", { name: "X", code: { leak: "oops" } });
    expect(output()).not.toContain("oops");
  });
});

import { formatAdded, labelFor } from "@/components/gallery-grid";

describe("US-9: picture labels", () => {
  it("US-9: formats the date in UTC to the second", () => {
    expect(formatAdded("2026-11-14T10:32:05.123Z")).toBe("14 Nov 2026, 10:32:05 UTC");
  });

  it("US-9: an invalid date gives no date text", () => {
    expect(formatAdded("nope")).toBe("");
    expect(labelFor({ title: "", createdAt: "nope" }, 1)).toBe("Untitled picture, number 1");
  });

  it("US-9: untitled pictures added at different seconds get different names", () => {
    const a = labelFor({ title: "", createdAt: "2026-11-14T10:32:05.000Z" }, 1);
    const b = labelFor({ title: "", createdAt: "2026-11-14T10:32:06.000Z" }, 2);
    expect(a).toBe("Untitled picture, added 14 Nov 2026, 10:32:05 UTC, number 1");
    expect(a).not.toBe(b);
  });

  it("US-9: pictures added within the same second still get different names", () => {
    const t = "2026-11-14T10:32:05.000Z";
    expect(labelFor({ title: "", createdAt: t }, 1)).not.toBe(labelFor({ title: "", createdAt: t }, 2));
  });

  it("US-9: a titled picture keeps its title in the name", () => {
    expect(labelFor({ title: "Beach", createdAt: "2026-11-14T10:32:05.000Z" }, 3)).toBe("Beach, added 14 Nov 2026, 10:32:05 UTC, number 3");
  });
});

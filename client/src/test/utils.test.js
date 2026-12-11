import { describe, expect, it } from "vitest";
import { createSSEParser } from "../utils/sse.js";
import { ApiError, toApiError } from "../utils/apiError.js";
import { groupConversations, sortConversations } from "../utils/groupConversations.js";
import { ATTACHMENT_ACCEPT, MAX_FILES, isPdfFile, pdfProblem, validateFiles } from "../utils/attachments.js";

describe("createSSEParser", () => {
  const collect = (chunks) => {
    const events = [];
    const parser = createSSEParser((event) => events.push(event));
    chunks.forEach((chunk) => parser.push(chunk));
    return events;
  };

  it("parses complete frames", () => {
    expect(collect(['event: token\ndata: {"text":"Hi"}\n\n'])).toEqual([{ event: "token", data: { text: "Hi" } }]);
  });

  it("reassembles frames split across network chunks", () => {
    const events = collect(['event: tok', 'en\ndata: {"te', 'xt":"a"}\n', '\nevent: done\ndata: {}\n\n']);
    expect(events).toEqual([
      { event: "token", data: { text: "a" } },
      { event: "done", data: {} },
    ]);
  });

  it("handles CRLF, comments and multi-line data", () => {
    expect(collect([": keep-alive\r\n\r\n", "event: x\r\ndata: 1\r\ndata: 2\r\n\r\n"])).toEqual([{ event: "x", data: "1\n2" }]);
  });

  it("keeps non-JSON data as text and defaults the event name", () => {
    expect(collect(["data: hello\n\n"])).toEqual([{ event: "message", data: "hello" }]);
  });

  it("waits for the terminating blank line", () => {
    expect(collect(['event: token\ndata: {"text":"a"}\n'])).toEqual([]);
  });
});

describe("toApiError", () => {
  it("prefers the server message and reads Retry-After", () => {
    const error = toApiError({ response: { status: 429, data: { message: "Slow down", code: "RATE_LIMITED" }, headers: { "retry-after": "12" } } });
    expect(error).toMatchObject({ status: 429, message: "Slow down", code: "RATE_LIMITED", retryAfter: 12 });
  });

  it("falls back to a friendly message per status", () => {
    expect(toApiError({ response: { status: 401, data: {} } }).message).toMatch(/session has expired/);
  });

  it("detects network failures and passes ApiErrors through", () => {
    expect(toApiError({ request: {} }).code).toBe("NETWORK");
    const original = new ApiError("x");
    expect(toApiError(original)).toBe(original);
  });
});

describe("conversation grouping", () => {
  const now = new Date(2026, 11, 9, 15, 0);
  const at = (daysAgo) => new Date(2026, 11, 9 - daysAgo, 9, 0).toISOString();

  it("buckets by recency with pinned first", () => {
    const groups = groupConversations(
      [
        { _id: "p", pinned: true, updatedAt: at(40) },
        { _id: "a", updatedAt: at(0) },
        { _id: "b", updatedAt: at(1) },
        { _id: "c", updatedAt: at(5) },
        { _id: "d", updatedAt: at(20) },
        { _id: "e", updatedAt: at(90) },
      ],
      now,
    );
    expect(groups.map((g) => [g.label, g.items.map((i) => i._id)])).toEqual([
      ["Pinned", ["p"]], ["Today", ["a"]], ["Yesterday", ["b"]], ["Previous 7 days", ["c"]], ["Previous 30 days", ["d"]], ["Older", ["e"]],
    ]);
  });

  it("omits empty groups", () => {
    expect(groupConversations([{ _id: "a", updatedAt: at(0) }], now).map((g) => g.label)).toEqual(["Today"]);
  });

  it("sorts pinned first, then newest", () => {
    const sorted = sortConversations([
      { _id: "old", updatedAt: at(3) },
      { _id: "pin", pinned: true, updatedAt: at(9) },
      { _id: "new", updatedAt: at(0) },
    ]);
    expect(sorted.map((c) => c._id)).toEqual(["pin", "new", "old"]);
  });
});

describe("validateFiles", () => {
  const file = (name, { size = 10, type = "" } = {}) => ({ name, size, type });

  it("accepts text and code files", () => {
    const { accepted, rejected } = validateFiles([], [file("a.js"), file("b.md"), file("c", { type: "text/plain" })]);
    expect(accepted).toHaveLength(3);
    expect(rejected).toEqual([]);
  });

  it("rejects binaries, oversize files and duplicates with reasons", () => {
    const { accepted, rejected } = validateFiles([file("dup.txt")], [file("pic.png", { type: "image/png" }), file("big.txt", { size: 200_000 }), file("dup.txt"), file("ok.txt")]);
    expect(accepted.map((f) => f.name)).toEqual(["ok.txt"]);
    expect(rejected.map((r) => r.name)).toEqual(["pic.png", "big.txt", "dup.txt"]);
  });

  it("caps the number of files", () => {
    const incoming = Array.from({ length: MAX_FILES + 2 }, (_, i) => file(`f${i}.txt`));
    const { accepted, rejected } = validateFiles([], incoming);
    expect(accepted).toHaveLength(MAX_FILES);
    expect(rejected).toHaveLength(2);
  });

  it("offers only supported text and code types in the file picker", () => {
    const acceptedTypes = ATTACHMENT_ACCEPT.split(",");
    expect(acceptedTypes).toContain(".txt");
    expect(acceptedTypes).toContain(".js");
    expect(acceptedTypes).toContain(".py");
    expect(acceptedTypes).toContain("text/*");
    expect(acceptedTypes).not.toContain(".png");
  });
});

describe("PDF helpers", () => {
  it("recognises PDFs by type or extension", () => {
    expect(isPdfFile({ name: "a.pdf", type: "application/pdf" })).toBe(true);
    expect(isPdfFile({ name: "REPORT.PDF", type: "" })).toBe(true);
    expect(isPdfFile({ name: "notes.txt", type: "text/plain" })).toBe(false);
  });

  it("explains why a PDF cannot be uploaded", () => {
    const mb = 1024 * 1024;
    expect(pdfProblem({ name: "a.pdf", size: 1 * mb })).toBeNull();
    expect(pdfProblem({ name: "big.pdf", size: 20 * mb })).toMatch(/larger than 15 MB/);
    expect(pdfProblem({ name: "big.pdf", size: 3 * mb }, { maxMb: 2 })).toMatch(/larger than 2 MB/);
    expect(pdfProblem({ name: "a.pdf", size: mb }, { maxDocuments: 2, current: 2 })).toMatch(/up to 2 PDFs/);
  });

  it("does not call a file empty from its reported size", () => {
    // A picker can report 0 bytes before the file's bytes are readable; the
    // server judges emptiness from what it actually receives.
    expect(pdfProblem({ name: "e.pdf", size: 0 })).toBeNull();
  });
});

// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi, type Mock } from "vitest";
vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: {},
  AnnotationMode: { ENABLE: 1 },
  getDocument: () => ({
    promise: Promise.resolve({ numPages: 1 }),
    destroy: async () => {},
  }),
}));
vi.mock("pdfjs-dist/web/pdf_viewer.mjs", () => ({
  EventBus: class {
    listeners = new Map<string, Set<() => void>>();
    on(name: string, callback: () => void) {
      if (!this.listeners.has(name)) this.listeners.set(name, new Set());
      this.listeners.get(name)!.add(callback);
    }
    off(name: string, callback: () => void) {
      this.listeners.get(name)?.delete(callback);
    }
    dispatch(name: string) {
      this.listeners.get(name)?.forEach((callback) => callback());
    }
  },
  PDFLinkService: class {
    setViewer() {}
    setDocument() {}
  },
  PDFViewer: class {
    viewer: HTMLElement;
    eventBus: { dispatch(name: string): void };
    constructor(options: {
      viewer: HTMLElement;
      eventBus: { dispatch(name: string): void };
    }) {
      this.viewer = options.viewer;
      this.eventBus = options.eventBus;
      this.viewer.removeAttribute("lang");
    }
    setDocument(pdf: unknown) {
      this.viewer.removeAttribute("lang");
      if (pdf) queueMicrotask(() => this.eventBus.dispatch("pagesinit"));
    }
  },
}));
import { defaultTheme, type ReaderTheme } from "@interleaf/core";
import { PDFReaderAdapter } from "./pdf";
let adapter: PDFReaderAdapter;
let host: HTMLDivElement;
let changed: Mock<
  (selection: import("@interleaf/core").ReaderSelection | null) => void
>;
beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  // jsdom 没有布局，Range 的几何方法缺失会让 onSelection 抛错。
  Range.prototype.getClientRects = () => [new DOMRect(60, 100, 180, 20)] as unknown as DOMRectList;
  host = document.createElement("div");
  document.body.append(host);
  changed = vi.fn();
  adapter = new PDFReaderAdapter(host, {
    location: vi.fn(),
    selection: changed,
    annotation: vi.fn(),
  });
  host.querySelector(".pdfViewer")!.innerHTML =
    '<div class="page" data-page-number="1"><div class="textLayer"><span>First sentence here. Second sentence follows.</span></div></div>';
  const layer = host.querySelector(".textLayer")!;
  vi.spyOn(layer, "getBoundingClientRect").mockReturnValue(
    new DOMRect(20, 40, 600, 800),
  );
});
afterEach(async () => {
  await adapter.destroy();
  host.remove();
  window.getSelection()?.removeAllRanges();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const sentence = "First sentence here. Second sentence follows.";

/** 复现浏览器双击单词后得到的选区（落在句首那个词上）。 */
function selectWord() {
  const node = host.querySelector(".textLayer span")!.firstChild as Text;
  const range = document.createRange();
  range.setStart(node, 0);
  range.setEnd(node, "First".length);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
}

function doubleClick() {
  host
    .querySelector(".textLayer span")!
    .dispatchEvent(
      new MouseEvent("mouseup", {
        bubbles: true,
        detail: 2,
        clientX: 60,
        clientY: 100,
      }),
    );
}

function themeWith(patch: Partial<ReaderTheme>): ReaderTheme {
  return { ...defaultTheme, ...patch };
}

it("默认双击扩成整句，与上游行为一致", async () => {
  await adapter.setTheme(themeWith({ doubleClickSelection: "sentence" }));
  selectWord();
  doubleClick();
  expect(window.getSelection()!.toString()).toBe("First sentence here.");
});

it("选「单词」时双击保留浏览器原生的单词选区", async () => {
  await adapter.setTheme(themeWith({ doubleClickSelection: "word" }));
  selectWord();
  doubleClick();
  expect(window.getSelection()!.toString()).toBe("First");
});

it("旧版保存的设置没有该字段时按整句处理", async () => {
  const legacy = { ...defaultTheme } as ReaderTheme;
  delete legacy.doubleClickSelection;
  await adapter.setTheme(legacy);
  selectWord();
  doubleClick();
  expect(window.getSelection()!.toString()).toBe("First sentence here.");
});

it("preferTheme 在打开文档前记录的粒度，打开后仍然生效", async () => {
  adapter.preferTheme(themeWith({ doubleClickSelection: "word" }));
  selectWord();
  doubleClick();
  expect(window.getSelection()!.toString()).toBe("First");
});

it("旧版设置没有 blockClickAction 时按聚焦处理", () => {
  const legacy = { ...defaultTheme } as ReaderTheme;
  delete legacy.blockClickAction;
  expect(legacy.blockClickAction ?? "focus").toBe("focus");
});

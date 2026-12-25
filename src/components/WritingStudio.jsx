import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useEditor, EditorContent, BubbleMenu } from "@tiptap/react";
import { writingStudioExtensions } from "../logic/tiptapExtensions.js";
import "@fontsource/lora/400.css";
import "@fontsource/lora/700.css";
import "@fontsource/crimson-text/400.css";
import "@fontsource/crimson-text/600.css";
import "@fontsource/roboto/400.css";
import "@fontsource/roboto/700.css";
import "@fontsource/libre-baskerville/400.css";
import "@fontsource/libre-baskerville/700.css";
import "@fontsource/patrick-hand/400.css";
import "@fontsource/dancing-script/400.css";
import "@fontsource/dancing-script/600.css";
import "@fontsource/caveat/400.css";
import "@fontsource/caveat/600.css";
import "@fontsource/vazirmatn/400.css";
import "@fontsource/vazirmatn/500.css";
import "@fontsource/vazirmatn/600.css";
import "@fontsource/vazirmatn/700.css";
import {
  AlignCenter, AlignLeft, AlignRight, ArrowLeft, Bold, BookOpenText, Check,
  Download, Feather, FileDown, FilePlus2, FileText, Folder, FolderPlus, Heading1, Heading2,
  ImagePlus, Italic, List, ListOrdered, Maximize2, Minimize2, Minus, MoreHorizontal,
  PanelLeftClose, PanelLeftOpen, Plus, Quote, Redo2, Strikethrough, Underline, Undo2,
  Heading3, Highlighter, Eraser, Link2, Table2, IndentIncrease, IndentDecrease, AlignJustify, ListTodo,
  Upload, Video, Volume2, X, FolderOpen, HardDriveDownload, RefreshCw
} from "lucide-react";
import { writingDb, ensureWritingStarter } from "../logic/writingDb.js";
import { notifySyncChange } from "../logic/syncChangeNotifier.js";
import {
  chooseLocalBackupDirectory, getLocalBackupDirectory, getLocalBackupStatusSnapshot,
  requestLocalBackupPermission, writeLocalBackup, startLocalBackupSync,
  LOCAL_BACKUP_STATUS_EVENT
} from "../logic/localSyncBackup.js";
import "./WritingStudio.css";

const stamp = () => Date.now();
const FONT_OPTIONS = [
  { label: "Classic Serif", value: '"Lora", Georgia, serif', sample: "A quiet evening by the window." },
  { label: "Times Style", value: '"Crimson Text", "Times New Roman", serif', sample: "A quiet evening by the window." },
  { label: "Modern", value: '"Roboto", Arial, sans-serif', sample: "A quiet evening by the window." },
  { label: "Cosy Book", value: '"Libre Baskerville", Georgia, serif', sample: "A quiet evening by the window." },
  { label: "Print Handwriting", value: '"Patrick Hand", cursive', sample: "A quiet evening by the window." },
  { label: "Cursive Handwriting", value: '"Dancing Script", cursive', sample: "A quiet evening by the window." },
  { label: "Script Handwriting", value: '"Caveat", cursive', sample: "A quiet evening by the window." },
  { label: "B Mitra", value: '"B Mitra", serif', sample: "یک عصر آرام کنار پنجره" },
  { label: "B Nazanin", value: '"B Nazanin", serif', sample: "یک عصر آرام کنار پنجره" }
];
const DEFAULT_FONT = FONT_OPTIONS[0].value;
const LINE_SPACING_OPTIONS = [
  { label: "Compact", value: 1.45, paragraphGap: "0.45em" },
  { label: "Normal", value: 1.7, paragraphGap: "0.7em" },
  { label: "Relaxed", value: 1.9, paragraphGap: "0.9em" },
  { label: "Spacious", value: 2.1, paragraphGap: "1.1em" },
  { label: "Double", value: 2.4, paragraphGap: "1.3em" }
];
const PAGE_WIDTH_OPTIONS = [
  { label: "Narrow", value: 620 },
  { label: "Comfortable", value: 720 },
  { label: "Standard", value: 820 },
  { label: "Wide", value: 940 },
  { label: "Extra wide", value: 1080 }
];
const PREFERENCES_KEY = "lexio-writing-studio-preferences";
const WORKSPACE_KEY = "writing-studio-last-workspace";
const THEME_KEY = "writing-studio-theme";

function readThemePreference() {
  try { return localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light"; }
  catch { return "light"; }
}

function writeThemePreference(value) {
  try { localStorage.setItem(THEME_KEY, value); } catch { /* Theme remains available for this session. */ }
}

function readWritingWorkspace() {
  try {
    const saved = JSON.parse(localStorage.getItem(WORKSPACE_KEY) || "null");
    return saved && typeof saved === "object" ? saved : null;
  } catch {
    return null;
  }
}

function writeWritingWorkspace(projectId, pageId) {
  try {
    localStorage.setItem(WORKSPACE_KEY, JSON.stringify({ projectId: projectId ?? null, pageId: pageId ?? null }));
  } catch {
    // The workspace remains usable when browser storage is unavailable.
  }
}

function readWritingPreferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFERENCES_KEY) || "{}");
    return {
      toolbarOpen: typeof saved.toolbarOpen === "boolean" ? saved.toolbarOpen : true,
      showWordCount: typeof saved.showWordCount === "boolean" ? saved.showWordCount : true
    };
  } catch {
    return { toolbarOpen: true, showWordCount: true };
  }
}

function updateWritingPreference(key, value) {
  try {
    const current = readWritingPreferences();
    localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ ...current, [key]: value }));
  } catch {
    // The editor still works when browser storage is unavailable.
  }
}

function normalizeFontFamily(value) {
  const family = String(value || "").trim().toLowerCase();
  if (family.includes("b mitra")) return FONT_OPTIONS[7].value;
  if (family.includes("b nazanin")) return FONT_OPTIONS[8].value;
  if (!family || family === "serif" || family.includes("lexio serif") || family.includes("lora")) return FONT_OPTIONS[0].value;
  if (family.includes("times new roman") || family.includes("lexio times") || family.includes("crimson")) return FONT_OPTIONS[1].value;
  if (family.includes("system-ui") || family.includes("arial") || family.includes("verdana") || family.includes("helvetica") || family.includes("sans-serif") || family.includes("lexio modern") || family.includes("roboto")) return FONT_OPTIONS[2].value;
  if (family.includes("palatino") || family.includes("book antiqu") || family.includes("georgia") || family.includes("libre baskerville") || family.includes("lexio cosy")) return FONT_OPTIONS[3].value;
  if (family.includes("segoe print") || family.includes("lexio print") || family.includes("patrick hand")) return FONT_OPTIONS[4].value;
  if (family.includes("segoe script") || family.includes("lexio script") || family.includes("caveat")) return FONT_OPTIONS[6].value;
  if (family.includes("life is strange") || family.includes("dancing script") || family.includes("comic sans") || family.includes("bradley hand") || family.includes("lexio cursive") || family.includes("brush script")) return FONT_OPTIONS[5].value;
  return DEFAULT_FONT;
}

function safeTitle(value, fallback = "Untitled page") {
  return value?.trim() || fallback;
}

function safeFilename(value, fallback = "Untitled") {
  const result = String(value || fallback)
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, "-")
    .replace(/[. ]+$/g, "")
    .trim()
    .slice(0, 100);
  return result || fallback;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getWordCount(value) {
  const text = String(value || "").trim();
  return text ? (text.match(/\S+/g) || []).length : 0;
}

function textToHtml(text) {
  return String(text || "")
    .split(/\n{2,}/)
    .map((paragraph) => "<p>" + escapeHtml(paragraph).replace(/\n/g, "<br>") + "</p>")
    .join("");
}

function documentHtml(title, body, fontFamily = DEFAULT_FONT, fontSize = 18, layout = {}) {
  const paperSize = ["A4", "Letter", "A5"].includes(layout.paperSize) ? layout.paperSize : "A4";
  const pageMargins = [36, 48, 72, 96].includes(Number(layout.pageMargins)) ? Number(layout.pageMargins) : 72;
  const lineSpacing = Number(layout.lineSpacing) || 1.7;
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="ProgId" content="Word.Document"><title>' +
    escapeHtml(title) +
    '</title><style>@page{size:' + paperSize + ';margin:' + pageMargins + 'px}body{font-family:' + fontFamily + ';font-size:' + Number(fontSize || 18) +
    'pt;line-height:' + lineSpacing + ';max-width:760px;margin:0 auto;padding:0;color:#171717}' +
    'img,video{max-width:100%;height:auto}audio{max-width:100%}' +
    'blockquote{border-left:3px solid #aaa;padding-left:1rem;color:#555;margin-left:0}' +
    'h1,h2,h3{line-height:1.3}table{border-collapse:collapse}td,th{border:1px solid #aaa;padding:6px}</style></head><body>' +
    "<h1>" + escapeHtml(title) + "</h1>" + body + "</body></html>";
}

function dataUrlToBytes(dataUrl) {
  const match = /^data:([^;,]+)?(;base64)?,([\s\S]*)$/i.exec(String(dataUrl || ""));
  if (!match) return null;
  const mimeType = match[1] || "application/octet-stream";
  try {
    if (match[2]) {
      const binary = atob(match[3]);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
      return { mimeType, bytes };
    }
    return { mimeType, bytes: new TextEncoder().encode(decodeURIComponent(match[3])) };
  } catch {
    return null;
  }
}

function extensionForMime(mimeType) {
  const known = {
    "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp",
    "image/svg+xml": "svg", "image/avif": "avif", "audio/mpeg": "mp3", "audio/wav": "wav",
    "audio/ogg": "ogg", "audio/webm": "webm", "audio/mp4": "m4a", "video/mp4": "mp4",
    "video/webm": "webm", "video/ogg": "ogv", "application/pdf": "pdf",
    "text/plain": "txt", "text/csv": "csv", "application/zip": "zip"
  };
  return known[String(mimeType || "").split(";")[0].toLowerCase()] || "bin";
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) {
    crc = CRC_TABLE[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const day = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time, day };
}

function makeZip(files) {
  const encoder = new TextEncoder();
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;
  let centralSize = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.path);
    const bytes = file.bytes || encoder.encode(file.content || "");
    const checksum = crc32(bytes);
    const dateTime = dosDateTime(file.date ? new Date(file.date) : new Date());

    const local = new Uint8Array(30 + nameBytes.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, 0, true);
    localView.setUint16(10, dateTime.time, true);
    localView.setUint16(12, dateTime.day, true);
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, bytes.length, true);
    localView.setUint32(22, bytes.length, true);
    localView.setUint16(26, nameBytes.length, true);
    localView.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    localChunks.push(local, bytes);

    const central = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint16(12, dateTime.time, true);
    centralView.setUint16(14, dateTime.day, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, bytes.length, true);
    centralView.setUint32(24, bytes.length, true);
    centralView.setUint16(28, nameBytes.length, true);
    centralView.setUint16(30, 0, true);
    centralView.setUint16(32, 0, true);
    centralView.setUint16(34, 0, true);
    centralView.setUint16(36, 0, true);
    centralView.setUint32(38, file.isDirectory ? 0x10 : 0, true);
    centralView.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralChunks.push(central);
    centralSize += central.length;
    offset += local.length + bytes.length;
  }

  const centralOffset = offset;
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(4, 0, true);
  endView.setUint16(6, 0, true);
  endView.setUint16(8, files.length, true);
  endView.setUint16(10, files.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, centralOffset, true);
  endView.setUint16(20, 0, true);
  return new Blob([...localChunks, ...centralChunks, end], { type: "application/zip" });
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function rewriteEmbeddedMedia(html, archiveFolder, pageId, pageTitle, archiveFiles) {
  const parsed = new DOMParser().parseFromString(html || "", "text/html");
  const seen = new Map();
  let number = 0;
  const nodes = parsed.body.querySelectorAll("[src], a[href]");

  nodes.forEach((node) => {
    const attribute = node.hasAttribute("src") ? "src" : "href";
    const source = node.getAttribute(attribute) || "";
    if (!source.startsWith("data:")) return;
    if (seen.has(source)) {
      node.setAttribute(attribute, seen.get(source));
      return;
    }
    const result = dataUrlToBytes(source);
    if (!result) return;
    number += 1;
    const name = safeFilename(pageTitle, "Page") + "-" + pageId + "-media-" + number + "." + extensionForMime(result.mimeType);
    const relative = "media/" + name;
    archiveFiles.push({ path: archiveFolder + "/" + relative, bytes: result.bytes });
    seen.set(source, relative);
    node.setAttribute(attribute, relative);
  });

  return parsed.body.innerHTML;
}

export default function WritingStudio() {
  const [themeMode, setThemeMode] = useState(readThemePreference);
  const [projects, setProjects] = useState([]);
  const [pages, setPages] = useState([]);
  const [activeProjectId, setActiveProjectId] = useState(null);
  const [activePageId, setActivePageId] = useState(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [rightSidebarOpen, setRightSidebarOpen] = useState(false);
  const [toolbarOpen, setToolbarOpen] = useState(() => readWritingPreferences().toolbarOpen);
  const [showWordCount, setShowWordCount] = useState(() => readWritingPreferences().showWordCount);
  const [saveState, setSaveState] = useState("Saved");
  const [fontFamily, setFontFamily] = useState(DEFAULT_FONT);
  const [fontSize, setFontSize] = useState(18);
  const [fontMenuOpen, setFontMenuOpen] = useState(false);
  const fontPickerTriggerRef = useRef(null);
  const [fontMenuPosition, setFontMenuPosition] = useState(null);
  const [lineSpacing, setLineSpacing] = useState(1.7);
  const [pageWidth, setPageWidth] = useState(820);
  const [paperSize, setPaperSize] = useState("A4");
  const [pageMargins, setPageMargins] = useState(72);
  const [showPageGuides, setShowPageGuides] = useState(true);
  const [wordCount, setWordCount] = useState(0);
  const [characterCount, setCharacterCount] = useState(0);
  const [chromeVisible, setChromeVisible] = useState(true);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [itemMenu, setItemMenu] = useState(null);
  const [contextMenu, setContextMenu] = useState(null);
  const [modal, setModal] = useState(null);
  const [importError, setImportError] = useState("");
  const [syncStatus, setSyncStatus] = useState("checking");
  const [syncDirectoryName, setSyncDirectoryName] = useState("");
  const [syncLastUpdated, setSyncLastUpdated] = useState(null);
  const [syncError, setSyncError] = useState("");
  const editorRef = useRef(null);
  const titleRef = useRef(null);
  const imageInputRef = useRef(null);
  const mediaInputRef = useRef(null);
  const importInputRef = useRef(null);
  const saveTimer = useRef(null);
  const chromeTimer = useRef(null);
  const lastLoadedPage = useRef(null);
  const workspaceRestored = useRef(false);
  const savedSelection = useRef(null);
  const modalInputRef = useRef(null);
  const rootRef = useRef(null);
  const fontFamilyRef = useRef(DEFAULT_FONT);
  const fontSizeRef = useRef(18);
  const lineSpacingRef = useRef(1.7);
  const pageWidthRef = useRef(820);
  const paperSizeRef = useRef("A4");
  const pageMarginsRef = useRef(72);
  const showPageGuidesRef = useRef(true);
  const savedEditorSelection = useRef(null);
  const [fullScreen, setFullScreenState] = useState(false);
  const dark = themeMode === "dark";
  const editor = useEditor({
    extensions: writingStudioExtensions,
    content: "",
    editorProps: { attributes: { class: "writing-studio-editor", dir: "auto", role: "textbox", "aria-label": "Write your page", "aria-multiline": "true" } }
  });

  useEffect(() => {
    if (!editor) return undefined;
    editorRef.current = editor.view.dom;
    return () => { editorRef.current = null; };
  }, [editor]);

  const refresh = useCallback(async (preferredPageId, preferredProjectId, initial = false) => {
    await ensureWritingStarter();
    const [nextProjects, nextPages] = await Promise.all([
      writingDb.projects.orderBy("updatedAt").reverse().toArray(),
      writingDb.pages.orderBy("updatedAt").reverse().toArray()
    ]);
    const liveProjects = nextProjects.filter((project) => !project.deletedAt);
    const livePages = nextPages.filter((page) => !page.deletedAt);
    const savedWorkspace = initial ? readWritingWorkspace() : null;
    const savedPage = initial && savedWorkspace?.pageId != null
      ? livePages.find((page) => page.id === savedWorkspace.pageId)
      : null;
    const savedProject = initial && savedWorkspace?.projectId != null
      ? liveProjects.find((project) => project.id === savedWorkspace.projectId)
      : null;

    let projectId;
    if (preferredProjectId !== undefined) projectId = preferredProjectId;
    else if (initial) projectId = savedPage ? (savedPage.projectId || null) : (savedProject?.id ?? null);
    else projectId = activeProjectId;

    const visiblePages = livePages.filter((page) =>
      (projectId ? page.projectId === projectId : !page.projectId));
    let pageId;
    if (preferredPageId !== undefined) pageId = preferredPageId;
    else if (initial) pageId = savedPage && visiblePages.some((page) => page.id === savedPage.id) ? savedPage.id : null;
    else if (activePageId != null && visiblePages.some((page) => page.id === activePageId)) pageId = activePageId;
    else pageId = visiblePages[0]?.id ?? null;

    setProjects(liveProjects);
    setPages(livePages);
    setActiveProjectId(projectId);
    setActivePageId(pageId);
    if (initial) workspaceRestored.current = true;
  }, [activePageId, activeProjectId, editor]);

  useEffect(() => {
    let cancelled = false;
    let stop = null;
    startLocalBackupSync(async () => {
      await refresh(undefined, undefined, true);
    }).then((cleanup) => {
      if (cancelled) cleanup();
      else stop = cleanup;
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  useEffect(() => {
    let active = true;
    const applyStatus = (detail = {}) => {
      if (!active) return;
      setSyncStatus(detail.status || "failed");
      if (detail.directoryName !== undefined) setSyncDirectoryName(detail.directoryName || "");
      if (detail.updatedAt) setSyncLastUpdated(new Date(detail.updatedAt));
      if (detail.status === "updating") setSyncError("");
      if (detail.error) setSyncError(detail.error);
    };
    const handleStatus = (event) => applyStatus(event.detail);
    window.addEventListener(LOCAL_BACKUP_STATUS_EVENT, handleStatus);
    getLocalBackupStatusSnapshot().then((snapshot) => {
      if (active) {
        applyStatus(snapshot);
        if (snapshot.lastModified) setSyncLastUpdated(new Date(snapshot.lastModified));
      }
    }).catch((error) => applyStatus({ status: "failed", error: error?.message }));
    return () => {
      active = false;
      window.removeEventListener(LOCAL_BACKUP_STATUS_EVENT, handleStatus);
    };
  }, []);

  const chooseSyncFolder = async () => {
    try {
      setSyncError("");
      await chooseLocalBackupDirectory();
    } catch (error) {
      if (error?.name !== "AbortError") setSyncError(error?.message || "Could not select the folder.");
    }
  };

  const reconnectSyncFolder = async () => {
    try {
      setSyncError("");
      const handle = await getLocalBackupDirectory();
      if (!handle || !(await requestLocalBackupPermission(handle))) {
        setSyncStatus("permission-required");
        return;
      }
      await writeLocalBackup(handle);
    } catch (error) {
      setSyncError(error?.message || "Could not access the sync folder.");
      setSyncStatus("failed");
    }
  };

  useEffect(() => {
    if (!workspaceRestored.current) return;
    writeWritingWorkspace(activeProjectId, activePageId);
  }, [activeProjectId, activePageId]);

  const activeProject = projects.find((project) => project.id === activeProjectId) || null;
  const activePage = pages.find((page) => page.id === activePageId) || null;
  const visiblePages = useMemo(
    () => pages.filter((page) => activeProjectId
      ? page.projectId === activeProjectId
      : !page.projectId),
    [pages, activeProjectId]
  );

  useEffect(() => {
    if (!editor) return;
    if (!activePage) {
      lastLoadedPage.current = null;
      if (titleRef.current) titleRef.current.value = "";
      editor.commands.clearContent(false);
      setWordCount(0);
      setCharacterCount(0);
      return;
    }
    if (lastLoadedPage.current === activePage.id) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    lastLoadedPage.current = activePage.id;
    if (titleRef.current) titleRef.current.value = activePage.title || "";
    editor.commands.setContent(activePage.content || "", false);
    const nextFont = normalizeFontFamily(activePage.fontFamily || DEFAULT_FONT);
    const nextSize = Number(activePage.fontSize) || 18;
    const nextSpacing = Number(activePage.lineSpacing) || 1.7;
    const nextWidth = Number(activePage.pageWidth) || 820;
    const nextPaperSize = ["A4", "Letter", "A5"].includes(activePage.paperSize) ? activePage.paperSize : "A4";
    const nextMargins = [36, 48, 72, 96].includes(Number(activePage.pageMargins)) ? Number(activePage.pageMargins) : 72;
    const nextPageGuides = activePage.showPageGuides !== false;
    setFontFamily(nextFont);
    setFontSize(nextSize);
    setLineSpacing(nextSpacing);
    setPageWidth(nextWidth);
    setPaperSize(nextPaperSize);
    setPageMargins(nextMargins);
    setShowPageGuides(nextPageGuides);
    fontFamilyRef.current = nextFont;
    fontSizeRef.current = nextSize;
    lineSpacingRef.current = nextSpacing;
    pageWidthRef.current = nextWidth;
    paperSizeRef.current = nextPaperSize;
    pageMarginsRef.current = nextMargins;
    showPageGuidesRef.current = nextPageGuides;
    editor.view.dom.style.fontFamily = nextFont + ", Vazirmatn, serif";
    editor.view.dom.style.fontSize = nextSize + "px";
    editor.view.dom.style.lineHeight = String(nextSpacing);
    setWordCount(getWordCount(editor.getText()));
    setCharacterCount(editor.getText().length);
    setSaveState("Saved");
  }, [activePage, editor]);

  useEffect(() => {
    const app = document.querySelector(".app");
    if (app) app.classList.toggle("writing-chrome-hidden", !chromeVisible);
    return () => { if (app) app.classList.remove("writing-chrome-hidden"); };
  }, [chromeVisible]);

  useEffect(() => () => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    if (chromeTimer.current) window.clearTimeout(chromeTimer.current);
  }, []);

  useEffect(() => {
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) setFullScreenState(false);
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    const handleGlobalKey = (event) => {
      if (event.key === "Escape") {
        setContextMenu(null);
        setItemMenu(null);
        setPlusMenuOpen(false);
        if (modal) setModal(null);
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        saveNow();
      }
    };
    window.addEventListener("keydown", handleGlobalKey);
    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      window.removeEventListener("keydown", handleGlobalKey);
    };
  });

  const updateWordCount = useCallback(() => {
    const text = editor?.getText() || "";
    setWordCount(getWordCount(text));
    setCharacterCount(text.length);
  }, [editor]);

  const saveNow = useCallback(async () => {
    const pageId = activePageId;
    if (!pageId) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    const title = safeTitle(titleRef.current?.value);
    const content = editor?.getHTML() || "";
    setSaveState("Saving…");
    try {
      const page = await writingDb.pages.get(pageId);
      if (!page || page.deletedAt) return;
      await writingDb.pages.update(pageId, {
        title, content, fontFamily: fontFamilyRef.current, fontSize: fontSizeRef.current, lineSpacing: lineSpacingRef.current, pageWidth: pageWidthRef.current, paperSize: paperSizeRef.current, pageMargins: pageMarginsRef.current, showPageGuides: showPageGuidesRef.current, updatedAt: stamp()
      });
      notifySyncChange();
      const parentProjectId = page.projectId || activeProjectId;
      if (parentProjectId) await writingDb.projects.update(parentProjectId, { updatedAt: stamp() });
      setSaveState("Saved");
      const [nextProjects, nextPages] = await Promise.all([
        writingDb.projects.orderBy("updatedAt").reverse().toArray(),
        writingDb.pages.orderBy("updatedAt").reverse().toArray()
      ]);
      setProjects(nextProjects.filter((project) => !project.deletedAt));
      setPages(nextPages.filter((item) => !item.deletedAt));
    } catch {
      setSaveState("Couldn't save");
    }
  }, [activePageId, activeProjectId, editor]);

  const scheduleSave = useCallback(() => {
    setSaveState("Unsaved changes");
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => saveNow(), 450);
  }, [saveNow]);

  const revealChrome = useCallback(() => {
    if (chromeTimer.current) window.clearTimeout(chromeTimer.current);
    setChromeVisible(true);
  }, []);

  const hideChromeWhileTyping = useCallback(() => {
    setChromeVisible(false);
    if (chromeTimer.current) window.clearTimeout(chromeTimer.current);
    chromeTimer.current = window.setTimeout(() => setChromeVisible(false), 1000);
  }, []);

  const rememberSelection = useCallback(() => {
    if (editor) {
      const selection = editor.state.selection;
      savedEditorSelection.current = { from: selection.from, to: selection.to };
    }
    const editorElement = editorRef.current;
    const selection = window.getSelection();
    if (!editorElement || !selection || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    if (editorElement.contains(range.commonAncestorContainer)) savedSelection.current = range.cloneRange();
  }, [editor]);

  const restoreSelection = useCallback(() => {
    if (editor && savedEditorSelection.current) {
      const { from, to } = savedEditorSelection.current;
      editor.chain().focus().setTextSelection({ from, to }).run();
      return true;
    }
    const editorElement = editorRef.current;
    const selection = window.getSelection();
    if (!editorElement || !selection) return false;

    // Toolbar clicks can leave a collapsed browser selection behind. Restore the
    // range captured before the toolbar took the pointer interaction.
    const savedRange = savedSelection.current;
    editorElement.focus();
    if (savedRange && editorElement.contains(savedRange.commonAncestorContainer)) {
      selection.removeAllRanges();
      selection.addRange(savedRange.cloneRange());
      return true;
    }

    const currentRange = selection.rangeCount ? selection.getRangeAt(0) : null;
    if (currentRange && editorElement.contains(currentRange.commonAncestorContainer)) {
      savedSelection.current = currentRange.cloneRange();
      return true;
    }
    return false;
  }, [editor]);

  const applyInlineFormat = useCallback((property, value) => {
    if (!editor) return false;
    restoreSelection();
    const chain = editor.chain().focus();
    if (property === "fontFamily") chain.setFontFamily(value).run();
    else if (property === "fontSize") chain.setMark("textStyle", { fontSize: value }).run();
    else if (property === "color") chain.setColor(value).run();
    else return false;
    updateWordCount();
    scheduleSave();
    return true;
  }, [editor, updateWordCount, scheduleSave, restoreSelection]);

  const runCommand = useCallback((command, value = null) => {
    if (!editor) return;
    const chain = editor.chain().focus();
    switch (command) {
      case "bold": chain.toggleBold().run(); break;
      case "italic": chain.toggleItalic().run(); break;
      case "underline": chain.toggleUnderline().run(); break;
      case "strikeThrough": chain.toggleStrike().run(); break;
      case "formatBlock":
        if (String(value).toUpperCase() === "H1") chain.setHeading({ level: 1 }).run();
        else if (String(value).toUpperCase() === "H2") chain.setHeading({ level: 2 }).run();
        else if (String(value).toUpperCase() === "H3") chain.setHeading({ level: 3 }).run();
        else if (String(value).toUpperCase() === "BLOCKQUOTE") chain.toggleBlockquote().run();
        else chain.setParagraph().run();
        break;
      case "insertUnorderedList": chain.toggleBulletList().run(); break;
      case "insertOrderedList": chain.toggleOrderedList().run(); break;
      case "insertTaskList": chain.toggleTaskList().run(); break;
      case "justifyLeft": chain.setTextAlign("left").run(); break;
      case "justifyCenter": chain.setTextAlign("center").run(); break;
      case "justifyRight": chain.setTextAlign("right").run(); break;
      case "justifyFull": chain.setTextAlign("justify").run(); break;
      case "insertHorizontalRule": chain.setHorizontalRule().run(); break;
      case "highlight": chain.toggleHighlight({ color: "#fff2a8" }).run(); break;
      case "clearFormatting": chain.unsetAllMarks().clearNodes().run(); break;
      case "insertTable": chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(); break;
      case "indent": (editor.isActive("heading") ? chain.updateAttributes("heading", { marginLeft: "2em" }) : chain.updateAttributes("paragraph", { marginLeft: "2em" })).run(); break;
      case "outdent": (editor.isActive("heading") ? chain.updateAttributes("heading", { marginLeft: null }) : chain.updateAttributes("paragraph", { marginLeft: null })).run(); break;
      case "undo": chain.undo().run(); break;
      case "redo": chain.redo().run(); break;
      default: return;
    }
    updateWordCount();
    scheduleSave();
    revealChrome();
  }, [editor, updateWordCount, scheduleSave, revealChrome]);

  const insertLink = useCallback(() => {
    if (!editor) return;
    const current = editor.getAttributes("link").href || "";
    const url = window.prompt("Enter a web address for the selected text:", current);
    if (url === null) return;
    if (!url.trim()) editor.chain().focus().extendMarkRange("link").unsetLink().run();
    else {
      const normalized = /^https?:\/\//i.test(url.trim()) ? url.trim() : "https://" + url.trim();
      editor.chain().focus().extendMarkRange("link").setLink({ href: normalized }).run();
    }
    scheduleSave();
    revealChrome();
  }, [editor, scheduleSave, revealChrome]);

  const createProject = async (name) => {
    if (!name.trim()) return;
    await saveNow();
    const now = stamp();
    const id = await writingDb.projects.add({ name: name.trim(), createdAt: now, updatedAt: now });
    notifySyncChange();
    setModal(null);
    setActiveProjectId(id);
    setActivePageId(null);
    lastLoadedPage.current = null;
    await refresh(null, id);
    revealChrome();
  };

  const renameProject = async (projectId, name) => {
    if (!name.trim()) return;
    await writingDb.projects.update(projectId, { name: name.trim(), updatedAt: stamp() });
    notifySyncChange();
    setModal(null);
    setProjects((items) => items.map((item) => item.id === projectId ? { ...item, name: name.trim() } : item));
  };

  const createPage = async (projectId = activeProjectId, title = "Untitled page", content = "") => {
    await saveNow();
    const now = stamp();
    const project = projects.find((item) => item.id === projectId);
    const id = await writingDb.pages.add({
      projectId: projectId || null,
      projectSyncId: project?.syncId,
      title: safeTitle(title),
      content,
      fontFamily: fontFamilyRef.current,
      fontSize: fontSizeRef.current,
      lineSpacing: lineSpacingRef.current,
      pageWidth: pageWidthRef.current,
      paperSize: paperSizeRef.current,
      pageMargins: pageMarginsRef.current,
      showPageGuides: showPageGuidesRef.current,
      createdAt: now,
      updatedAt: now
    });
    notifySyncChange();
    setPlusMenuOpen(false);
    setItemMenu(null);
    lastLoadedPage.current = null;
    await refresh(id, projectId || null);
    window.setTimeout(() => titleRef.current?.focus(), 50);
  };

  const renamePage = async (pageId, title) => {
    if (!title.trim()) return;
    await writingDb.pages.update(pageId, { title: title.trim(), updatedAt: stamp() });
    notifySyncChange();
    setPages((items) => items.map((item) => item.id === pageId ? { ...item, title: title.trim() } : item));
    if (pageId === activePageId && titleRef.current) titleRef.current.value = title.trim();
    setModal(null);
  };

  const deletePage = async (page) => {
    if (!page) return;
    const deletedAt = stamp();
    await writingDb.pages.update(page.id, { deletedAt, updatedAt: deletedAt });
    notifySyncChange();
    setModal(null);
    setItemMenu(null);
    const next = visiblePages.find((item) => item.id !== page.id);
    lastLoadedPage.current = null;
    await refresh(next?.id ?? null, activeProjectId);
  };

  const deleteProject = async (projectId) => {
    const project = projects.find((item) => item.id === projectId);
    if (!project) return;
    await saveNow();
    const projectPages = await writingDb.pages.where("projectId").equals(projectId).toArray();
    const deletingActiveProject = activeProjectId === projectId;
    await writingDb.transaction("rw", writingDb.projects, writingDb.pages, async () => {
      await writingDb.pages.where("projectId").equals(projectId).modify({
        projectId: null,
        updatedAt: stamp()
      });
      await writingDb.projects.delete(projectId);
    });
    notifySyncChange();
    setModal(null);
    setItemMenu(null);
    lastLoadedPage.current = null;
    const nextPageId = deletingActiveProject
      ? projectPages[0]?.id ?? null
      : undefined;
    await refresh(nextPageId, deletingActiveProject ? null : activeProjectId);
  };

  const goToStandalonePages = async () => {
    await saveNow();
    const firstPage = pages.find((page) => !page.projectId);
    setActiveProjectId(null);
    setActivePageId(firstPage?.id ?? null);
    lastLoadedPage.current = null;
    setItemMenu(null);
  };

  const selectProject = async (project) => {
    if (project.id === activeProjectId) {
      await saveNow();
      setActiveProjectId(null);
      const first = pages.find((page) => !page.projectId);
      setActivePageId(first?.id ?? null);
      lastLoadedPage.current = null;
      return;
    }
    await saveNow();
    const first = pages.find((page) => page.projectId === project.id);
    setActiveProjectId(project.id);
    setActivePageId(first?.id ?? null);
    lastLoadedPage.current = null;
    setItemMenu(null);
  };

  const selectPage = async (page) => {
    if (page.id === activePageId) return;
    await saveNow();
    setActivePageId(page.id);
    lastLoadedPage.current = null;
    setItemMenu(null);
  };

  const addPageFromMenu = async (projectId) => {
    await createPage(projectId);
  };

  const handleImportFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setImportError("");
    try {
      await saveNow();
      const ext = file.name.split(".").pop().toLowerCase();
      const raw = await file.text();
      let title = file.name.replace(/\.[^.]+$/, "");
      let html = "";
      if (["html", "htm", "doc"].includes(ext) || /<\s*(html|body|p|h1)\b/i.test(raw)) {
        const parsed = new DOMParser().parseFromString(raw, "text/html");
        title = parsed.querySelector("h1")?.textContent?.trim() ||
          parsed.querySelector("title")?.textContent?.trim() || title;
        parsed.body.querySelectorAll("script, iframe, object, embed, form, button, input, link, meta, style")
          .forEach((node) => node.remove());
        parsed.body.querySelectorAll("*").forEach((node) => {
          Array.from(node.attributes).forEach((attribute) => {
            const name = attribute.name.toLowerCase();
            const value = attribute.value.trim().toLowerCase();
            if (name.startsWith("on") || ((name === "href" || name === "src") && value.startsWith("javascript:"))) {
              node.removeAttribute(attribute.name);
            }
          });
        });
        html = parsed.body.innerHTML || textToHtml(raw);
      } else {
        html = textToHtml(raw);
      }
      await createPage(activeProjectId, title, html);
      setRightSidebarOpen(false);
    } catch {
      setImportError("That file couldn't be imported. Try a text, Markdown, HTML, or Word-compatible .doc file.");
      setRightSidebarOpen(true);
    }
  };

  const insertHtml = useCallback((html) => {
    if (!editor) return;
    editor.chain().focus().insertContent(html).run();
    updateWordCount();
    scheduleSave();
  }, [editor, updateWordCount, scheduleSave]);

  const insertMedia = (event, kind = "media") => {
    const selectedFiles = Array.from(event.target.files || []);
    event.target.value = "";
    selectedFiles.forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        const url = String(reader.result || "");
        const name = escapeHtml(file.name);
        if (kind === "image" && file.type.startsWith("image/")) {
          insertHtml('<img src="' + url + '" alt="' + name + '" />');
        } else if (file.type.startsWith("audio/")) {
          insertHtml('<audio src="' + url + '" controls style="max-width:100%"></audio><p><br></p>');
        } else if (file.type.startsWith("video/")) {
          insertHtml('<video src="' + url + '" controls style="max-width:100%"></video><p><br></p>');
        } else {
          insertHtml('<a href="' + url + '" download="' + name + '">' + name + '</a> ');
        }
      };
      reader.readAsDataURL(file);
    });
  };

  const exportCurrentWord = async () => {
    await saveNow();
    const title = safeTitle(titleRef.current?.value);
    const html = documentHtml(title, editor?.getHTML() || "", activePage?.fontFamily || DEFAULT_FONT, Number(activePage?.fontSize) || 18, { paperSize, pageMargins, lineSpacing });
    downloadBlob(new Blob(["\ufeff", html], { type: "application/msword;charset=utf-8" }),
      safeFilename(title, "document") + ".doc");
    setRightSidebarOpen(false);
  };

  const exportCurrentPdf = async () => {
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      setImportError("Allow pop-ups to download a PDF using your browser's print dialog.");
      setRightSidebarOpen(true);
      return;
    }
    await saveNow();
    const title = safeTitle(titleRef.current?.value);
    printWindow.document.open();
    printWindow.document.write(documentHtml(title, editorRef.current?.innerHTML || "", activePage?.fontFamily || DEFAULT_FONT, Number(activePage?.fontSize) || 18, { paperSize, pageMargins, lineSpacing }));
    printWindow.document.close();
    window.setTimeout(() => {
      try {
        printWindow.focus();
        printWindow.print();
      } catch {
        setImportError("The PDF print dialog couldn't be opened.");
      }
    }, 250);
    setRightSidebarOpen(false);
  };

  const exportWordArchive = async () => {
    await saveNow();
    const allProjects = (await writingDb.projects.toArray()).filter((project) => !project.deletedAt);
    const allPages = (await writingDb.pages.toArray()).filter((page) => !page.deletedAt);
    const files = [];
    const projectFolders = new Map();
    const usedFolderNames = new Set(["pages"]);
    const usedDocumentPaths = new Set();

    allProjects.forEach((project) => {
      let folder = safeFilename(project.name, "Project");
      const original = folder;
      let counter = 2;
      while (usedFolderNames.has(folder.toLocaleLowerCase())) {
        folder = original + " (" + counter + ")";
        counter += 1;
      }
      usedFolderNames.add(folder.toLocaleLowerCase());
      projectFolders.set(project.id, folder);
      files.push({ path: folder + "/", content: "", isDirectory: true });
    });
    files.push({ path: "Pages/", content: "", isDirectory: true });

    for (const page of allPages) {
      const pageFolder = page.projectId && projectFolders.has(page.projectId)
        ? projectFolders.get(page.projectId)
        : "Pages";
      const pageTitle = safeTitle(page.title);
      const folder = pageFolder;
      const body = rewriteEmbeddedMedia(page.content || "", folder, page.id, pageTitle, files);
      const html = documentHtml(pageTitle, body, page.fontFamily || DEFAULT_FONT, Number(page.fontSize) || 18, { paperSize: page.paperSize, pageMargins: page.pageMargins, lineSpacing: page.lineSpacing });
      const baseName = safeFilename(pageTitle);
      let documentName = baseName + ".doc";
      let suffix = 2;
      while (usedDocumentPaths.has((folder + "/" + documentName).toLocaleLowerCase())) {
        documentName = baseName + " (" + suffix + ").doc";
        suffix += 1;
      }
      usedDocumentPaths.add((folder + "/" + documentName).toLocaleLowerCase());
      files.push({ path: folder + "/" + documentName, content: "\ufeff" + html });
    }

    if (!allPages.length) {
      files.push({ path: "README.txt", content: "This Lexio Writing export contains no pages yet." });
    }
    const blob = makeZip(files);
    downloadBlob(blob, "Lexio-Writing-" + new Date().toISOString().slice(0, 10) + ".zip");
    setRightSidebarOpen(false);
  };

  const toggleFullScreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await rootRef.current?.requestFullscreen();
        setFullScreenState(Boolean(document.fullscreenElement));
      } else {
        await document.exitFullscreen();
        setFullScreenState(false);
      }
    } catch {
      setFullScreenState(false);
    }
  };

  const openModal = (nextModal) => {
    setModal(nextModal);
    setItemMenu(null);
    setPlusMenuOpen(false);
    window.setTimeout(() => modalInputRef.current?.focus(), 50);
  };

  const submitModal = async (event) => {
    event.preventDefault();
    if (!modal) return;
    if (modal.kind === "create-project") await createProject(modal.value || "");
    if (modal.kind === "rename-project") await renameProject(modal.id, modal.value || "");
    if (modal.kind === "rename-page") await renamePage(modal.id, modal.value || "");
    if (modal.kind === "delete-page") await deletePage(pages.find((page) => page.id === modal.id));
    if (modal.kind === "delete-project") await deleteProject(modal.id);
  };

  const openContextMenu = (event) => {
    event.preventDefault();
    rememberSelection();
    const width = 230;
    const height = 156;
    setContextMenu({
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - width - 8)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - height - 8))
    });
    revealChrome();
  };

  const beginTyping = () => {
    hideChromeWhileTyping();
  };

  useEffect(() => {
    if (!editor) return undefined;
    const handleEditorUpdate = () => {
      updateWordCount();
      scheduleSave();
      hideChromeWhileTyping();
    };
    editor.on("update", handleEditorUpdate);
    return () => editor.off("update", handleEditorUpdate);
  }, [editor, updateWordCount, scheduleSave, hideChromeWhileTyping]);


  const visiblePageTitle = activePage?.title || "Untitled page";
  const wordsLabel = wordCount === 1 ? "word" : "words";

  return (
    <section
      ref={rootRef}
      className={"writing-studio " + (dark ? "writing-studio-dark " : "") +
        (fullScreen ? "writing-studio-fullscreen " : "") + (!chromeVisible ? "writing-studio-chrome-hidden" : "")}
      aria-label="Writing studio"
      onMouseMove={revealChrome}
      onMouseDown={(event) => {
        if (!event.target.closest(".writing-studio-context-menu") && !event.target.closest(".writing-studio-plus-menu") && !event.target.closest(".writing-studio-item-menu")) {
          setContextMenu(null);
          setItemMenu(null);
          setPlusMenuOpen(false);
        }
      }}
    >
      <header className="writing-studio-header writing-studio-chrome">
        <div className="writing-studio-brand">
          <span className="writing-studio-eyebrow">WRITING STUDIO</span>
          <h1>Writing</h1>
        </div>
        <div className="writing-studio-header-actions">
          <span className="writing-studio-save-state" role="status">{saveState}</span>
          <button type="button" className="writing-studio-icon-button writing-studio-fullscreen-button"
            onClick={toggleFullScreen} title={fullScreen ? "Exit fullscreen" : "Fullscreen"} aria-label={fullScreen ? "Exit fullscreen" : "Fullscreen"}>
            {fullScreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          </button>
          <button type="button" className="writing-studio-icon-button writing-studio-menu-trigger"
            onClick={() => setRightSidebarOpen((open) => !open)} title="Writing menu" aria-label="Writing menu" aria-expanded={rightSidebarOpen}>
            <MoreHorizontal size={21} />
          </button>
        </div>
      </header>


      <div className="writing-studio-workspace">
        <aside className={"writing-studio-sidebar writing-studio-chrome " + (sidebarOpen ? "is-open" : "is-collapsed")}>
          <div className="writing-studio-panel-head">
            <button type="button" className="writing-studio-rail-button"
              onClick={() => setSidebarOpen((open) => !open)} title={sidebarOpen ? "Collapse projects and pages" : "Open projects and pages"}
              aria-label={sidebarOpen ? "Collapse projects and pages" : "Open projects and pages"}>
              {sidebarOpen ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
            </button>
            {sidebarOpen && <span>YOUR SPACE</span>}
            <button type="button" className="writing-studio-rail-button writing-studio-add-button"
              onClick={() => { setPlusMenuOpen((open) => !open); setItemMenu(null); }} title="Add a project or page" aria-label="Add a project or page">
              <Plus size={18} />
            </button>
          </div>

          {sidebarOpen && (
            <div className="writing-studio-sidebar-content">
              <section className="writing-studio-sidebar-section">
                <div className="writing-studio-section-heading">Projects</div>
                {projects.length === 0 ? (
                  <button type="button" className="writing-studio-first-project" onClick={() => openModal({ kind: "create-project", title: "Create your first project", value: "" })}>
                    <FolderPlus size={17} />
                    <span><strong>Add your first project</strong><small>Group related pages together</small></span>
                  </button>
                ) : projects.map((project) => (
                  <div className={"writing-studio-project-row " + (project.id === activeProjectId ? "is-selected" : "")} key={project.id}>
                    <button type="button" className="writing-studio-project-name" onClick={() => selectProject(project)}>
                      <Folder size={16} /><span>{project.name}</span>
                    </button>
                    <button type="button" className="writing-studio-mini-action" title={"Options for " + project.name}
                      onClick={() => setItemMenu(itemMenu?.kind === "project" && itemMenu.id === project.id ? null : { kind: "project", id: project.id })}>
                      <MoreHorizontal size={17} />
                    </button>
                    {itemMenu?.kind === "project" && itemMenu.id === project.id && (
                      <div className="writing-studio-item-menu">
                        <button type="button" onClick={() => openModal({ kind: "rename-project", id: project.id, title: "Rename project", value: project.name })}>Rename project</button>
                        <button type="button" className="is-danger" onClick={() => openModal({ kind: "delete-project", id: project.id, title: "Delete this project?", value: "Delete “" + project.name + "”? Its pages will be kept as standalone pages." })}>Delete project</button>
                      </div>
                    )}
                  </div>
                ))}
              </section>

              <section className="writing-studio-sidebar-section writing-studio-pages-section">
                <div className="writing-studio-section-heading">
                  {activeProjectId ? (
                    <button type="button" className="writing-studio-back-button" onClick={goToStandalonePages}>
                      <ArrowLeft size={14} /><span>All pages</span>
                    </button>
                  ) : <span>Pages</span>}
                  {activeProjectId && <span className="writing-studio-page-section-caption">{activeProject?.name || "Project"}</span>}
                </div>
                {visiblePages.length === 0 ? (
                  <div className="writing-studio-empty-list">
                    <span>No pages here yet.</span>
                    <button type="button" onClick={() => addPageFromMenu(activeProjectId)}>Create a page <Plus size={14} /></button>
                  </div>
                ) : visiblePages.map((page) => (
                  <div className={"writing-studio-page-row " + (page.id === activePageId ? "is-selected" : "")} key={page.id}>
                    <button type="button" className="writing-studio-page-name" onClick={() => selectPage(page)}>
                      <FileText size={15} /><span>{page.title || "Untitled page"}</span>
                    </button>
                    <button type="button" className="writing-studio-mini-action" title={"Options for " + page.title}
                      onClick={() => setItemMenu(itemMenu?.kind === "page" && itemMenu.id === page.id ? null : { kind: "page", id: page.id })}>
                      <MoreHorizontal size={17} />
                    </button>
                    {itemMenu?.kind === "page" && itemMenu.id === page.id && (
                      <div className="writing-studio-item-menu">
                        <button type="button" onClick={() => openModal({ kind: "rename-page", id: page.id, title: "Rename page", value: page.title || "" })}>Rename page</button>
                        <button type="button" className="is-danger" onClick={() => openModal({ kind: "delete-page", id: page.id, title: "Delete this page?", value: "Delete “" + (page.title || "Untitled page") + "”? This cannot be undone." })}>Delete page</button>
                      </div>
                    )}
                  </div>
                ))}
              </section>

              {plusMenuOpen && (
                <div className="writing-studio-plus-menu">
                  <button type="button" onClick={() => openModal({ kind: "create-project", title: "New project", value: "" })}><FolderPlus size={16} /> New project</button>
                  <button type="button" onClick={() => addPageFromMenu(activeProjectId)}><FilePlus2 size={16} /> {activeProjectId ? "New page in project" : "New page"}</button>
                  {activeProjectId && <button type="button" onClick={() => addPageFromMenu(null)}><FileText size={16} /> New standalone page</button>}
                </div>
              )}
            </div>
          )}

          {!sidebarOpen && plusMenuOpen && (
            <div className="writing-studio-plus-menu writing-studio-plus-menu-rail">
              <button type="button" disabled={!activeProjectId} onClick={() => addPageFromMenu(activeProjectId)}><FilePlus2 size={16} /> New Page in Project</button>
              <button type="button" onClick={() => addPageFromMenu(null)}><FileText size={16} /> New Standalone Page</button>
            </div>
          )}
        </aside>

        <main className="writing-studio-main">
          <div className="writing-studio-writing-area">
            {activePage ? (
              <div className="writing-studio-page-scroll" key={activePage.id}>
                <article className={"writing-studio-page" + (showPageGuides ? " has-page-guides" : "")} style={{
                  width: `min(${Math.min(pageWidth, ({ A4: 794, Letter: 816, A5: 559 }[paperSize] || 794))}px, 100%)`,
                  minHeight: ({ A4: 1123, Letter: 1056, A5: 794 }[paperSize] || 1123),
                  padding: `${pageMargins}px ${pageMargins}px 100px`,
                  "--writing-paper-height": `${({ A4: 1123, Letter: 1056, A5: 794 }[paperSize] || 1123)}px`
                }}>
                  <input
                    ref={titleRef}
                    className="writing-studio-title"
                    type="text"
                    placeholder="Give your page a title..."
                    spellCheck="true"
                    onInput={() => { scheduleSave(); beginTyping(); }}
                    onKeyDown={(event) => { if (event.key.length === 1 || event.key === "Backspace" || event.key === "Delete") beginTyping(); }}
                    aria-label="Page title"
                  />
                  <div className={"writing-studio-editor-shell" + (showPageGuides ? " has-page-guides" : "")}
                    style={{ "--writing-paragraph-gap": LINE_SPACING_OPTIONS.find((option) => option.value === lineSpacing)?.paragraphGap || "0.7em" }}
                    onKeyDown={(event) => {
                      if (event.key.length === 1 || event.key === "Backspace" || event.key === "Delete" || event.key === "Enter") beginTyping();
                    }}
                    onContextMenu={openContextMenu}>
                    <EditorContent editor={editor} />
                    {editor && (
                      <BubbleMenu editor={editor} tippyOptions={{ duration: 120 }}>
                        <div className="writing-studio-selection-menu">
                          <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleBold().run()} title="Bold"><Bold size={15} /></button>
                          <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleItalic().run()} title="Italic"><Italic size={15} /></button>
                          <button type="button" className={editor.isActive("underline") ? "is-active" : ""} onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleUnderline().run()} title="Underline"><Underline size={15} /></button>
                          <button type="button" className={editor.isActive("strike") ? "is-active" : ""} onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleStrike().run()} title="Strikethrough"><Strikethrough size={15} /></button>
                          <button type="button" className={editor.isActive("highlight") ? "is-active" : ""} onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleHighlight({ color: "#fff2a8" }).run()} title="Highlight"><Highlighter size={15} /></button>
                        </div>
                      </BubbleMenu>
                    )}
                  </div>
                  {showWordCount && <div className="writing-studio-word-count writing-studio-chrome">{wordCount.toLocaleString()} {wordsLabel} <span aria-hidden="true">·</span> {characterCount.toLocaleString()} characters</div>}
                </article>
              </div>
            ) : (
              <div className="writing-studio-empty-state">
                <div className="writing-studio-empty-icon"><FileText size={25} /></div>
                <h2>Choose a page or project</h2>
                <p>{activeProject ? "This project has no page selected yet. Choose a page from the sidebar, or create one when you're ready." : "Select a page from the sidebar or open a project. Your writing space will appear here."}</p>
                {activeProject && <button type="button" onClick={() => createPage(activeProjectId)}><Plus size={17} /> Create a page</button>}
              </div>
            )}
          </div>
        </main>

        {rightSidebarOpen && (
          <aside className="writing-studio-right-sidebar writing-studio-chrome">
            <div className="writing-studio-right-head">
              <div><span className="writing-studio-eyebrow">WRITING TOOLS</span><h2>Workspace menu</h2></div>
              <button type="button" className="writing-studio-icon-button" onClick={() => setRightSidebarOpen(false)} aria-label="Close menu"><X size={18} /></button>
            </div>
            <div className="writing-studio-menu-scroll">
              <div className="writing-studio-menu-group">
                <div className="writing-studio-menu-label">Appearance</div>
                <label className="writing-studio-switch-row">
                  <span><strong>Dark theme</strong><small>Use a darker writing workspace</small></span>
                  <input type="checkbox" checked={dark} onChange={(event) => {
                    const nextTheme = event.target.checked ? "dark" : "light";
                    setThemeMode(nextTheme);
                    writeThemePreference(nextTheme);
                  }} />
                </label>
                <label className="writing-studio-switch-row">
                  <span><strong>Format toolbar</strong><small>Floating formatting controls</small></span>
                  <input type="checkbox" checked={toolbarOpen} onChange={(event) => {
                    const enabled = event.target.checked;
                    setToolbarOpen(enabled);
                    updateWritingPreference("toolbarOpen", enabled);
                  }} />
                </label>
                <label className="writing-studio-switch-row">
                  <span><strong>Word & character count</strong><small>Show the current writing count</small></span>
                  <input type="checkbox" checked={showWordCount} onChange={(event) => {
                    const enabled = event.target.checked;
                    setShowWordCount(enabled);
                    updateWritingPreference("showWordCount", enabled);
                  }} />
                </label>
              </div>
              <div className="writing-studio-menu-group">
                <div className="writing-studio-menu-label">Page width</div>
                <label className="writing-studio-page-width-control">
                  <span>Writing area width</span>
                  <select aria-label="Page width" value={pageWidth} disabled={!activePage} onChange={(event) => {
                    const nextWidth = Number(event.target.value) || 820;
                    setPageWidth(nextWidth);
                    pageWidthRef.current = nextWidth;
                    scheduleSave();
                  }}>
                    {PAGE_WIDTH_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </label>
              </div>
              <div className="writing-studio-menu-group">
                <div className="writing-studio-menu-label">Page layout</div>
                <label className="writing-studio-page-width-control">
                  <span>Paper size</span>
                  <select aria-label="Paper size" value={paperSize} disabled={!activePage} onChange={(event) => {
                    const next = event.target.value;
                    setPaperSize(next); paperSizeRef.current = next; scheduleSave();
                  }}>
                    <option value="A4">A4</option><option value="Letter">US Letter</option><option value="A5">A5</option>
                  </select>
                </label>
                <label className="writing-studio-page-width-control">
                  <span>Page margins</span>
                  <select aria-label="Page margins" value={pageMargins} disabled={!activePage} onChange={(event) => {
                    const next = Number(event.target.value) || 72;
                    setPageMargins(next); pageMarginsRef.current = next; scheduleSave();
                  }}>
                    <option value={36}>Narrow</option><option value={48}>Moderate</option><option value={72}>Normal</option><option value={96}>Wide</option>
                  </select>
                </label>
                <label className="writing-studio-switch-row">
                  <span><strong>Page-break guides</strong><small>Show approximate paper boundaries while writing</small></span>
                  <input type="checkbox" checked={showPageGuides} disabled={!activePage} onChange={(event) => {
                    const enabled = event.target.checked;
                    setShowPageGuides(enabled); showPageGuidesRef.current = enabled; scheduleSave();
                  }} />
                </label>
              </div>
              <div className="writing-studio-menu-group">
                <div className="writing-studio-menu-label">Local sync folder</div>
                <div className="writing-studio-sync-card">
                  <div className="writing-studio-sync-folder">
                    <FolderOpen size={17} />
                    <span>{syncDirectoryName || "No folder selected"}</span>
                  </div>
                  <p className={"writing-studio-sync-status is-" + syncStatus}>
                    {syncStatus === "checking" ? "Checking backup…" :
                      syncStatus === "updating" ? "Updating ZIP archive…" :
                      syncStatus === "saved" ? "Backup up to date" :
                      syncStatus === "no-backup-yet" ? "Folder selected — preparing first backup" :
                      syncStatus === "permission-required" ? "Folder access needs permission" :
                      syncStatus === "browser-unsupported" ? "Folder sync requires Chrome or another Chromium browser" :
                      syncStatus === "failed" ? "Backup could not be updated" :
                      "Automatic backup is not set up"}
                  </p>
                  {syncLastUpdated && <small className="writing-studio-sync-time">Last updated: {syncLastUpdated.toLocaleString()}</small>}
                  {syncError && <p className="writing-studio-sync-error" role="alert">{syncError}</p>}
                  <div className="writing-studio-sync-actions">
                    {syncStatus === "permission-required" ? (
                      <button type="button" className="writing-studio-secondary-button" onClick={reconnectSyncFolder}>Allow folder access</button>
                    ) : (
                      <button type="button" className="writing-studio-secondary-button" onClick={chooseSyncFolder} disabled={syncStatus === "browser-unsupported"}>
                        {syncDirectoryName ? "Change folder" : "Choose folder"}
                      </button>
                    )}
                    {syncDirectoryName && syncStatus !== "permission-required" && (
                      <button type="button" className="writing-studio-secondary-button" onClick={reconnectSyncFolder}>Sync now</button>
                    )}
                  </div>
                  <small className="writing-studio-sync-hint">A ZIP archive containing your projects, Word pages, and embedded media is updated automatically as you write.</small>
                </div>
              </div>
            </div>
          </aside>
        )}
      </div>

      {toolbarOpen && activePage && (
        <div className="writing-studio-format-toolbar writing-studio-floating-toolbar writing-studio-chrome" role="toolbar" aria-label="Text formatting" onMouseEnter={revealChrome}>
          <button type="button" onMouseDown={(event) => { rememberSelection(); event.preventDefault(); revealChrome(); }} onClick={() => runCommand("bold")} title="Bold (Ctrl+B)"><Bold size={17} /></button>
          <button type="button" onMouseDown={(event) => { rememberSelection(); event.preventDefault(); revealChrome(); }} onClick={() => runCommand("italic")} title="Italic (Ctrl+I)"><Italic size={17} /></button>
          <button type="button" onMouseDown={(event) => { rememberSelection(); event.preventDefault(); revealChrome(); }} onClick={() => runCommand("underline")} title="Underline (Ctrl+U)"><Underline size={17} /></button>
          <button type="button" onMouseDown={(event) => { rememberSelection(); event.preventDefault(); revealChrome(); }} onClick={() => runCommand("strikeThrough")} title="Strikethrough"><Strikethrough size={17} /></button>
          <span className="writing-studio-toolbar-divider" />
          <button type="button" onMouseDown={(event) => { rememberSelection(); event.preventDefault(); revealChrome(); }} onClick={() => runCommand("formatBlock", "H1")} title="Heading 1"><Heading1 size={18} /></button>
          <button type="button" onMouseDown={(event) => { rememberSelection(); event.preventDefault(); revealChrome(); }} onClick={() => runCommand("formatBlock", "H2")} title="Heading 2"><Heading2 size={18} /></button>
          <button type="button" onMouseDown={(event) => { rememberSelection(); event.preventDefault(); revealChrome(); }} onClick={() => runCommand("formatBlock", "H3")} title="Heading 3"><Heading3 size={18} /></button>
          <button type="button" onMouseDown={(event) => { rememberSelection(); event.preventDefault(); revealChrome(); }} onClick={() => runCommand("formatBlock", "BLOCKQUOTE")} title="Quote"><Quote size={17} /></button>
          <button type="button" onMouseDown={(event) => { rememberSelection(); event.preventDefault(); revealChrome(); }} onClick={() => runCommand("insertUnorderedList")} title="Bulleted list"><List size={17} /></button>
          <button type="button" onMouseDown={(event) => { rememberSelection(); event.preventDefault(); revealChrome(); }} onClick={() => runCommand("insertOrderedList")} title="Numbered list"><ListOrdered size={17} /></button>
          <button type="button" onMouseDown={(event) => { rememberSelection(); event.preventDefault(); revealChrome(); }} onClick={() => runCommand("insertTaskList")} title="Task list"><ListTodo size={17} /></button>
          <span className="writing-studio-toolbar-divider" />
          <button type="button" onMouseDown={(event) => { rememberSelection(); event.preventDefault(); revealChrome(); }} onClick={() => runCommand("justifyLeft")} title="Align left"><AlignLeft size={17} /></button>
          <button type="button" onMouseDown={(event) => { rememberSelection(); event.preventDefault(); revealChrome(); }} onClick={() => runCommand("justifyCenter")} title="Align center"><AlignCenter size={17} /></button>
          <button type="button" onMouseDown={(event) => { rememberSelection(); event.preventDefault(); revealChrome(); }} onClick={() => runCommand("justifyRight")} title="Align right"><AlignRight size={17} /></button>
          <button type="button" onMouseDown={(event) => { rememberSelection(); event.preventDefault(); revealChrome(); }} onClick={() => runCommand("justifyFull")} title="Justify"><AlignJustify size={17} /></button>
          <button type="button" onMouseDown={(event) => { rememberSelection(); event.preventDefault(); revealChrome(); }} onClick={() => runCommand("indent")} title="Indent paragraph"><IndentIncrease size={17} /></button>
          <button type="button" onMouseDown={(event) => { rememberSelection(); event.preventDefault(); revealChrome(); }} onClick={() => runCommand("outdent")} title="Remove indent"><IndentDecrease size={17} /></button>
          <button type="button" onMouseDown={(event) => { rememberSelection(); event.preventDefault(); revealChrome(); }} onClick={() => runCommand("insertHorizontalRule")} title="Divider"><Minus size={17} /></button>
          <span className="writing-studio-toolbar-divider" />
          <button type="button" onMouseDown={(event) => { rememberSelection(); event.preventDefault(); revealChrome(); }} onClick={() => runCommand("highlight")} title="Highlight selected text"><Highlighter size={17} /></button>
          <label className="writing-studio-color-control" title="Text color">
            <span>A</span>
            <input aria-label="Text color" type="color" defaultValue="#333333" onMouseDown={() => { rememberSelection(); revealChrome(); }} onChange={(event) => {
              restoreSelection();
              if (editor) editor.chain().focus().setColor(event.target.value).run();
              scheduleSave();
            }} />
          </label>
          <button type="button" onMouseDown={(event) => { rememberSelection(); event.preventDefault(); revealChrome(); }} onClick={() => runCommand("clearFormatting")} title="Clear formatting"><Eraser size={17} /></button>
          <button type="button" onMouseDown={(event) => { rememberSelection(); event.preventDefault(); revealChrome(); }} onClick={insertLink} title="Insert or edit link"><Link2 size={17} /></button>
          <button type="button" onMouseDown={(event) => { rememberSelection(); event.preventDefault(); revealChrome(); }} onClick={() => runCommand("insertTable")} title="Insert 3 × 3 table"><Table2 size={17} /></button>
          <span className="writing-studio-toolbar-divider" />
          <select aria-label="Line and paragraph spacing" value={lineSpacing} onMouseDown={(event) => { rememberSelection(); revealChrome(); }} onChange={(event) => {
            const nextSpacing = Number(event.target.value) || 1.7;
            setLineSpacing(nextSpacing);
            lineSpacingRef.current = nextSpacing;
            if (editor) {
              editor.view.dom.style.lineHeight = String(nextSpacing);
              editor.view.dom.style.setProperty("--writing-paragraph-gap", LINE_SPACING_OPTIONS.find((option) => option.value === nextSpacing)?.paragraphGap || "0.7em");
            }
            scheduleSave();
          }}>
            {LINE_SPACING_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label} spacing</option>)}
          </select>
          <span className="writing-studio-toolbar-divider" />
          <div className="writing-studio-font-picker">
            <button ref={fontPickerTriggerRef} type="button" className="writing-studio-font-picker-trigger" aria-label="Choose font" aria-expanded={fontMenuOpen}
              onMouseDown={(event) => { rememberSelection(); event.preventDefault(); revealChrome(); }}
              onClick={() => {
                if (fontMenuOpen) {
                  setFontMenuOpen(false);
                  return;
                }
                const rect = fontPickerTriggerRef.current?.getBoundingClientRect();
                if (rect) setFontMenuPosition({ left: Math.max(8, Math.min(rect.left, window.innerWidth - 308)), bottom: window.innerHeight - rect.top + 8 });
                setFontMenuOpen(true);
              }}>
              <span style={{ fontFamily: fontFamily + ", Vazirmatn, serif" }}>{FONT_OPTIONS.find((font) => font.value === fontFamily)?.label || "Font"}</span>
              <span className="writing-studio-font-picker-chevron">▾</span>
            </button>
          </div>
          {fontMenuOpen && fontMenuPosition && createPortal(
            <div className="writing-studio-font-picker-menu writing-studio-font-picker-menu-portal" role="menu" aria-label="Available fonts"
              style={{ left: fontMenuPosition.left, bottom: fontMenuPosition.bottom, backgroundColor: dark ? "#1c1d21" : "#fbfbfc", color: dark ? "#f1f2f4" : "#202124", borderColor: dark ? "#454750" : "#e8e9ec", "--ws-hover": dark ? "#30323a" : "#f0f1f4" }}>
              {FONT_OPTIONS.map((font) => (
                <button type="button" role="menuitem" key={font.label}
                  className={"writing-studio-font-picker-option" + (font.value === fontFamily ? " is-active" : "")}
                  style={{ fontFamily: font.value + ", Vazirmatn, serif" }}
                  onMouseDown={(event) => { rememberSelection(); event.preventDefault(); }}
                  onClick={() => {
                    if (applyInlineFormat("fontFamily", font.value)) setFontFamily(font.value);
                    setFontMenuOpen(false);
                    revealChrome();
                  }}>
                  <span className="writing-studio-font-option-name">{font.label}</span>
                </button>
              ))}
            </div>,
            document.body
          )}
          <select aria-label="Font size" value={fontSize} onMouseDown={(event) => { rememberSelection(); revealChrome(); }} onChange={(event) => {
            const nextSize = Number(event.target.value) || 18;
            if (applyInlineFormat("fontSize", nextSize + "px")) setFontSize(nextSize);
          }}>
            {[14, 16, 18, 20, 22, 24, 28, 32, 36].map((size) => <option key={size} value={size}>{size}</option>)}
          </select>
          <button type="button" onMouseDown={(event) => { rememberSelection(); event.preventDefault(); revealChrome(); }} onClick={() => runCommand("undo")} title="Undo"><Undo2 size={17} /></button>
          <button type="button" onMouseDown={(event) => { rememberSelection(); event.preventDefault(); revealChrome(); }} onClick={() => runCommand("redo")} title="Redo"><Redo2 size={17} /></button>
        </div>
      )}

      <input ref={imageInputRef} type="file" accept="image/*" hidden onChange={(event) => insertMedia(event, "image")} />
      <input ref={mediaInputRef} type="file" accept="image/*,audio/*,video/*,.pdf,.txt,.md,.csv" multiple hidden onChange={(event) => insertMedia(event, "media")} />
      <input ref={importInputRef} type="file" accept=".txt,.md,.markdown,.html,.htm,.doc" hidden onChange={handleImportFile} />

      {contextMenu && (
        <div className="writing-studio-context-menu" style={{ left: contextMenu.x, top: contextMenu.y }} role="menu">
          <button type="button" role="menuitem" onClick={() => { setContextMenu(null); imageInputRef.current?.click(); }}><ImagePlus size={16} /> Add image</button>
          <button type="button" role="menuitem" onClick={() => { setContextMenu(null); mediaInputRef.current?.click(); }}><Volume2 size={16} /> Add media or file</button>
          <button type="button" role="menuitem" onClick={() => { runCommand("insertHorizontalRule"); setContextMenu(null); }}><Minus size={16} /> Insert divider</button>
          <div className="writing-studio-context-divider" />
          <button type="button" role="menuitem" onClick={() => { setToolbarOpen((open) => !open); setContextMenu(null); }}><AlignLeft size={16} /> {toolbarOpen ? "Hide format toolbar" : "Show format toolbar"}</button>
        </div>
      )}

      {modal && (
        <div className="writing-studio-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setModal(null); }}>
          <form className="writing-studio-modal" onSubmit={submitModal}>
            <div className="writing-studio-modal-header">
              <div><span className="writing-studio-eyebrow">WRITING STUDIO</span><h2>{modal.title}</h2></div>
              <button type="button" className="writing-studio-icon-button" onClick={() => setModal(null)} aria-label="Close dialog"><X size={18} /></button>
            </div>
            {modal.kind === "delete-page" || modal.kind === "delete-project" ? (
              <p className="writing-studio-modal-description">{modal.value}</p>
            ) : (
              <label className="writing-studio-modal-field">
                <span>{modal.kind.includes("project") ? "Project name" : "Page name"}</span>
                <input
                  ref={modalInputRef}
                  value={modal.value}
                  onChange={(event) => setModal((current) => ({ ...current, value: event.target.value }))}
                  placeholder={modal.kind.includes("project") ? "For example, Short stories" : "For example, Chapter one"}
                  maxLength={120}
                  required
                />
              </label>
            )}
            <div className="writing-studio-modal-actions">
              <button type="button" className="writing-studio-secondary-button" onClick={() => setModal(null)}>Cancel</button>
              <button type="submit" className={modal.kind === "delete-page" ? "writing-studio-danger-button" : "writing-studio-primary-button"}>
                {modal.kind === "delete-page" ? "Delete page" : modal.kind === "delete-project" ? "Delete project" : modal.kind.startsWith("create") ? "Create" : "Save changes"}
                {modal.kind.startsWith("create") ? <Plus size={16} /> : modal.kind.startsWith("delete") ? <X size={16} /> : <Check size={16} />}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

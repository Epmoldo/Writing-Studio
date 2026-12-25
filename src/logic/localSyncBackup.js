import Dexie, { liveQuery } from "dexie";
import { writingDb } from "./writingDb.js";

const settingsDb = new Dexie("WritingStudioSyncSettings");
settingsDb.version(1).stores({ handles: "&key" });
const HANDLE_KEY = "writing-studio-backup-folder";
const BACKUP_FOLDER_NAME = "Writing Studio Local Sync";
const ARCHIVE_FILENAME = "Writing-Studio-Backup.zip";
const FORMAT = "writing-studio-local-sync";
const VERSION = 1;
export const LOCAL_BACKUP_STATUS_EVENT = "writing-studio:local-backup-status";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
let queuedWrites = Promise.resolve();
let backupTimer = null;
let subscription = null;
let serviceReady = false;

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
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function safeName(value, fallback = "Untitled") {
  return String(value || fallback).replace(/[\u0000-\u001f<>:"/\\|?*]/g, "-").replace(/[. ]+$/g, "").trim().slice(0, 100) || fallback;
}
function extensionForMime(type = "") {
  const known = { "image/jpeg":"jpg","image/png":"png","image/gif":"gif","image/webp":"webp","image/avif":"avif","image/svg+xml":"svg","audio/mpeg":"mp3","audio/wav":"wav","audio/ogg":"ogg","audio/webm":"webm","audio/mp4":"m4a","video/mp4":"mp4","video/webm":"webm","video/ogg":"ogv","application/pdf":"pdf" };
  return known[String(type).split(";")[0].toLowerCase()] || "bin";
}
function mimeFromPath(path = "") {
  const ext = path.split(".").pop().toLowerCase();
  const known = {jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",gif:"image/gif",webp:"image/webp",avif:"image/avif",svg:"image/svg+xml",mp3:"audio/mpeg",wav:"audio/wav",ogg:"audio/ogg",webm:"audio/webm",m4a:"audio/mp4",mp4:"video/mp4",ogv:"video/ogg",pdf:"application/pdf"};
  return known[ext] || "application/octet-stream";
}
function dataUrlToBytes(value) {
  const match = /^data:([^;,]+)?(;base64)?,([\s\S]*)$/i.exec(String(value || ""));
  if (!match) return null;
  try {
    if (match[2]) {
      const binary = atob(match[3]);
      const bytes = new Uint8Array(binary.length);
      for (let i=0;i<binary.length;i+=1) bytes[i]=binary.charCodeAt(i);
      return { type: match[1] || "application/octet-stream", bytes };
    }
    return { type: match[1] || "text/plain", bytes: encoder.encode(decodeURIComponent(match[3])) };
  } catch { return null; }
}
function bytesToDataUrl(bytes, type) {
  let binary = "";
  for (let i=0;i<bytes.length;i+=8192) binary += String.fromCharCode(...bytes.subarray(i, Math.min(i+8192,bytes.length)));
  return "data:" + (type || "application/octet-stream") + ";base64," + btoa(binary);
}
function makeZip(files) {
  const local = [], central = [];
  let offset = 0, centralSize = 0;
  for (const file of files) {
    const name = encoder.encode(file.path);
    const bytes = file.bytes || encoder.encode(file.content || "");
    const crc = crc32(bytes);
    const stamp = new Date();
    const dosTime = (stamp.getHours()<<11)|(stamp.getMinutes()<<5)|Math.floor(stamp.getSeconds()/2);
    const dosDate = ((Math.max(1980,stamp.getFullYear())-1980)<<9)|((stamp.getMonth()+1)<<5)|stamp.getDate();
    const lh = new Uint8Array(30+name.length), lv = new DataView(lh.buffer);
    lv.setUint32(0,0x04034b50,true); lv.setUint16(4,20,true); lv.setUint16(6,0x0800,true); lv.setUint16(8,0,true);
    lv.setUint16(10,dosTime,true); lv.setUint16(12,dosDate,true); lv.setUint32(14,crc,true);
    lv.setUint32(18,bytes.length,true); lv.setUint32(22,bytes.length,true); lv.setUint16(26,name.length,true); lh.set(name,30);
    local.push(lh,bytes);
    const ch = new Uint8Array(46+name.length), cv = new DataView(ch.buffer);
    cv.setUint32(0,0x02014b50,true); cv.setUint16(4,20,true); cv.setUint16(6,20,true); cv.setUint16(8,0x0800,true);
    cv.setUint16(10,0,true); cv.setUint16(12,dosTime,true); cv.setUint16(14,dosDate,true); cv.setUint32(16,crc,true);
    cv.setUint32(20,bytes.length,true); cv.setUint32(24,bytes.length,true); cv.setUint16(28,name.length,true);
    cv.setUint32(42,offset,true); ch.set(name,46); central.push(ch); centralSize+=ch.length; offset+=lh.length+bytes.length;
  }
  const end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0,0x06054b50,true); ev.setUint16(8,files.length,true); ev.setUint16(10,files.length,true);
  ev.setUint32(12,centralSize,true); ev.setUint32(16,offset,true);
  return new Blob([...local,...central,end],{type:"application/zip"});
}
async function readZip(file) {
  const bytes = new Uint8Array(await file.arrayBuffer()), files = new Map();
  let offset=0;
  while(offset+30<=bytes.length) {
    const view=new DataView(bytes.buffer,bytes.byteOffset+offset,bytes.length-offset);
    if(view.getUint32(0,true)!==0x04034b50) break;
    const flags=view.getUint16(6,true), method=view.getUint16(8,true), crc=view.getUint32(14,true);
    const size=view.getUint32(18,true), nameLen=view.getUint16(26,true), extraLen=view.getUint16(28,true);
    if((flags&8)!==0||method!==0) throw new Error("This ZIP uses an unsupported compression mode.");
    const nameStart=offset+30, dataStart=nameStart+nameLen+extraLen, dataEnd=dataStart+size;
    if(dataEnd>bytes.length) throw new Error("The backup ZIP is incomplete.");
    const name=decoder.decode(bytes.subarray(nameStart,nameStart+nameLen)), data=bytes.slice(dataStart,dataEnd);
    if(crc32(data)!==crc) throw new Error("Backup integrity check failed for "+name);
    files.set(name,data); offset=dataEnd;
  }
  if(!files.size) throw new Error("The backup ZIP is empty or unreadable.");
  return files;
}
function emit(status, extra={}) {
  window.dispatchEvent(new CustomEvent(LOCAL_BACKUP_STATUS_EVENT,{detail:{status,...extra}}));
}
export function supportsLocalFolderSync() {
  return typeof window!=="undefined" && typeof window.showDirectoryPicker==="function";
}
export async function getLocalBackupDirectory() {
  const record=await settingsDb.handles.get(HANDLE_KEY);
  return record?.handle || null;
}
export async function chooseLocalBackupDirectory() {
  if(!supportsLocalFolderSync()) throw new Error("Automatic folder sync requires Chrome or another Chromium-based browser.");
  const handle=await window.showDirectoryPicker({id:"writing-studio-local-sync",mode:"readwrite",startIn:"documents"});
  await settingsDb.handles.put({key:HANDLE_KEY,handle});
  const granted=await requestLocalBackupPermission(handle);
  if(!granted) { emit("permission-required",{directoryName:handle.name||""}); return handle; }
  await writeLocalBackup(handle);
  return handle;
}
export async function requestLocalBackupPermission(handle) {
  if(!handle) return false;
  const opts={mode:"readwrite"};
  let permission=await handle.queryPermission(opts);
  if(permission!=="granted") permission=await handle.requestPermission(opts);
  return permission==="granted";
}
export async function getLocalBackupStatusSnapshot() {
  if(!supportsLocalFolderSync()) return {status:"browser-unsupported",directoryName:""};
  const handle=await getLocalBackupDirectory();
  if(!handle) return {status:"not-configured",directoryName:""};
  const directoryName=handle.name||"";
  if(await handle.queryPermission({mode:"readwrite"})!=="granted") return {status:"permission-required",directoryName};
  try {
    const folder=await handle.getDirectoryHandle(BACKUP_FOLDER_NAME);
    const archive=await folder.getFileHandle(ARCHIVE_FILENAME);
    const file=await archive.getFile();
    return {status:"saved",directoryName,lastModified:file.lastModified};
  } catch(error) {
    if(error?.name==="NotFoundError") return {status:"no-backup-yet",directoryName};
    throw error;
  }
}
function makePageHtml(title, body, fontFamily, fontSize) {
  const escape=value=>String(value??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="ProgId" content="Word.Document"><title>'+escape(title)+'</title><style>body{font-family:'+(fontFamily||"serif")+';font-size:'+Number(fontSize||18)+'pt;line-height:1.75;max-width:760px;margin:48px auto;padding:0 24px;color:#171717}img,video{max-width:100%;height:auto}audio{max-width:100%}blockquote{border-left:3px solid #aaa;padding-left:1rem;color:#555;margin-left:0}h1,h2,h3{line-height:1.3}table{border-collapse:collapse}td,th{border:1px solid #aaa;padding:6px}</style></head><body><h1>'+escape(title)+'</h1>'+body+'</body></html>';
}
async function createArchive() {
  const [projects,pages]=await Promise.all([writingDb.projects.toArray(),writingDb.pages.toArray()]);
  const files=[], warnings=[], usedProjectNames=new Set(["pages"]), projectFolders=new Map(), usedPaths=new Set();
  for(const project of projects.filter(p=>!p.deletedAt)) {
    const base=safeName(project.name,"Project"); let folder=base, n=2;
    while(usedProjectNames.has(folder.toLowerCase())) { folder=base+" ("+n+")"; n+=1; }
    usedProjectNames.add(folder.toLowerCase()); projectFolders.set(project.id,folder);
  }
  const backupPages=[];
  for(const page of pages) {
    const folder=page.projectId&&projectFolders.has(page.projectId)?projectFolders.get(page.projectId):"Pages";
    const title=safeName(page.title,"Untitled page");
    const parsed=new DOMParser().parseFromString(page.content||"","text/html");
    const mediaMap=new Map(); let mediaNumber=0;
    for(const node of parsed.body.querySelectorAll("[src],a[href]")) {
      const attr=node.hasAttribute("src")?"src":"href", source=node.getAttribute(attr)||"";
      if(!source.startsWith("data:")) continue;
      if(mediaMap.has(source)) { node.setAttribute(attr,mediaMap.get(source)); continue; }
      const decoded=dataUrlToBytes(source);
      if(!decoded) { warnings.push("Could not include embedded media on "+title); continue; }
      mediaNumber+=1;
      const mediaName=title+"-"+page.id+"-media-"+mediaNumber+"."+extensionForMime(decoded.type);
      const relative="media/"+mediaName;
      files.push({path:folder+"/"+relative,bytes:decoded.bytes});
      const marker="writing-studio-backup-media:"+folder+"/"+relative;
      mediaMap.set(source,marker);
      node.setAttribute(attr,marker);
    }
    const backupContent=parsed.body.innerHTML;
    backupPages.push({...page,content:backupContent});
    if(page.deletedAt) continue;
    const wordParsed=new DOMParser().parseFromString(backupContent,"text/html");
    for(const node of wordParsed.body.querySelectorAll("[src],a[href]")) {
      const attr=node.hasAttribute("src")?"src":"href", source=node.getAttribute(attr)||"";
      if(!source.startsWith("writing-studio-backup-media:")) continue;
      const full=source.slice("writing-studio-backup-media:".length);
      node.setAttribute(attr,"media/"+full.split("/").pop());
    }
    const body=wordParsed.body.innerHTML;
    const base=title+".doc"; let name=base,n=2;
    while(usedPaths.has((folder+"/"+name).toLowerCase())) { name=title+" ("+n+").doc"; n+=1; }
    usedPaths.add((folder+"/"+name).toLowerCase());
    files.push({path:folder+"/"+name,content:"\ufeff"+makePageHtml(title,body,page.fontFamily,page.fontSize)});
  }
  files.push({path:"data/projects.json",content:JSON.stringify(projects,null,2)});
  files.push({path:"data/pages.json",content:JSON.stringify(backupPages,null,2)});
  const manifest={format:FORMAT,version:VERSION,application:"Writing Studio",createdAt:new Date().toISOString(),
    counts:{projects:projects.filter(p=>!p.deletedAt).length,pages:pages.filter(p=>!p.deletedAt).length,wordDocuments:pages.filter(p=>!p.deletedAt).length,mediaFiles:files.filter(f=>f.path.includes("/media/")).length},
    layout:{"data/":"Restorable Writing Studio project and page data.","Pages/":"Standalone page Word documents and their media.","Project folders/":"One folder per project, with one Word document per page and a media subfolder."},warnings};
  files.push({path:"manifest.json",content:JSON.stringify(manifest,null,2)});
  return {blob:makeZip(files),manifest};
}
async function performBackup(handleArg) {
  const handle=handleArg||await getLocalBackupDirectory();
  if(!handle) return {status:"not-configured"};
  if(await handle.queryPermission({mode:"readwrite"})!=="granted") { emit("permission-required",{directoryName:handle.name||""}); return {status:"permission-required"}; }
  emit("updating",{directoryName:handle.name||""});
  const {blob,manifest}=await createArchive();
  const folder=await handle.getDirectoryHandle(BACKUP_FOLDER_NAME,{create:true});
  const archive=await folder.getFileHandle(ARCHIVE_FILENAME,{create:true});
  const writable=await archive.createWritable();
  try { await writable.write(blob); await writable.close(); }
  catch(error) { try{await writable.abort();}catch{} throw error; }
  emit("saved",{directoryName:handle.name||"",updatedAt:manifest.createdAt,counts:manifest.counts,warnings:manifest.warnings});
  return {status:"saved",updatedAt:manifest.createdAt,counts:manifest.counts};
}
export function writeLocalBackup(handle=null) {
  const next=()=>performBackup(handle);
  queuedWrites=queuedWrites.then(next,next);
  return queuedWrites.catch(error=>{emit("failed",{error:error?.message||"Backup failed"});throw error;});
}
export function requestLocalBackupNow() {
  if(!serviceReady||typeof window==="undefined") return;
  if(backupTimer) window.clearTimeout(backupTimer);
  backupTimer=window.setTimeout(()=>{backupTimer=null;void writeLocalBackup().catch(()=>{});},850);
}
async function restoreIfEmpty(handle) {
  const [projectCount,pageCount]=await Promise.all([writingDb.projects.count(),writingDb.pages.count()]);
  if(projectCount||pageCount) return {status:"database-has-data"};
  const folder=await handle.getDirectoryHandle(BACKUP_FOLDER_NAME);
  const archive=await folder.getFileHandle(ARCHIVE_FILENAME);
  const files=await readZip(await archive.getFile());
  const manifestBytes=files.get("manifest.json");
  if(!manifestBytes) throw new Error("The backup is missing its manifest.");
  const manifest=JSON.parse(decoder.decode(manifestBytes));
  if(manifest.format!==FORMAT||manifest.version!==VERSION) throw new Error("This is not a supported Writing Studio backup.");
  const readJson=path=>{const bytes=files.get(path);return bytes?JSON.parse(decoder.decode(bytes)):[];};
  const projects=readJson("data/projects.json"), pages=readJson("data/pages.json");
  for(const page of pages) {
    const parsed=new DOMParser().parseFromString(page.content||"","text/html");
    for(const node of parsed.body.querySelectorAll("[src],a[href]")) {
      const attr=node.hasAttribute("src")?"src":"href", source=node.getAttribute(attr)||"";
      if(!source.startsWith("writing-studio-backup-media:")) continue;
      const path=source.slice("writing-studio-backup-media:".length), bytes=files.get(path);
      if(bytes) node.setAttribute(attr,bytesToDataUrl(bytes,mimeFromPath(path)));
    }
    page.content=parsed.body.innerHTML;
  }
  await writingDb.transaction("rw",writingDb.projects,writingDb.pages,async()=>{
    if(projects.length) await writingDb.projects.bulkPut(projects);
    if(pages.length) await writingDb.pages.bulkPut(pages);
  });
  return {status:"restored",projectCount:projects.length,pageCount:pages.length};
}
export async function startLocalBackupSync(onStartupCheckComplete=null) {
  let stopped=false;
  try {
    const handle=await getLocalBackupDirectory();
    if(handle) {
      if(await handle.queryPermission({mode:"readwrite"})==="granted") {
        try {
          const folder=await handle.getDirectoryHandle(BACKUP_FOLDER_NAME);
          await folder.getFileHandle(ARCHIVE_FILENAME);
          await restoreIfEmpty(handle);
        } catch(error) {
          if(error?.name!=="NotFoundError") throw error;
          emit("no-backup-yet",{directoryName:handle.name||""});
        }
      } else emit("permission-required",{directoryName:handle.name||""});
    } else emit(supportsLocalFolderSync()?"not-configured":"browser-unsupported");
  } catch(error) { emit("failed",{error:error?.message||"Backup startup failed"}); }
  if(typeof onStartupCheckComplete==="function") await onStartupCheckComplete();
  if(stopped) return ()=>{};
  subscription=liveQuery(()=>Promise.all([writingDb.projects.toArray(),writingDb.pages.toArray()])).subscribe({
    next:()=>requestLocalBackupNow(),
    error:error=>emit("failed",{error:error?.message||"Backup watcher failed"})
  });
  serviceReady=true;
  return ()=>{
    stopped=true;
    subscription?.unsubscribe(); subscription=null;
    if(backupTimer) window.clearTimeout(backupTimer);
    backupTimer=null; serviceReady=false;
  };
}

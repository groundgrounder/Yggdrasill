import zlib from 'node:zlib';
import {
  buildEpubDocumentEntries,
  buildNovelExportModel,
  renderNovelMarkdown,
  renderNovelText,
} from '../../core/novel.mjs';
import {crc32} from '../../core/sha256.mjs';
import {json, loadNovelTree, writeTextFile} from './fs.mjs';

/**
 * 构建合规 EPUB 3 ZIP 包：
 * - 首条目严格为无压缩 Stored 的 mimetype（无 extra field，UTF-8/ASCII）；
 * - 其余条目使用 DEFLATE 压缩，写入完整本地头、中央目录与 EOCD。
 */
export function buildEpubZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const dataBuf = Buffer.isBuffer(entry.content) ? entry.content : Buffer.from(entry.content, 'utf8');
    const forceStore = entry.store === true;
    const compressed = forceStore ? dataBuf : zlib.deflateRawSync(dataBuf, {level: 9});
    const useDeflate = !forceStore && compressed.length < dataBuf.length;
    const method = useDeflate ? 8 : 0;
    const payload = useDeflate ? compressed : dataBuf;
    const crc = crc32(new Uint8Array(dataBuf.buffer, dataBuf.byteOffset, dataBuf.byteLength));
    const flags = entry.name === 'mimetype' ? 0 : 0x0800;
    const dosTime = 0x0000;
    const dosDate = 0x0021; // 1980-01-01

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(flags, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc >>> 0, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, payload);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE((3 << 8) | 20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(flags, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc >>> 0, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirSize = centralParts.reduce((sum, buf) => sum + buf.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

export async function runExportAction({projectDir, flags, cwd, stdout, fs, path}) {
  const format = String(flags.format ?? '').toLowerCase();
  if (!['md', 'txt', 'epub'].includes(format)) {
    throw new Error(`不支持的导出格式：${flags.format}（支持 md、txt、epub）`);
  }
  const {tree} = await loadNovelTree(fs, path, projectDir);
  const scope = flags.scope ?? 'main';
  const model = buildNovelExportModel(tree, {scope});
  const outPath = path.resolve(cwd, flags.out);

  let bytes = 0;
  let epubEntries = null;
  if (format === 'md') {
    const content = renderNovelMarkdown(model);
    await writeTextFile(fs, path, outPath, content);
    bytes = Buffer.byteLength(content, 'utf8');
  } else if (format === 'txt') {
    const content = renderNovelText(model);
    await writeTextFile(fs, path, outPath, content);
    bytes = Buffer.byteLength(content, 'utf8');
  } else {
    if (!model.flatChapters.length) throw new Error('没有可导出的章节，无法生成 EPUB');
    const docs = buildEpubDocumentEntries(model, {
      bookId: `urn:yggdrasill:novel:${encodeURIComponent(model.meta.title.toWellFormed())}`,
      modifiedIso: new Date().toISOString(),
    });
    const zipBuffer = buildEpubZipBuffer(docs);
    await fs.mkdir(path.dirname(outPath), {recursive: true});
    await fs.writeFile(outPath, zipBuffer);
    bytes = zipBuffer.byteLength;
    epubEntries = docs.map(d => d.name);
  }

  const payload = {
    ok: true,
    format,
    scope: model.meta.scope,
    out: outPath,
    bytes,
    title: model.meta.title,
    stats: model.stats,
    ...(epubEntries ? {entries: epubEntries} : {}),
  };
  if (flags.json) {
    stdout.write(json(payload));
  } else {
    stdout.write(`已导出 ${format.toUpperCase()}：${outPath}（${model.stats.chapters} 章，${model.stats.words} 字，${bytes} 字节）\n`);
  }
  return 0;
}

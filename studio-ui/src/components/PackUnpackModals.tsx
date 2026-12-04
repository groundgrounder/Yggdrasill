import {useEffect, useRef, useState} from 'react';
import {AlertTriangle, FileArchive, FolderOpen, Image, Package, PackageOpen, Plus, Save, Trash2, Upload, X} from 'lucide-react';
import {useStudioBridge} from '../bridge/context';
import type {
  CardFingerprintInspection,
  HostCapabilities,
  LoadedCardCoverInfo,
  PackCardResult,
  UnpackCardResult,
  WorkspaceInfo,
} from '../bridge/types';

const RECENT_FP_STORAGE_KEY = 'ygg-studio:recent-compatible-fingerprints';
const MAX_RECENT_FPS = 6;
const SHA256_RE = /^[0-9a-f]{64}$/;
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function hasPngMagic(bytes: Uint8Array): boolean {
  if (bytes.byteLength < PNG_MAGIC.length) return false;
  for (let i = 0; i < PNG_MAGIC.length; i += 1) {
    if (bytes[i] !== PNG_MAGIC[i]) return false;
  }
  return true;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.byteLength; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * 合并旧成品卡提取出的程序指纹与历史兼容指纹列表（去重，仅保留合法 64 位小写十六进制）。
 */
export function mergeImportedFingerprints(
  current: ReadonlyArray<string>,
  inspected: CardFingerprintInspection,
): {next: string[]; added: string[]; extracted: string[]} {
  const rawList = [inspected.programFingerprint, ...(inspected.compatible ?? [])];
  const extracted: string[] = [];
  for (const raw of rawList) {
    if (typeof raw !== 'string') continue;
    const clean = raw.trim().toLowerCase();
    if (SHA256_RE.test(clean) && !extracted.includes(clean)) {
      extracted.push(clean);
    }
  }
  const next = [...current];
  const added: string[] = [];
  for (const fp of extracted) {
    if (!next.includes(fp)) {
      next.push(fp);
      added.push(fp);
    }
  }
  return {next, added, extracted};
}

/**
 * 剥离 Windows 逐字路径前缀（`\\?\UNC\` / `\\?\`），防止拼接默认解包目录时泄漏逐字前缀。
 */
export function cleanDisplayPath(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('\\\\?\\UNC\\')) {
    return `\\\\${trimmed.slice('\\\\?\\UNC\\'.length)}`;
  }
  if (trimmed.startsWith('\\\\?\\')) {
    return trimmed.slice('\\\\?\\'.length);
  }
  return trimmed;
}

/**
 * 根据成品卡路径推导默认解包输出目录：`<成品卡同级目录>/<去后缀卡名>`。
 * 兼容 POSIX `/` 与 Windows `\` 分隔符，且不产生 `\\?\` 前缀。
 */
export function deriveDefaultUnpackDir(cardPath: string): string {
  const cleaned = cleanDisplayPath(cardPath).replace(/[\\/]+$/, '');
  if (!cleaned) return '';

  const lastSlash = cleaned.lastIndexOf('/');
  const lastBackslash = cleaned.lastIndexOf('\\');
  const sepIdx = Math.max(lastSlash, lastBackslash);
  const sep = lastBackslash > lastSlash ? '\\' : '/';

  const parentDir = sepIdx >= 0 ? cleaned.slice(0, sepIdx) : '';
  const fileName = sepIdx >= 0 ? cleaned.slice(sepIdx + 1) : cleaned;
  const stem = fileName.replace(/\.(?:json|png)$/i, '') || fileName || '世界树角色卡';

  if (!parentDir) {
    return sepIdx === 0 ? `${sep}${stem}` : stem;
  }
  if (/^[a-zA-Z]:$/.test(parentDir)) {
    return `${parentDir}${sep}${stem}`;
  }
  return `${parentDir}${sep}${stem}`;
}

function loadRecentFingerprints(): string[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(RECENT_FP_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string' && SHA256_RE.test(item))
      .slice(0, MAX_RECENT_FPS);
  } catch {
    return [];
  }
}

function saveRecentFingerprints(fps: string[]): string[] {
  const deduped: string[] = [];
  for (const fp of fps) {
    if (SHA256_RE.test(fp) && !deduped.includes(fp)) {
      deduped.push(fp);
    }
    if (deduped.length >= MAX_RECENT_FPS) break;
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(RECENT_FP_STORAGE_KEY, JSON.stringify(deduped));
    }
  } catch {
    // 忽略受限环境存储失败
  }
  return deduped;
}

export interface PackModalProps {
  workspace: WorkspaceInfo | null;
  capabilities?: HostCapabilities | null;
  dirtyFileCount?: number;
  onSaveAllDirty?: () => Promise<boolean>;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

function formatByteSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${bytes} B`;
}

export function PackModal({
  workspace,
  capabilities = null,
  dirtyFileCount = 0,
  onSaveAllDirty,
  onClose,
  onNotify,
}: PackModalProps) {
  const bridge = useStudioBridge();
  const isWebHost = capabilities?.hostKind === 'web';
  const isHttpHost = capabilities?.hostKind === 'http';
  const [compatInput, setCompatInput] = useState('');
  const [compatible, setCompatible] = useState<string[]>([]);
  const [recentFingerprints, setRecentFingerprints] = useState<string[]>(() =>
    loadRecentFingerprints(),
  );
  const [importingFp, setImportingFp] = useState(false);
  const [showHttpFpInput, setShowHttpFpInput] = useState(false);
  const [httpFpCardPath, setHttpFpCardPath] = useState('');
  const [fpImportNote, setFpImportNote] = useState<string | null>(null);

  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const [loadedCover, setLoadedCover] = useState<LoadedCardCoverInfo | null>(null);
  const [useLoadedCover, setUseLoadedCover] = useState(false);
  const [customCover, setCustomCover] = useState<{
    name: string;
    base64: string;
    bytes: number;
  } | null>(null);

  const [outputPath, setOutputPath] = useState('');
  const [running, setRunning] = useState(false);
  const [savingDirty, setSavingDirty] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PackCardResult | null>(null);

  const busy = running || savingDirty || importingFp;
  const activeCover = customCover ?? (useLoadedCover ? loadedCover : null);
  const hasCover = Boolean(activeCover);

  useEffect(() => {
    let cancelled = false;
    if (!bridge.getLoadedCardCover) return;
    void bridge
      .getLoadedCardCover()
      .then(info => {
        if (cancelled) return;
        setLoadedCover(info);
        setUseLoadedCover(Boolean(info));
      })
      .catch(() => {
        if (!cancelled) {
          setLoadedCover(null);
          setUseLoadedCover(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [bridge]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose]);

  const handleSaveAllDirty = async () => {
    if (!onSaveAllDirty || busy) return;
    setSavingDirty(true);
    setError(null);
    try {
      await onSaveAllDirty();
    } finally {
      setSavingDirty(false);
    }
  };

  const rememberFingerprints = (list: string[]) => {
    setRecentFingerprints(prev => saveRecentFingerprints([...list, ...prev]));
  };

  const addFingerprintValue = (raw: string) => {
    const clean = raw.trim().toLowerCase();
    if (!SHA256_RE.test(clean)) {
      setError('兼容程序指纹须为 64 位小写十六进制 SHA-256');
      return false;
    }
    setError(null);
    if (!compatible.includes(clean)) setCompatible(prev => [...prev, clean]);
    rememberFingerprints([clean]);
    return true;
  };

  const addFingerprint = () => {
    if (addFingerprintValue(compatInput)) {
      setCompatInput('');
    }
  };

  const handleImportFromOldCard = async (explicitPath?: string) => {
    if (!bridge.inspectCardFingerprints || busy) return;
    setImportingFp(true);
    setError(null);
    setFpImportNote(null);
    try {
      const inspected = await bridge.inspectCardFingerprints(explicitPath);
      if (!inspected) return;
      const merged = mergeImportedFingerprints(compatible, inspected);
      setCompatible(merged.next);
      if (merged.extracted.length > 0) {
        rememberFingerprints(merged.extracted);
      }
      const sourceLabel = inspected.cardName
        ? `「${inspected.cardName}」${inspected.cardVersion ? `（${inspected.cardVersion}）` : ''}`
        : inspected.sourceName || '旧成品卡';
      const note =
        merged.added.length > 0
          ? `已从 ${sourceLabel} 导入 ${merged.added.length} 个新指纹（卡内共 ${merged.extracted.length} 个）。`
          : `${sourceLabel} 中的 ${merged.extracted.length} 个指纹均已在兼容列表中。`;
      setFpImportNote(note);
      setShowHttpFpInput(false);
      setHttpFpCardPath('');
      onNotify(note, 'ok');
    } catch (err) {
      setError(err instanceof Error ? err.message : '导入旧成品卡指纹失败');
    } finally {
      setImportingFp(false);
    }
  };

  const handleCoverFilePicked = async (file: File | null) => {
    if (!file) return;
    setError(null);
    try {
      const ab = await file.arrayBuffer();
      const bytes = new Uint8Array(ab);
      if (!hasPngMagic(bytes)) {
        setError('所选封面文件不是合法 PNG 图片（文件头缺少 PNG 魔数）');
        return;
      }
      setCustomCover({
        name: file.name,
        base64: uint8ToBase64(bytes),
        bytes: bytes.byteLength,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取封面 PNG 失败');
    }
  };

  const handlePack = async () => {
    setRunning(true);
    setStatusMessage(
      hasCover
        ? '正在校验世界书、打包角色卡并封装封面 PNG…'
        : '正在通过内置引擎校验世界书、干跑开局方案并打包角色卡…',
    );
    setError(null);
    try {
      const res = await bridge.packCard({
        compatible,
        ...(outputPath.trim() ? {outputPath: outputPath.trim()} : {}),
        ...(customCover
          ? {coverPngBase64: customCover.base64}
          : useLoadedCover && loadedCover
            ? {useLoadedCardCover: true, coverPngBase64: loadedCover.base64}
            : {}),
      });
      setResult(res);
      setStatusMessage(null);
      if (compatible.length > 0) {
        rememberFingerprints(compatible);
      }
      onNotify(`角色卡打包成功：${res.manifest.卡ID} ${res.manifest.卡版本}`, 'ok');
    } catch (err) {
      setStatusMessage(null);
      setError(err instanceof Error ? err.message : '打包失败');
    } finally {
      setRunning(false);
    }
  };

  const availableRecent = recentFingerprints.filter(fp => !compatible.includes(fp));

  return (
    <div className="modal-backdrop" onClick={busy ? undefined : onClose}>
      <div className="modal-card" onClick={e => e.stopPropagation()}>
        <div className="modal-head">
          <h3 style={{display: 'flex', alignItems: 'center', gap: 6}}>
            <Package size={16} />
            <span>打包酒馆角色卡</span>
          </h3>
          <button
            type="button"
            className="btn icon-btn btn-ghost"
            disabled={busy}
            onClick={onClose}
          >
            <X size={15} />
          </button>
        </div>

        {dirtyFileCount > 0 && (
          <div className="card pack-dirty-banner" role="status">
            <div style={{display: 'flex', alignItems: 'center', gap: 6}}>
              <AlertTriangle size={15} style={{flexShrink: 0}} />
              <span>
                当前有 <strong>{dirtyFileCount}</strong> 个已打开标签尚未保存，直接打包只会包含磁盘已保存版本。
              </span>
            </div>
            {onSaveAllDirty && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => { void handleSaveAllDirty(); }}
              >
                <Save size={13} />
                <span>{savingDirty ? '保存中…' : '先保存全部'}</span>
              </button>
            )}
          </div>
        )}

        <div className="card" style={{display: 'flex', flexDirection: 'column', gap: 4}}>
          <div>
            项目：<strong>{workspace?.projectName ?? '未知'}</strong>
          </div>
          <div className="muted" style={{fontSize: 12}}>
            卡面.yaml：{workspace?.hasFace ? '已就绪' : '缺失（请先在项目根创建 卡面.yaml）'} ·
            外观目录：{workspace?.hasAppearance ? '已检测到 外观/' : '无（使用内置默认外观）'}
          </div>
        </div>

        <div className="form-field">
          <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8}}>
            <label className="form-label">历史兼容程序指纹（可选，--compatible 64 位 SHA-256）</label>
            {bridge.inspectCardFingerprints && (
              <button
                type="button"
                className="btn btn-sm"
                data-pack-import-fp="true"
                disabled={busy}
                onClick={() => {
                  if (isHttpHost && !bridge.pickPath) {
                    setShowHttpFpInput(v => !v);
                  } else {
                    void handleImportFromOldCard();
                  }
                }}
              >
                <FileArchive size={12} />
                <span>{importingFp ? '读取中…' : '从旧成品卡导入'}</span>
              </button>
            )}
          </div>
          {showHttpFpInput && (
            <div style={{display: 'flex', gap: 6}}>
              <input
                type="text"
                className="input mono"
                placeholder="输入旧成品卡 .json / .png 本地路径…"
                value={httpFpCardPath}
                disabled={busy}
                onChange={e => setHttpFpCardPath(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || !httpFpCardPath.trim()}
                onClick={() => { void handleImportFromOldCard(httpFpCardPath.trim()); }}
              >
                导入
              </button>
            </div>
          )}
          <div style={{display: 'flex', gap: 6}}>
            <input
              type="text"
              className="input mono"
              placeholder="输入 64 位小写十六进制程序指纹…"
              value={compatInput}
              disabled={busy}
              onChange={e => setCompatInput(e.target.value)}
            />
            <button type="button" className="btn" disabled={busy} onClick={addFingerprint}>
              <Plus size={13} />
              <span>添加</span>
            </button>
          </div>
          {fpImportNote && (
            <div className="pack-inline-note" role="status">
              {fpImportNote}
            </div>
          )}
          {availableRecent.length > 0 && (
            <div style={{display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4, alignItems: 'center'}}>
              <span className="muted" style={{fontSize: 11}}>最近使用：</span>
              {availableRecent.map(fp => (
                <button
                  key={fp}
                  type="button"
                  className="btn btn-ghost mono"
                  disabled={busy}
                  style={{fontSize: 11, padding: '2px 6px'}}
                  title={`点击添加 ${fp}`}
                  onClick={() => { addFingerprintValue(fp); }}
                >
                  +{fp.slice(0, 12)}…
                </button>
              ))}
            </div>
          )}
          {compatible.length > 0 && (
            <div style={{display: 'flex', flexDirection: 'column', gap: 4, marginTop: 4}}>
              {compatible.map(fp => (
                <div
                  key={fp}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                    padding: '4px 8px',
                    border: '1px solid var(--border)',
                    borderRadius: 4,
                  }}
                >
                  <span className="mono" style={{fontSize: 11, wordBreak: 'break-all'}}>{fp}</span>
                  <button
                    type="button"
                    className="btn icon-btn btn-ghost"
                    disabled={busy}
                    onClick={() => setCompatible(prev => prev.filter(x => x !== fp))}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="form-field" data-pack-cover-section="true">
          <label className="form-label">封面图（可选，附带封面 PNG 后直接导出 `.png` 成品卡）</label>
          <input
            ref={coverInputRef}
            type="file"
            accept="image/png"
            style={{display: 'none'}}
            onChange={e => {
              const file = e.target.files?.[0] ?? null;
              e.target.value = '';
              void handleCoverFilePicked(file);
            }}
          />
          <div className="pack-cover-box">
            {activeCover ? (
              <div className="pack-cover-preview-row">
                <img
                  className="pack-cover-thumb"
                  src={`data:image/png;base64,${activeCover.base64}`}
                  alt="封面预览"
                />
                <div className="pack-cover-meta">
                  <div className="pack-cover-name" title={activeCover.name}>
                    {customCover ? activeCover.name : `沿用原卡封面：${activeCover.name}`}
                  </div>
                  <div className="muted" style={{fontSize: 11.5}}>
                    PNG · {formatByteSize(activeCover.bytes)} · 导出将写入 <code className="mono">tEXt(chara)</code>
                  </div>
                </div>
                <div style={{display: 'flex', gap: 6, flexShrink: 0}}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={busy}
                    onClick={() => coverInputRef.current?.click()}
                  >
                    <Upload size={12} />
                    <span>更换 PNG</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    disabled={busy}
                    onClick={() => {
                      setCustomCover(null);
                      setUseLoadedCover(false);
                    }}
                  >
                    <Trash2 size={12} />
                    <span>清除</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="pack-cover-empty-row">
                <div style={{display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, color: 'var(--text-muted)'}}>
                  <Image size={15} />
                  <span>未选择封面 PNG，将导出标准 <code className="mono">.json</code> 角色卡</span>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busy}
                  onClick={() => coverInputRef.current?.click()}
                >
                  <Upload size={12} />
                  <span>选择本地封面 PNG</span>
                </button>
              </div>
            )}
            {loadedCover && (
              <label className="modal-checkbox-row" style={{marginTop: 6, fontSize: 12}}>
                <input
                  type="checkbox"
                  checked={!customCover && useLoadedCover}
                  disabled={busy}
                  onChange={e => {
                    if (e.target.checked) {
                      setCustomCover(null);
                      setUseLoadedCover(true);
                    } else {
                      setUseLoadedCover(false);
                    }
                  }}
                />
                <span>沿用当前已打开成品卡的原封面 PNG（{loadedCover.name}）</span>
              </label>
            )}
          </div>
        </div>

        {isWebHost ? (
          <div className="card" style={{fontSize: 12, color: 'var(--text-muted)'}}>
            将在浏览器本地离线打包并自动下载{' '}
            <code className="mono">{hasCover ? '.png' : '.json'}</code> 角色卡（首次打包将按需加载本地打包模块）。
          </div>
        ) : (
          <div className="form-field">
            <label className="form-label">
              输出路径（可选，留空输出至默认导出目录，默认后缀 <code className="mono">{hasCover ? '.png' : '.json'}</code>）
            </label>
            <div style={{display: 'flex', gap: 6}}>
              <input
                type="text"
                className="input mono"
                placeholder={hasCover ? '例如：/tmp/my-card.png' : '例如：/tmp/my-card.json'}
                value={outputPath}
                disabled={busy}
                onChange={e => setOutputPath(e.target.value)}
              />
              {bridge.pickPath && (
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => {
                    void bridge
                      .pickPath?.({
                        kind: hasCover ? 'save-card-png' : 'save-card',
                        defaultPath: outputPath.trim() || undefined,
                      })
                      .then(picked => {
                        if (picked) setOutputPath(picked);
                      })
                      .catch(err => {
                        setError(err instanceof Error ? err.message : '选择输出路径失败');
                      });
                  }}
                >
                  <FolderOpen size={13} />
                  <span>浏览</span>
                </button>
              )}
            </div>
            {hasCover && /\.json$/i.test(outputPath.trim()) && (
              <div className="muted" style={{fontSize: 11.5}}>
                已附带封面 PNG，导出时将自动使用 <code className="mono">.png</code> 后缀保存成品卡。
              </div>
            )}
          </div>
        )}

        {running && statusMessage && (
          <div className="card" style={{borderColor: 'var(--accent)', fontSize: 12.5}}>
            {statusMessage}
          </div>
        )}

        {error && <div className="card" style={{borderColor: 'var(--err)', color: 'var(--err)'}}>{error}</div>}

        {result && (
          <div className="card" style={{borderColor: 'var(--accent)', display: 'flex', flexDirection: 'column', gap: 5}}>
            <strong style={{color: 'var(--accent-text)'}}>打包完成</strong>
            <div className="mono" style={{fontSize: 11.5, wordBreak: 'break-all'}}>
              {isWebHost ? '下载文件：' : '输出路径：'}
              {result.outputPath}
              {typeof result.bytes === 'number' ? `（${formatByteSize(result.bytes)}）` : ''}
            </div>
            <div className="mono" style={{fontSize: 11.5, wordBreak: 'break-all'}}>世界书哈希：{result.manifest.世界书哈希}</div>
            <div className="mono" style={{fontSize: 11.5, wordBreak: 'break-all'}}>程序指纹：{result.manifest.程序指纹}</div>
            <div className="muted" style={{fontSize: 12}}>
              世界书文件 {result.worldbookFiles} 份 · 程序文件 {result.programFiles} 份 ·
              兼容旧程序 {result.manifest.兼容程序.length} 个 ·
              脚本字符数 {result.scriptChars.toLocaleString()}
            </div>
          </div>
        )}

        <div style={{display: 'flex', justifyContent: 'flex-end', gap: 8}}>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>关闭</button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !workspace?.hasFace}
            onClick={() => { void handlePack(); }}
          >
            <Package size={13} />
            <span>{running ? '打包中…' : '执行打包'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export interface OpenCardModalProps {
  initialCardPath?: string;
  onClose: () => void;
  onUnpackedAndOpen: (outputDir: string, result: UnpackCardResult) => Promise<void> | void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export function OpenCardModal({
  initialCardPath = '',
  onClose,
  onUnpackedAndOpen,
  onNotify,
}: OpenCardModalProps) {
  const bridge = useStudioBridge();
  const initialClean = cleanDisplayPath(initialCardPath);
  const [cardPath, setCardPath] = useState(initialClean);
  const [outputDir, setOutputDir] = useState(() => deriveDefaultUnpackDir(initialClean));
  const [outputCustomized, setOutputCustomized] = useState(false);
  const [force, setForce] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !running) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [running, onClose]);

  const updateCardPath = (nextRaw: string) => {
    const clean = cleanDisplayPath(nextRaw);
    setCardPath(clean);
    if (!outputCustomized || !outputDir.trim()) {
      setOutputDir(deriveDefaultUnpackDir(clean));
    }
  };

  const handleUnpackAndOpen = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await bridge.unpackCard({
        cardPath: cardPath.trim(),
        outputDir: outputDir.trim(),
        force,
      });
      await onUnpackedAndOpen(res.outputDir, res);
      onNotify(
        `已解包并打开「${res.cardInfo.名称}」（${res.worldbookFiles} 份世界书文件）`,
        'ok',
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '解包并打开成品卡失败');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={running ? undefined : onClose}>
      <div className="modal-card" onClick={e => e.stopPropagation()}>
        <div className="modal-head">
          <h3 style={{display: 'flex', alignItems: 'center', gap: 6}}>
            <FileArchive size={16} />
            <span>打开成品卡</span>
          </h3>
          <button
            type="button"
            className="btn icon-btn btn-ghost"
            disabled={running}
            onClick={onClose}
          >
            <X size={15} />
          </button>
        </div>

        <div className="muted" style={{fontSize: 12}}>
          将静态校验成品卡世界书哈希并解包到本地目录，完成后自动切换进入可编辑项目工作区。
        </div>

        <div className="form-field">
          <label className="form-label">已选成品卡（JSON 或 PNG）</label>
          <div style={{display: 'flex', gap: 6}}>
            <input
              type="text"
              className="input mono"
              placeholder="选择或输入世界树成品卡 JSON / PNG 路径…"
              value={cardPath}
              disabled={running}
              onChange={e => updateCardPath(e.target.value)}
            />
            {bridge.pickPath && (
              <button
                type="button"
                className="btn"
                disabled={running}
                onClick={() => {
                  void bridge
                    .pickPath?.({kind: 'open-card', defaultPath: cardPath.trim() || undefined})
                    .then(picked => {
                      if (picked) updateCardPath(picked);
                    })
                    .catch(err => {
                      setError(err instanceof Error ? err.message : '选择成品卡失败');
                    });
                }}
              >
                <FolderOpen size={13} />
                <span>浏览</span>
              </button>
            )}
          </div>
        </div>

        <div className="form-field">
          <label className="form-label">解包输出目录（默认与成品卡同级）</label>
          <div style={{display: 'flex', gap: 6}}>
            <input
              type="text"
              className="input mono"
              placeholder="输入本地解包输出目录路径…"
              value={outputDir}
              disabled={running}
              onChange={e => {
                setOutputCustomized(true);
                setOutputDir(e.target.value);
              }}
            />
            {bridge.pickPath && (
              <button
                type="button"
                className="btn"
                disabled={running}
                onClick={() => {
                  void bridge
                    .pickPath?.({
                      kind: 'open-directory',
                      defaultPath: outputDir.trim() || undefined,
                    })
                    .then(picked => {
                      if (picked) {
                        setOutputCustomized(true);
                        setOutputDir(cleanDisplayPath(picked));
                      }
                    })
                    .catch(err => {
                      setError(err instanceof Error ? err.message : '选择输出目录失败');
                    });
                }}
              >
                <FolderOpen size={13} />
                <span>浏览</span>
              </button>
            )}
          </div>
        </div>

        <label className="modal-checkbox-row">
          <input
            type="checkbox"
            checked={force}
            disabled={running}
            onChange={e => setForce(e.target.checked)}
          />
          <span>目标目录非空时覆写还原文件（--force，仅清理 世界书/ 与 外观/）</span>
        </label>

        {running && (
          <div className="card" style={{borderColor: 'var(--accent)', fontSize: 12.5}}>
            正在静态校验成品卡世界书哈希、原子还原目录并载入工作区…
          </div>
        )}

        {error && (
          <div className="card" style={{borderColor: 'var(--err)', color: 'var(--err)'}}>
            {error}
          </div>
        )}

        <div style={{display: 'flex', justifyContent: 'flex-end', gap: 8}}>
          <button type="button" className="btn" disabled={running} onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={running || !cardPath.trim() || !outputDir.trim()}
            onClick={() => { void handleUnpackAndOpen(); }}
          >
            <PackageOpen size={13} />
            <span>{running ? '解包并打开中…' : '解包并打开'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

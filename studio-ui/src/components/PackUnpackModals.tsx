import {useEffect, useState} from 'react';
import {AlertTriangle, FileArchive, FolderOpen, Package, PackageOpen, Plus, Save, Trash2, X} from 'lucide-react';
import {useStudioBridge} from '../bridge/context';
import type {
  HostCapabilities,
  PackCardResult,
  UnpackCardResult,
  WorkspaceInfo,
} from '../bridge/types';

const RECENT_FP_STORAGE_KEY = 'ygg-studio:recent-compatible-fingerprints';
const MAX_RECENT_FPS = 6;
const SHA256_RE = /^[0-9a-f]{64}$/;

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
  const [compatInput, setCompatInput] = useState('');
  const [compatible, setCompatible] = useState<string[]>([]);
  const [recentFingerprints, setRecentFingerprints] = useState<string[]>(() =>
    loadRecentFingerprints(),
  );
  const [outputPath, setOutputPath] = useState('');
  const [running, setRunning] = useState(false);
  const [savingDirty, setSavingDirty] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PackCardResult | null>(null);

  const busy = running || savingDirty;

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

  const handlePack = async () => {
    setRunning(true);
    setStatusMessage('正在通过内置引擎校验世界书、干跑开局方案并打包角色卡…');
    setError(null);
    try {
      const res = await bridge.packCard({
        compatible,
        ...(outputPath.trim() ? {outputPath: outputPath.trim()} : {}),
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
          <label className="form-label">历史兼容程序指纹（可选，--compatible 64 位 SHA-256）</label>
          <div style={{display: 'flex', gap: 6}}>
            <input
              type="text"
              className="input mono"
              placeholder="输入 64 位小写十六进制程序指纹…"
              value={compatInput}
              disabled={running}
              onChange={e => setCompatInput(e.target.value)}
            />
            <button type="button" className="btn" disabled={running} onClick={addFingerprint}>
              <Plus size={13} />
              <span>添加</span>
            </button>
          </div>
          {availableRecent.length > 0 && (
            <div style={{display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4, alignItems: 'center'}}>
              <span className="muted" style={{fontSize: 11}}>最近使用：</span>
              {availableRecent.map(fp => (
                <button
                  key={fp}
                  type="button"
                  className="btn btn-ghost mono"
                  disabled={running}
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
                    disabled={running}
                    onClick={() => setCompatible(prev => prev.filter(x => x !== fp))}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {isWebHost ? (
          <div className="card" style={{fontSize: 12, color: 'var(--text-muted)'}}>
            将在浏览器本地离线打包并自动下载 <code className="mono">.json</code> 角色卡（首次打包将按需加载本地打包模块）。
          </div>
        ) : (
          <div className="form-field">
            <label className="form-label">输出路径（可选，留空输出至默认导出目录）</label>
            <div style={{display: 'flex', gap: 6}}>
              <input
                type="text"
                className="input mono"
                placeholder="例如：/tmp/my-card.json"
                value={outputPath}
                disabled={running}
                onChange={e => setOutputPath(e.target.value)}
              />
              {bridge.pickPath && (
                <button
                  type="button"
                  className="btn"
                  disabled={running}
                  onClick={() => {
                    void bridge
                      .pickPath?.({kind: 'save-card', defaultPath: outputPath.trim() || undefined})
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

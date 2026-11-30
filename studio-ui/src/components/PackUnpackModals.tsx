import {useState} from 'react';
import {FolderOpen, Package, PackageOpen, Plus, Trash2, X} from 'lucide-react';
import {useStudioBridge} from '../bridge/context';
import type {PackCardResult, UnpackCardResult, WorkspaceInfo} from '../bridge/types';

export interface PackModalProps {
  workspace: WorkspaceInfo | null;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export function PackModal({workspace, onClose, onNotify}: PackModalProps) {
  const bridge = useStudioBridge();
  const [compatInput, setCompatInput] = useState('');
  const [compatible, setCompatible] = useState<string[]>([]);
  const [outputPath, setOutputPath] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PackCardResult | null>(null);

  const addFingerprint = () => {
    const clean = compatInput.trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(clean)) {
      setError('兼容程序指纹须为 64 位小写十六进制 SHA-256');
      return;
    }
    setError(null);
    if (!compatible.includes(clean)) setCompatible(prev => [...prev, clean]);
    setCompatInput('');
  };

  const handlePack = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await bridge.packCard({
        compatible,
        ...(outputPath.trim() ? {outputPath: outputPath.trim()} : {}),
      });
      setResult(res);
      onNotify(`角色卡打包成功：${res.manifest.卡ID} ${res.manifest.卡版本}`, 'ok');
    } catch (err) {
      setError(err instanceof Error ? err.message : '打包失败');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={e => e.stopPropagation()}>
        <div className="modal-head">
          <h3 style={{display: 'flex', alignItems: 'center', gap: 6}}>
            <Package size={16} />
            <span>打包酒馆角色卡</span>
          </h3>
          <button type="button" className="btn icon-btn btn-ghost" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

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
              onChange={e => setCompatInput(e.target.value)}
            />
            <button type="button" className="btn" onClick={addFingerprint}>
              <Plus size={13} />
              <span>添加</span>
            </button>
          </div>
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
                    onClick={() => setCompatible(prev => prev.filter(x => x !== fp))}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="form-field">
          <label className="form-label">输出路径（可选，留空输出至 adapter/dist/）</label>
          <div style={{display: 'flex', gap: 6}}>
            <input
              type="text"
              className="input mono"
              placeholder="例如：/tmp/my-card.json"
              value={outputPath}
              onChange={e => setOutputPath(e.target.value)}
            />
            {bridge.pickPath && (
              <button
                type="button"
                className="btn"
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

        {error && <div className="card" style={{borderColor: 'var(--err)', color: 'var(--err)'}}>{error}</div>}

        {result && (
          <div className="card" style={{borderColor: 'var(--accent)', display: 'flex', flexDirection: 'column', gap: 5}}>
            <strong style={{color: 'var(--accent-text)'}}>打包完成</strong>
            <div className="mono" style={{fontSize: 11.5, wordBreak: 'break-all'}}>输出路径：{result.outputPath}</div>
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
          <button type="button" className="btn" onClick={onClose}>关闭</button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={running || !workspace?.hasFace}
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

export interface UnpackModalProps {
  onClose: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export function UnpackModal({onClose, onNotify}: UnpackModalProps) {
  const bridge = useStudioBridge();
  const [cardPath, setCardPath] = useState('');
  const [outputDir, setOutputDir] = useState('');
  const [force, setForce] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<UnpackCardResult | null>(null);

  const handleUnpack = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await bridge.unpackCard({
        cardPath: cardPath.trim(),
        outputDir: outputDir.trim(),
        force,
      });
      setResult(res);
      onNotify(`解包完成：${res.cardInfo.名称}（${res.worldbookFiles} 份世界书文件）`, 'ok');
    } catch (err) {
      setError(err instanceof Error ? err.message : '解包失败');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={e => e.stopPropagation()}>
        <div className="modal-head">
          <h3 style={{display: 'flex', alignItems: 'center', gap: 6}}>
            <PackageOpen size={16} />
            <span>解包世界树角色卡</span>
          </h3>
          <button type="button" className="btn icon-btn btn-ghost" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="form-field">
          <label className="form-label">成品卡路径（JSON 或 PNG）</label>
          <div style={{display: 'flex', gap: 6}}>
            <input
              type="text"
              className="input mono"
              placeholder="输入世界树成品卡 JSON / PNG 路径…"
              value={cardPath}
              onChange={e => setCardPath(e.target.value)}
            />
            {bridge.pickPath && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  void bridge
                    .pickPath?.({kind: 'open-card', defaultPath: cardPath.trim() || undefined})
                    .then(picked => {
                      if (picked) setCardPath(picked);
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
          <label className="form-label">解包输出目录</label>
          <div style={{display: 'flex', gap: 6}}>
            <input
              type="text"
              className="input mono"
              placeholder="输入本地输出目录路径…"
              value={outputDir}
              onChange={e => setOutputDir(e.target.value)}
            />
            {bridge.pickPath && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  void bridge
                    .pickPath?.({kind: 'open-directory', defaultPath: outputDir.trim() || undefined})
                    .then(picked => {
                      if (picked) setOutputDir(picked);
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

        <label style={{display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12}}>
          <input type="checkbox" checked={force} onChange={e => setForce(e.target.checked)} />
          <span>目标目录非空时覆写还原文件（--force，仅清理 世界书/ 与 外观/）</span>
        </label>

        {error && <div className="card" style={{borderColor: 'var(--err)', color: 'var(--err)'}}>{error}</div>}

        {result && (
          <div className="card" style={{borderColor: 'var(--accent)', display: 'flex', flexDirection: 'column', gap: 5}}>
            <strong style={{color: 'var(--accent-text)'}}>
              解包成功：{result.cardInfo.名称}（{result.cardInfo.卡ID} {result.cardInfo.卡版本}）
            </strong>
            <div className="mono" style={{fontSize: 11.5, wordBreak: 'break-all'}}>输出目录：{result.outputDir}</div>
            <div className="mono" style={{fontSize: 11.5, wordBreak: 'break-all'}}>已核验世界书哈希：{result.worldbookHash}</div>
            <div className="muted" style={{fontSize: 12}}>
              格式 {result.format.toUpperCase()} · 世界书 {result.worldbookFiles} 份 ·
              主题 {result.themeCount} 套 · 共写入 {result.writtenFiles.length} 个文件
            </div>
          </div>
        )}

        <div style={{display: 'flex', justifyContent: 'flex-end', gap: 8}}>
          <button type="button" className="btn" onClick={onClose}>关闭</button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={running || !cardPath.trim() || !outputDir.trim()}
            onClick={() => { void handleUnpack(); }}
          >
            <PackageOpen size={13} />
            <span>{running ? '解包中…' : '执行解包'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

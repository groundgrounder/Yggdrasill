import {useEffect, useState} from 'react';
import {Pencil, Plus, Settings2, Trash2, X} from 'lucide-react';
import type {TerminalProfile} from '../bridge/types';
import {
  formatArgsInput,
  formatEnvInput,
  parseArgsInput,
  parseEnvInput,
} from '../utils/terminalProfiles';

export interface TerminalProfileModalProps {
  profiles: TerminalProfile[];
  onSaveProfiles: (nextProfiles: TerminalProfile[]) => Promise<TerminalProfile[]>;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export function TerminalProfileModal({
  profiles,
  onSaveProfiles,
  onClose,
  onNotify,
}: TerminalProfileModalProps) {
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [formName, setFormName] = useState('');
  const [formCommand, setFormCommand] = useState('');
  const [formArgs, setFormArgs] = useState('');
  const [formEnv, setFormEnv] = useState('');
  const [formCwd, setFormCwd] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [savingProfiles, setSavingProfiles] = useState(false);

  const resetForm = () => {
    setEditingProfileId(null);
    setFormName('');
    setFormCommand('');
    setFormArgs('');
    setFormEnv('');
    setFormCwd('');
    setFormError(null);
  };

  const closeProfileModal = () => {
    if (savingProfiles) return;
    resetForm();
    onClose();
  };

  useEffect(() => {
    if (savingProfiles) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key !== 'Escape') return;
      event.preventDefault();
      closeProfileModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const startEditProfile = (profile: TerminalProfile) => {
    setEditingProfileId(profile.id);
    setFormName(profile.name);
    setFormCommand(profile.command);
    setFormArgs(formatArgsInput(profile.args));
    setFormEnv(formatEnvInput(profile.env));
    setFormCwd(profile.cwd ?? '');
    setFormError(null);
  };

  const handleSaveProfileForm = async () => {
    const name = formName.trim();
    const command = formCommand.trim();
    if (!name || !command) {
      const msg = '请填写配置档名称与可执行命令';
      setFormError(msg);
      onNotify(msg, 'err');
      return;
    }

    let parsedArgs: string[];
    try {
      parsedArgs = parseArgsInput(formArgs);
    } catch (error) {
      const msg = error instanceof Error ? error.message : '启动参数格式错误';
      setFormError(msg);
      onNotify(msg, 'err');
      return;
    }

    const parsedEnvResult = parseEnvInput(formEnv);
    if (parsedEnvResult.error) {
      setFormError(parsedEnvResult.error);
      onNotify(parsedEnvResult.error, 'err');
      return;
    }

    const cwd = formCwd.trim();
    const nextEntry: TerminalProfile = {
      id: editingProfileId ?? `custom-${Date.now().toString(36)}`,
      name,
      command,
      args: parsedArgs,
      env: parsedEnvResult.env,
      ...(cwd ? {cwd} : {}),
      builtin: false,
    };

    const isEditing = editingProfileId !== null;
    const nextProfiles: TerminalProfile[] = isEditing
      ? profiles.map(p => (p.id === editingProfileId && !p.builtin ? nextEntry : p))
      : [...profiles, nextEntry];

    setFormError(null);
    setSavingProfiles(true);
    try {
      await onSaveProfiles(nextProfiles);
      resetForm();
      onNotify(isEditing ? `已更新终端配置档：${name}` : `已保存终端配置档：${name}`, 'ok');
    } catch (error) {
      const msg = error instanceof Error ? error.message : '保存终端配置档失败';
      setFormError(msg);
      onNotify(msg, 'err');
    } finally {
      setSavingProfiles(false);
    }
  };

  const handleDeleteProfile = async (profileId: string) => {
    const nextProfiles = profiles.filter(p => p.id !== profileId || p.builtin);
    if (editingProfileId === profileId) {
      resetForm();
    }
    setSavingProfiles(true);
    try {
      await onSaveProfiles(nextProfiles);
      onNotify('已删除自定义终端配置档', 'ok');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '删除终端配置档失败', 'err');
    } finally {
      setSavingProfiles(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="管理终端配置档"
      onClick={closeProfileModal}
    >
      <div className="modal-card terminal-profile-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-head">
          <h3 style={{display: 'flex', alignItems: 'center', gap: 6}}>
            <Settings2 size={15} />
            <span>管理终端配置档</span>
          </h3>
          <button
            type="button"
            className="btn icon-btn btn-ghost"
            disabled={savingProfiles}
            onClick={closeProfileModal}
            aria-label="关闭"
          >
            <X size={14} />
          </button>
        </div>

        <div className="terminal-profile-list">
          {profiles.map(p => {
            const envCount = p.env ? Object.keys(p.env).length : 0;
            const isEditingThis = editingProfileId === p.id;
            return (
              <div
                key={p.id}
                className={`card profile-row${isEditingThis ? ' profile-row-editing' : ''}`}
              >
                <div className="terminal-profile-meta">
                  <div style={{display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap'}}>
                    <strong>{p.name}</strong>
                    {p.builtin && <span className="badge">内置</span>}
                    {!p.builtin && envCount > 0 && (
                      <span className="badge">环境变量 {envCount} 项</span>
                    )}
                  </div>
                  <div className="mono muted terminal-profile-summary">
                    {p.builtin
                      ? '系统登录 Shell（自动加载登录 PATH 与环境）'
                      : `${p.command}${p.args.length ? ` ${formatArgsInput(p.args)}` : ''}`}
                  </div>
                  {!p.builtin && p.cwd && (
                    <div className="mono muted terminal-profile-cwd">
                      工作目录：{p.cwd}
                    </div>
                  )}
                </div>
                {!p.builtin && (
                  <div className="terminal-profile-actions">
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={savingProfiles}
                      onClick={() => startEditProfile(p)}
                      title="编辑此自定义配置档"
                    >
                      <Pencil size={12} />
                      <span>编辑</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={savingProfiles}
                      onClick={() => { void handleDeleteProfile(p.id); }}
                      title="删除此自定义配置档"
                    >
                      <Trash2 size={12} />
                      <span>删除</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="card terminal-profile-form">
          <div className="terminal-profile-form-head">
            <span style={{fontWeight: 600, fontSize: 12.5}}>
              {editingProfileId ? '编辑自定义配置档' : '新增自定义配置档'}
            </span>
            {editingProfileId && (
              <button
                type="button"
                className="btn btn-ghost"
                disabled={savingProfiles}
                onClick={resetForm}
              >
                取消编辑
              </button>
            )}
          </div>

          {formError && (
            <div className="terminal-profile-error" role="alert">
              {formError}
            </div>
          )}

          <div className="form-field">
            <label className="form-label">名称（必填）</label>
            <input
              type="text"
              className="input"
              placeholder="例如：我的 Agent / 自定义 CLI"
              value={formName}
              onChange={e => setFormName(e.target.value)}
            />
          </div>

          <div className="form-field">
            <label className="form-label">可执行命令（必填，支持裸命令名或绝对路径，自动按登录环境 PATH 解析）</label>
            <input
              type="text"
              className="input mono"
              placeholder="例如：my-cli 或 /opt/homebrew/bin/my-cli"
              value={formCommand}
              onChange={e => setFormCommand(e.target.value)}
            />
          </div>

          <div className="form-field">
            <label className="form-label">启动参数（可选，支持单引号/双引号包裹含空格参数，纯 argv 启动）</label>
            <input
              type="text"
              className="input mono"
              placeholder='例如：--model default --prompt "hello world"'
              value={formArgs}
              onChange={e => setFormArgs(e.target.value)}
            />
          </div>

          <div className="form-field">
            <label className="form-label">自定义环境变量（可选，每行 KEY=VALUE，忽略空行与 # 注释行）</label>
            <textarea
              className="input mono terminal-profile-env-textarea"
              rows={3}
              placeholder={'# 示例：\nNO_COLOR=1\nLOG_LEVEL=debug'}
              value={formEnv}
              onChange={e => setFormEnv(e.target.value)}
            />
          </div>

          <div className="form-field">
            <label className="form-label">工作目录（可选，留空默认使用当前打开的项目目录）</label>
            <input
              type="text"
              className="input mono"
              placeholder="留空则默认使用当前打开的项目目录"
              value={formCwd}
              onChange={e => setFormCwd(e.target.value)}
            />
          </div>

          <div style={{display: 'flex', justifyContent: 'flex-end', gap: 8}}>
            {editingProfileId && (
              <button
                type="button"
                className="btn btn-ghost"
                disabled={savingProfiles}
                onClick={resetForm}
              >
                取消
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              disabled={savingProfiles || !formName.trim() || !formCommand.trim()}
              onClick={() => { void handleSaveProfileForm(); }}
            >
              {editingProfileId ? <Pencil size={13} /> : <Plus size={13} />}
              <span>{editingProfileId ? '保存修改' : '添加配置档'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// 零端口 stdin/stdout NDJSON JSON-RPC 域引擎工作进程（M2 桌面壳复用 M1 域内核）。
// 仅通过标准输入/输出收发单行 JSON，不监听任何 TCP 端口；所有非协议日志一律导向 stderr。
import readline from 'node:readline';
import defaultFs from 'node:fs/promises';
import defaultPath from 'node:path';
import {unpackCard as runUnpackCard, UnpackError} from '../../adapter/unpack.mjs';
import {isMap, isText} from '../../core/utils.mjs';
import {assertNoDangerousKeys, createStudioWorkspace, StudioError} from './workspace.mjs';

// 防止任何下游模块误写 stdout 破坏 NDJSON 帧边界
console.log = (...args) => {
  console.error(...args);
};

let activeWorkspace = null;

function serializeError(error) {
  if (error instanceof StudioError) {
    return {
      message: error.message,
      status: error.status ?? 400,
      code: error.code ?? 'studio.error',
    };
  }
  if (error instanceof UnpackError) {
    return {
      message: error.message,
      status: 400,
      code: error.code ?? 'unpack.failed',
    };
  }
  return {
    message: error instanceof Error ? error.message : String(error),
    status: typeof error?.status === 'number' ? error.status : 500,
    code: typeof error?.code === 'string' ? error.code : 'engine.internal_error',
  };
}

function requireWorkspace() {
  if (!activeWorkspace) {
    throw new StudioError('当前尚未打开工作区', 400, 'workspace.not_open');
  }
  return activeWorkspace;
}

async function dispatch(method, rawParams) {
  const params = rawParams === undefined || rawParams === null ? {} : rawParams;
  if (typeof params === 'object') {
    assertNoDangerousKeys(params);
  }

  switch (method) {
    case 'ping':
      return {pong: true, pid: process.pid};

    case 'shutdown':
      return {shutdown: true};

    case 'closeWorkspace':
      activeWorkspace = null;
      return {closed: true};

    case 'openWorkspace': {
      if (!isMap(params) || !isText(params.path)) {
        throw new StudioError('openWorkspace 缺少 path 参数', 400, 'workspace.missing_target');
      }
      const mode = params.mode === 'card' ? 'card' : 'directory';
      const ws = await createStudioWorkspace({
        ...(mode === 'card' ? {card: params.path} : {worldbook: params.path}),
        readonly: typeof params.readonly === 'boolean' ? params.readonly : null,
        allowExampleWrite: params.allowExampleWrite === true,
      });
      activeWorkspace = ws;
      const info = await ws.getWorkspace();
      return {
        info,
        mode: ws.mode,
        projectName: ws.projectName,
        projectRoot: ws.projectRoot,
        worldbookPath: ws.worldbookPath,
        readonly: ws.readonly,
      };
    }

    case 'getWorkspace':
      return activeWorkspace ? activeWorkspace.getWorkspace() : null;

    case 'listFiles':
      return requireWorkspace().listFiles();

    case 'readFile': {
      const ws = requireWorkspace();
      if (!isMap(params) || !isText(params.path)) {
        throw new StudioError('readFile 缺少 path 参数', 400, 'path.empty');
      }
      return ws.readFile(params.path);
    }

    case 'createFile': {
      const ws = requireWorkspace();
      if (!isMap(params) || !isText(params.path) || typeof params.content !== 'string') {
        throw new StudioError('createFile 缺少 path 或 content 参数', 400, 'path.empty');
      }
      return ws.createFile(params.path, params.content);
    }

    case 'createFiles': {
      const ws = requireWorkspace();
      return ws.createFiles(params?.files);
    }

    case 'renamePath': {
      const ws = requireWorkspace();
      if (!isMap(params) || !isText(params.from) || !isText(params.to)) {
        throw new StudioError('renamePath 缺少 from 或 to 参数', 400, 'path.empty');
      }
      return ws.renamePath(params.from, params.to);
    }

    case 'deletePath': {
      const ws = requireWorkspace();
      if (!isMap(params) || !isText(params.path)) {
        throw new StudioError('deletePath 缺少 path 参数', 400, 'path.empty');
      }
      return ws.deletePath(params.path);
    }

    case 'inspectCardFingerprints': {
      const ws = requireWorkspace();
      return ws.inspectCardFingerprints(params?.cardPath);
    }

    case 'runFormatWorldbook':
      return requireWorkspace().runFormatWorldbook(params);

    case 'runMigrateWorldbook':
      return requireWorkspace().runMigrateWorldbook(params);

    case 'searchFiles': {
      const ws = requireWorkspace();
      return ws.searchFiles(typeof params?.query === 'string' ? params.query : '');
    }

    case 'formatYaml': {
      const ws = requireWorkspace();
      if (!isMap(params) || typeof params.content !== 'string') {
        throw new StudioError('formatYaml 缺少 content 参数', 400, 'format.invalid_content');
      }
      return ws.formatYaml(params.content, isText(params.path) ? params.path : null);
    }

    case 'runCheck':
      return requireWorkspace().runCheck();

    case 'getViewSnapshot':
      return requireWorkspace().getViewSnapshot();

    case 'getLocalRelations': {
      const ws = requireWorkspace();
      return ws.getLocalRelations(params?.eventId, params?.depth);
    }

    case 'runWhatIf':
      return requireWorkspace().runWhatIf(params);

    case 'previewContext':
      return requireWorkspace().previewContext(params);

    case 'exportEventTreeMarkdown':
      return requireWorkspace().exportEventTreeMarkdown();

    case 'inspectThemes':
      return requireWorkspace().inspectThemes();

    case 'packCard':
      return requireWorkspace().packCard(params);

    case 'unpackCard': {
      if (activeWorkspace) {
        return activeWorkspace.unpackCard(params);
      }
      if (!isMap(params)) throw new StudioError('解包参数须为对象', 400, 'unpack.invalid');
      if (!isText(params.cardPath)) throw new StudioError('请提供成品卡文件路径', 400, 'unpack.missing_card');
      if (!isText(params.outputDir)) throw new StudioError('请提供解包输出目录', 400, 'unpack.missing_output');
      const resolvedOut = defaultPath.resolve(params.outputDir.trim());
      const result = await runUnpackCard(params.cardPath.trim(), resolvedOut, {
        force: params.force === true,
        fs: defaultFs,
        path: defaultPath,
      });
      return {
        ok: true,
        outputDir: result.输出目录,
        format: result.格式,
        cardInfo: result.卡信息,
        worldbookFiles: result.世界书文件数,
        hasSettings: result.含运行参数,
        themeCount: result.主题数,
        hasCover: result.已提取封面,
        worldbookHash: result.世界书哈希,
        writtenFiles: result.已写入文件,
      };
    }

    default:
      throw new StudioError(`未知域引擎方法：${String(method)}`, 404, 'engine.unknown_method');
  }
}

function writeFrame(payload) {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

let queue = Promise.resolve();

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', rawLine => {
  const line = rawLine.trim();
  if (!line) return;
  queue = queue.then(async () => {
    let req;
    try {
      req = JSON.parse(line);
    } catch {
      writeFrame({
        id: null,
        ok: false,
        error: {message: '非法 JSON 请求帧', status: 400, code: 'rpc.invalid_json'},
      });
      return;
    }

    const id = req?.id ?? null;
    const method = req?.method;
    if (typeof method !== 'string' || !method) {
      writeFrame({
        id,
        ok: false,
        error: {message: '请求帧缺少 method 字段', status: 400, code: 'rpc.invalid_request'},
      });
      return;
    }

    try {
      const result = await dispatch(method, req.params);
      writeFrame({id, ok: true, result});
      if (method === 'shutdown') {
        rl.close();
        process.exit(0);
      }
    } catch (error) {
      writeFrame({id, ok: false, error: serializeError(error)});
    }
  });
});

rl.on('close', () => {
  queue.finally(() => {
    process.exit(0);
  });
});

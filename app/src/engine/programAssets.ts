// 按需懒加载构建期采集的 40 个程序文件与预打包 yaml，保持独立分块 ygg-pack-assets，不拖慢冷启动。
import {PROGRAM_TEMPLATES} from '../../../adapter/manifest.mjs';

export interface ProgramAssetEntry {
  路径: string;
  长度: number;
  SHA256: string;
  text: string;
}

export interface ProgramAssetsBundle {
  programVersion: string;
  programFingerprint: string;
  program: ProgramAssetEntry[];
  yamlBundle: string;
}

let cachedPromise: Promise<ProgramAssetsBundle> | null = null;

export function loadProgramAssets(): Promise<ProgramAssetsBundle> {
  if (!cachedPromise) {
    cachedPromise = import('./program-assets.generated.json').then(
      mod => (mod.default ?? mod) as ProgramAssetsBundle,
    );
  }
  return cachedPromise;
}

export async function loadProtocolTemplates(): Promise<Record<string, string>> {
  const assets = await loadProgramAssets();
  const byPath = new Map(assets.program.map(item => [item.路径, item.text]));
  const result: Record<string, string> = {};
  for (const name of PROGRAM_TEMPLATES) {
    const text = byPath.get(`templates/${name}.txt`);
    if (typeof text !== 'string') {
      throw new Error(`程序资源缺少协议模板：templates/${name}.txt`);
    }
    result[name] = text;
  }
  return result;
}

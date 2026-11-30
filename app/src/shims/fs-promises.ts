// 浏览器零 Node 运行时 node:fs/promises 防护垫片：禁止隐式触碰真实磁盘，所有核心调用均须显式传入内存虚拟 FS {fs, path}。
function unsupported(op: string): never {
  const err = new Error(
    `零 Node 浏览器运行时禁止直接调用 node:fs/promises.${op}()，请显式传入内存虚拟文件系统 {fs, path}`,
  );
  (err as Error & {code?: string}).code = 'ENOSYS';
  throw err;
}

export async function readFile(): Promise<never> {
  return unsupported('readFile');
}
export async function writeFile(): Promise<never> {
  return unsupported('writeFile');
}
export async function readdir(): Promise<never> {
  return unsupported('readdir');
}
export async function stat(): Promise<never> {
  return unsupported('stat');
}
export async function lstat(): Promise<never> {
  return unsupported('lstat');
}
export async function realpath(): Promise<never> {
  return unsupported('realpath');
}
export async function access(): Promise<never> {
  return unsupported('access');
}
export async function mkdir(): Promise<never> {
  return unsupported('mkdir');
}
export async function rm(): Promise<never> {
  return unsupported('rm');
}
export async function rename(): Promise<never> {
  return unsupported('rename');
}
export async function open(): Promise<never> {
  return unsupported('open');
}
export async function copyFile(): Promise<never> {
  return unsupported('copyFile');
}
export async function mkdtemp(): Promise<never> {
  return unsupported('mkdtemp');
}

export default {
  readFile,
  writeFile,
  readdir,
  stat,
  lstat,
  realpath,
  access,
  mkdir,
  rm,
  rename,
  open,
  copyFile,
  mkdtemp,
};

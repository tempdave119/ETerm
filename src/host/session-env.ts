/**
 * 转发给远端的 locale 环境变量，对齐 OpenSSH 默认的 SendEnv LANG LC_*。
 *
 * 不转发的后果：远端 sshd 拿不到 locale，登录 shell 落到 C locale，
 * nano / less / vim 把 UTF-8 中文按单字节显示成 M- 转义，行尾 CR 也显示成 ^M。
 * 编码与语言无关，本地没有任何 locale 变量时（GUI 启动常见）用 en_US.UTF-8 兜底。
 */
export function sessionLocaleEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of ['LANG', 'LC_ALL', 'LC_CTYPE', 'LC_MESSAGES']) {
    const value = process.env[key]?.trim();
    if (value) env[key] = value;
  }
  if (!env.LANG && !env.LC_ALL && !env.LC_CTYPE) {
    env.LC_CTYPE = 'en_US.UTF-8';
  }
  return env;
}
import { handleAdminApi } from './admin/admin-api.ts'
import { isAdminApiPath } from './admin/admin-shared.ts'
import { handlePublicContent } from './content/content-api.ts'
import { isPublicContentPath } from './content/content-shared.ts'
import { handleCapApi } from './verify/cap-api.ts'
import { BEACON_PATH, handleBeacon } from './verify/beacon-api.ts'
import { isCapApiPath } from './verify/cap-shared.ts'
import { STATS_BEACON_PATH, STATS_SUMMARY_PATH, handleStatsBeacon, handleStatsSummary } from './stats/stats-api.ts'
import { handleNexioApi, isNexioPath } from './nexionext/nexio-api.ts'
import type { ServerEnv } from './server-shared.ts'

/**
 * 全站后端外层路由（唯一的一份定义）。
 *
 * Cloudflare Worker（worker/index.ts）、Ubuntu Node 宿主（deploy/ubuntu/server.mjs）
 * 和本地 Vite 开发中间件（dev/api-dev-server.ts）都调用这个函数，
 * 新增或调整顶层 API 路径只需改这里，不会再出现「一边上了、另一边 404」。
 *
 * 匹配规则：命中某个 API 前缀/精确路径就交给对应 handler（包括 handler 自己返回的 404/405），
 * 都不命中时返回 `null`，由宿主决定怎么兜底（Worker/Node 回 `dist/` 静态资源）。
 */
export async function handleApiRequest(request: Request, env: ServerEnv): Promise<Response | null> {
  const { pathname } = new URL(request.url)

  if (isAdminApiPath(pathname)) {
    return handleAdminApi(request, env)
  }

  // 公开的内容覆盖（无需登录）：页面启动时拉这个
  if (isPublicContentPath(pathname)) {
    return handlePublicContent(env)
  }

  // 验证页信标：只回服务端时间，用来在页面上算真实往返
  if (pathname === BEACON_PATH) {
    return handleBeacon(request)
  }

  if (isCapApiPath(pathname)) {
    return handleCapApi(request, env)
  }

  // Nexio Next 自建 API（/Nexio-Next/api/*）
  if (isNexioPath(pathname)) {
    return handleNexioApi(request, env)
  }

  // Nezo 匿名统计：beacon 公开（客户端上报），summary 公开聚合
  if (pathname === STATS_BEACON_PATH) {
    return handleStatsBeacon(request, env)
  }
  if (pathname === STATS_SUMMARY_PATH) {
    return handleStatsSummary(request, env)
  }

  return null
}

/** 判断某个路径是否属于后端 API（开发中间件用它提前决定是否拦截请求）。 */
export function isApiPath(pathname: string): boolean {
  return (
    isAdminApiPath(pathname) ||
    isPublicContentPath(pathname) ||
    pathname === BEACON_PATH ||
    isCapApiPath(pathname) ||
    isNexioPath(pathname) ||
    pathname === STATS_BEACON_PATH ||
    pathname === STATS_SUMMARY_PATH
  )
}

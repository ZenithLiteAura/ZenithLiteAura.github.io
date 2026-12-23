import { handleApiRequest } from '../src/router.ts'
import type { ServerEnv } from '../src/server-shared.ts'

interface Env extends ServerEnv {
  /** 由 wrangler.jsonc 的 assets binding 注入的可选静态资源句柄。 */
  ASSETS?: { fetch(request: Request): Promise<Response> }
}

/**
 * Cloudflare Worker 入口。
 *
 * API 分发与 VPS 的 Node 宿主共用同一份路由（`src/router.ts` 的 handleApiRequest）；
 * 未命中 API 时交给静态资源 `ASSETS`。
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const response = await handleApiRequest(request, env)
    if (response) return response

    if (env.ASSETS) {
      return env.ASSETS.fetch(request)
    }

    return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } })
  },
}

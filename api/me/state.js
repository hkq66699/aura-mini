// GET /api/me/state —— 当前用户的全局互动状态（STB-04）
// App 启动 / 登录后拉一次存入前端 store；详情页只请求单瓶统计，不再每次拉全量列表。
import { json, fail, logError, getAuth } from '../_lib.js'
import { userState } from '../interactions.js'

export async function GET(request) {
  let auth
  try {
    auth = await getAuth(request)
  } catch (e) {
    logError('me.state.auth', e)
    return fail('账号服务暂时不可用，请稍后再试', 500)
  }
  if (!auth) return fail('请先登录', 401)
  try {
    const state = await userState(auth.user.id)
    return json({ user: auth.user, ...state })
  } catch (e) {
    logError('me.state', e)
    return fail('同步服务暂时不可用，请稍后再试', 500)
  }
}
